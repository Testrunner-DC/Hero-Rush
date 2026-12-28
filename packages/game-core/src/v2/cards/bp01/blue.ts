import { hasEffectMoveTarget } from "../../effects/battleBaseTargets";
import { battleRoles, eventOf, faceUpRoles, fieldChoices as boardPlacementChoices, opponentOf, useKey } from "../../effects/selectors";
import { coverableDeckCount, coverDeckTop } from "../../effects/combinations";
import type { AtomicOperationV2, AttackTargetV2, FieldZoneV2, GameStateV2, PlayerIndex } from "../../model";
import { cardControllerV2 } from "../../control";
import { effectiveValueV2 } from "../../effects/effectiveValues";
import { effectiveKeywordsV2 } from "../../effects/keywords";
import { legalAttackTargetsV2 } from "../../battleTargetRules";
import { promoAttackTargetRestrictionV2 } from "../promoContinuous";
import { type EffectDefinitionV2 } from "../../effects/registry";

import { swappableBattleRoles, boardPlacementOperation, battleBaseMoveChoices, modifier, summonedSelf, moveAfterBanish } from "./mechanisms";

const faceUpCards = (state: GameStateV2, actor: PlayerIndex): string[] => [...faceUpRoles(state, actor), ...Object.values(state.attachments).flat().filter((id) => cardControllerV2(state, id) === actor)];

const attackTargetChoice = (target: AttackTargetV2): string => target.kind === "character" ? target.cardId : `breach:${target.zone}`;

const parseAttackTargetChoice = (choice: string): AttackTargetV2 => choice.startsWith("breach:")
  ? { kind: "breach", zone: choice.slice(7) as FieldZoneV2 }
  : { kind: "character", cardId: choice };

const alternateAttackTargets = (state: GameStateV2): AttackTargetV2[] => {
  const attackerId = state.battle?.attackerId;
  const current = state.battle?.target;
  if (!attackerId || !current) return [];
  return legalAttackTargetsV2(state, state.activePlayer, attackerId, (id) => effectiveValueV2(state, id, "range"), (id, keyword) => effectiveKeywordsV2(state, id).includes(keyword), (id, candidate) => promoAttackTargetRestrictionV2(state, id, candidate, (cardId) => effectiveValueV2(state, cardId, "level")))
    .filter((target) => JSON.stringify(target) !== JSON.stringify(current));
};

export const blueEffects: EffectDefinitionV2[] = [
  {
    cardNo: "BP01-061", effectId: "shadowing-panther", label: "如影随形·基地支付替换", activation: "response", sourceZones: ["hand"], ruleRefs: ["301.14", "301.23", "301.32", "304.2"],
    contract: { cost: "resolution-first:retreat-two-own-base-cards", duration: "instant" },
    canActivate: (state, actor, source) => state.players[actor].baseCards.length + state.players[actor].baseCovered.length >= 2 && swappableBattleRoles(state, actor).some((id) => effectiveValueV2(state, id, "level") >= 4 && state.cards[id]?.attribute === 3 && state.cards[id]?.name !== state.cards[source]?.name),
    targeting: (state, actor, source) => ({ choices: [...state.players[actor].baseCards, ...state.players[actor].baseCovered, ...swappableBattleRoles(state, actor).filter((id) => effectiveValueV2(state, id, "level") >= 4 && state.cards[id]?.attribute === 3 && state.cards[id]?.name !== state.cards[source]?.name)], min: 3, max: 3, prompt: "选择基地 2 张卡撤退，并选择战区 1 张 Lv4 或以上不同名蓝色角色与此卡互换", choiceKind: "mixed" as const }),
    validateTargets: (state, actor, source, selected) => selected.filter((id) => state.players[actor].baseCards.includes(id) || state.players[actor].baseCovered.includes(id)).length === 2 && selected.filter((id) => swappableBattleRoles(state, actor).includes(id) && effectiveValueV2(state, id, "level") >= 4 && state.cards[id]?.attribute === 3 && state.cards[id]?.name !== state.cards[source]?.name).length === 1 ? null : "必须选择 2 张基地卡和 1 张合法蓝色角色",
    buildOperations: (state, actor, source, selected) => { const costs = selected.filter((id) => state.players[actor].baseCards.includes(id) || state.players[actor].baseCovered.includes(id)); const target = selected.find((id) => swappableBattleRoles(state, actor).includes(id))!; return [{ kind: "RETREAT", cardIds: costs, sourceCardId: source }, { kind: "SWAP_POSITIONS", cardIds: [source, target], sourceCardId: source, requiresPreviousSuccess: true }]; },
  },
  {
    cardNo: "BP01-062", effectId: "free-will-captain", label: "自由意志·战基移动增幅", activation: "response", usage: "turn_once", sourceZones: ["field", "base"], ruleRefs: ["301.23", "301.32", "301.41", "304.2"],
    contract: { cost: "none", duration: "turn" },
    canActivate: (state, actor, source) => !state.usage.effectUseKeysThisTurn.includes(useKey(source, "free-will-captain")) && battleBaseMoveChoices(state, actor, source).length > 0,
    targeting: (state, actor, source) => { const fromBase = state.players[actor].baseCards.includes(source); const rolesAfter = fromBase ? [...battleRoles(state, actor), source] : battleRoles(state, actor).filter((id) => id !== source); return { choices: [...battleBaseMoveChoices(state, actor, source), ...rolesAfter], min: 2, max: 2, prompt: "选择此卡战基移动的目的地，并选择移动后战区 1 张角色本回合战力 +1000", choiceKind: "mixed" as const }; },
    validateTargets: (state, actor, source, selected) => { const destinations = selected.filter((id) => battleBaseMoveChoices(state, actor, source).includes(id)); const fromBase = state.players[actor].baseCards.includes(source); const rolesAfter = fromBase ? [...battleRoles(state, actor), source] : battleRoles(state, actor).filter((id) => id !== source); return destinations.length === 1 && selected.filter((id) => rolesAfter.includes(id)).length === 1 ? null : "必须选择合法移动目的地和移动后战区角色各 1"; },
    buildOperations: (state, actor, source, selected) => { const destination = selected.find((id) => id.startsWith("zone:"))!.slice(5) as FieldZoneV2 | "base"; const target = selected.find((id) => !id.startsWith("zone:"))!; return [{ kind: "MOVE_BATTLE_BASE", cardId: source, destination }, { kind: "MARK_EFFECT_USED", key: useKey(source, "free-will-captain"), requiresPreviousSuccess: true }, { ...modifier(source, target, "power", 1000, "free-will"), requiresPreviousSuccess: true }]; },
  },
  {
    cardNo: "BP01-063", effectId: "time-abduction-loki", label: "时间诱拐·减力裁剪", trigger: "CARD_VALUE_CHANGED", sourceZones: ["hand"], optional: true, ruleRefs: ["301.15", "301.32", "304.1"],
    contract: { cost: "resolution-first:banish-self-from-hand", duration: "instant" },
    eventFilter: (state, actor, _source, context) => { const event = eventOf(context, "CARD_VALUE_CHANGED"); return Boolean(event?.valueType === "power" && event.delta < 0 && cardControllerV2(state, event.targetCardId) === actor && battleRoles(state, actor).includes(event.targetCardId)); },
    condition: (state, actor) => battleRoles(state, opponentOf(actor)).some((id) => effectiveValueV2(state, id, "power") <= 3500),
    targeting: (state, actor) => ({ choices: battleRoles(state, opponentOf(actor)).filter((id) => effectiveValueV2(state, id, "power") <= 3500), min: 1, max: 1, prompt: "裁剪手牌的洛基，并选择敌方战区 1 张战力 3500 或以下角色裁剪" }),
    buildOperations: (_state, _actor, source, selected) => [{ kind: "BANISH", cardIds: [source], sourceCardId: source }, { kind: "BANISH", cardIds: [selected[0]], sourceCardId: source, requiresPreviousSuccess: true }],
  },
  {
    cardNo: "BP01-065", effectId: "supply-loading-falcon", label: "物资装填·战败补给", trigger: "CHARACTER_BATTLE_RESOLVED", sourceZones: ["retreat"], ruleRefs: ["301.12", "301.32", "304.1"],
    contract: { cost: "none", target: "own-deck-top-up-to-two", duration: "instant" },
    eventFilter: (_state, _actor, source, context) => eventOf(context, "CHARACTER_BATTLE_RESOLVED")?.defeatedCardIds.includes(source) ?? false,
    condition: (state, actor) => coverableDeckCount(state, actor) > 0,
    buildOperations: (state, actor, sourceCardId) => coverDeckTop(state, actor, 2, { sourceCardId }),
  },
  {
    cardNo: "BP01-066", effectId: "turn-the-tide-captain", label: "力挽狂澜·败退返场", trigger: "CARDS_RETREATED", sourceZones: ["hand"], optional: true, ruleRefs: ["301.12", "301.15", "301.32", "304.1"],
    contract: { cost: "resolution-first:banish-self-from-hand", target: "first-eligible-retreated-level-4-or-lower-human-to-original-empty-zone", duration: "instant" },
    eventFilter: (state, actor, _source, context) => { const event = eventOf(context, "CARDS_RETREATED"); if (!event || !["battle", "effect"].includes(event.reason)) return false; if (event.reason === "effect" && (!event.sourceCardId || state.cards[event.sourceCardId]?.owner === actor)) return false; return (event.fromFieldCardIds ?? event.cardIds).some((id) => event.cardIds.includes(id) && state.cards[id]?.owner === actor && effectiveValueV2(state, id, "level") <= 4 && state.cards[id]?.features.some((feature) => feature.includes("人类"))); },
    condition: (state, actor, _source, context) => { const event = eventOf(context, "CARDS_RETREATED")!; return (event.fromFieldCardIds ?? event.cardIds).some((id) => { const zone = event.fromFieldZones?.[id]; return Boolean(zone && state.players[actor].retreat.includes(id) && state.players[actor].field[zone].length === 0 && state.cards[id]?.owner === actor && effectiveValueV2(state, id, "level") <= 4 && state.cards[id]?.features.some((feature) => feature.includes("人类"))); }); },
    buildOperations: (state, actor, source, _selected, context) => { const event = eventOf(context, "CARDS_RETREATED")!; const target = (event.fromFieldCardIds ?? event.cardIds).find((id) => { const zone = event.fromFieldZones?.[id]; return Boolean(zone && state.players[actor].retreat.includes(id) && state.players[actor].field[zone].length === 0 && state.cards[id]?.owner === actor && effectiveValueV2(state, id, "level") <= 4 && state.cards[id]?.features.some((feature) => feature.includes("人类"))); })!; const zone = event.fromFieldZones![target]!; return [{ kind: "BANISH", cardIds: [source], sourceCardId: source }, { kind: "PLACE_FIELD", cardId: target, destination: zone, sourceCardId: source, requiresPreviousSuccess: true }]; },
  },
  {
    cardNo: "BP01-067", effectId: "hostility-focus-winter-soldier", label: "敌意焦点·变更攻击目标", trigger: "ATTACK_DECLARED", sourceZones: ["field", "base"], optional: true, usage: "turn_once", ruleRefs: ["301.32", "304.1"],
    contract: { cost: "none", duration: "current-attack" },
    eventFilter: (_state, actor, _source, context) => eventOf(context, "ATTACK_DECLARED")?.actor === opponentOf(actor),
    condition: (state, _actor, source) => !state.usage.effectUseKeysThisTurn.includes(useKey(source, "hostility-focus-winter-soldier")) && alternateAttackTargets(state).length > 0,
    targeting: (state) => ({ choices: alternateAttackTargets(state).map(attackTargetChoice), min: 1, max: 1, prompt: "选择另一个符合当前攻击规则的角色或破绽作为攻击目标", choiceKind: "mixed" as const }),
    validateTargets: (state, _actor, _source, selected) => selected.length === 1 && alternateAttackTargets(state).map(attackTargetChoice).includes(selected[0]) ? null : "必须选择另一个合法攻击目标",
    buildOperations: (_state, _actor, source, selected) => [{ kind: "REDIRECT_ATTACK_TARGET", target: parseAttackTargetChoice(selected[0]), sourceCardId: source }, { kind: "MARK_EFFECT_USED", key: useKey(source, "hostility-focus-winter-soldier"), requiresPreviousSuccess: true }],
  },
  {
    cardNo: "BP01-068", effectId: "wakanda-forever-panther", label: "瓦坎达万岁·人类同退", trigger: "CHARACTER_BATTLE_RESOLVED", sourceZones: ["retreat"], ruleRefs: ["301.12", "301.32", "304.1"],
    contract: { cost: "none", target: "human-battle-winner", duration: "instant" },
    eventFilter: (state, _actor, source, context) => { const event = eventOf(context, "CHARACTER_BATTLE_RESOLVED"); return Boolean(event?.defeatedCardIds.includes(source) && event.winnerCardId && state.cards[event.winnerCardId]?.features.some((feature) => feature.includes("人类"))); },
    buildOperations: (_state, _actor, source, _selected, context) => [{ kind: "RETREAT", cardIds: [eventOf(context, "CHARACTER_BATTLE_RESOLVED")!.winnerCardId!], sourceCardId: source }],
  },
  {
    cardNo: "BP01-069", effectId: "fantastic-call-torch", label: "神奇呼唤·升阶替换", activation: "action", usage: "turn_once", sourceZones: ["field", "base"], ruleRefs: ["301.13", "301.23", "301.32", "304.2"],
    contract: { cost: "none", duration: "instant" },
    canActivate: (state, actor, source) => !state.usage.effectUseKeysThisTurn.includes(useKey(source, "fantastic-call-torch")) && swappableBattleRoles(state, actor).some((target) => target !== source && state.players[actor].hand.some((hand) => effectiveValueV2(state, hand, "level") === effectiveValueV2(state, target, "level") + 1)),
    targeting: (state, actor, source) => ({ choices: [...state.players[actor].hand.filter((hand) => swappableBattleRoles(state, actor).some((target) => target !== source && effectiveValueV2(state, hand, "level") === effectiveValueV2(state, target, "level") + 1)), ...swappableBattleRoles(state, actor).filter((id) => id !== source)], min: 2, max: 2, prompt: "选择手牌 1 张恰好高 1 Lv 的角色与我方战区另一张角色互相替换", choiceKind: "mixed" as const }),
    validateTargets: (state, actor, source, selected) => { const hand = selected.find((id) => state.players[actor].hand.includes(id)); const target = selected.find((id) => swappableBattleRoles(state, actor).includes(id) && id !== source); return hand && target && effectiveValueV2(state, hand, "level") === effectiveValueV2(state, target, "level") + 1 ? null : "手牌角色必须恰好比所选战区角色高 1 Lv"; },
    buildOperations: (state, actor, source, selected) => { const hand = selected.find((id) => state.players[actor].hand.includes(id))!; const target = selected.find((id) => swappableBattleRoles(state, actor).includes(id) && id !== source)!; return [{ kind: "SWAP_POSITIONS", cardIds: [hand, target], sourceCardId: source }, { kind: "DRAW", actor, count: 1, sourceCardId: source, requiresPreviousSuccess: true }, { kind: "MOVE_TO_DECK_BOTTOM", cardId: source, requiresPreviousSuccess: true }, { kind: "MARK_EFFECT_USED", key: useKey(source, "fantastic-call-torch"), requiresPreviousSuccess: true }]; },
  },
  {
    cardNo: "BP01-070", effectId: "time-guidance-loki", label: "时间引导·蓝色入场盖放", trigger: "CHARACTER_PLACED", sourceZones: ["field", "base"], optional: true, usage: "turn_once", ruleRefs: ["301.12", "301.32", "304.1"],
    contract: { cost: "none", target: "own-deck-top", duration: "instant" },
    eventFilter: (state, actor, _source, context) => { const event = eventOf(context, "CHARACTER_PLACED"); return Boolean(event?.actor === actor && state.cards[event.cardId]?.attribute === 3); },
    condition: (state, actor, source) => !state.usage.effectUseKeysThisTurn.includes(useKey(source, "time-guidance-loki")) && state.players[actor].deck.length > 0 && state.players[actor].baseCards.length + state.players[actor].baseCovered.length < 6,
    buildOperations: (state, actor, source) => [{ kind: "MOVE_TO_BASE", cardId: state.players[actor].deck[0], face: "down", sourceCardId: source }, { kind: "MARK_EFFECT_USED", key: useKey(source, "time-guidance-loki"), requiresPreviousSuccess: true }],
  },
  {
    cardNo: "BP01-072", effectId: "protective-field-invisible-woman", label: "防护力场·破绽防御", trigger: "ATTACK_DECLARED", sourceZones: ["hand"], optional: true, ruleRefs: ["301.13", "301.15", "301.32", "301.41", "304.1"],
    contract: { cost: "resolution-first:banish-self-from-hand", duration: "turn" },
    eventFilter: (_state, actor, _source, context) => { const event = eventOf(context, "ATTACK_DECLARED"); return Boolean(event && event.actor === opponentOf(actor) && event.target.kind === "breach"); },
    condition: (state, actor) => state.players[actor].retreat.some((id) => !state.cards[id]?.name.includes("隐形女")) && battleRoles(state, opponentOf(actor)).length > 0,
    targeting: (state, actor) => ({ choices: [...state.players[actor].retreat.filter((id) => !state.cards[id]?.name.includes("隐形女")), ...battleRoles(state, opponentOf(actor))], min: 2, max: 2, prompt: "裁剪手牌的隐形女，选择撤退区非隐形女角色移回卡组底，并选择敌方战区角色本回合 R-2", choiceKind: "mixed" as const }),
    validateTargets: (state, actor, _source, selected) => selected.filter((id) => state.players[actor].retreat.includes(id) && !state.cards[id]?.name.includes("隐形女")).length === 1 && selected.filter((id) => battleRoles(state, opponentOf(actor)).includes(id)).length === 1 ? null : "必须选择合法撤退区角色和敌方战区角色各 1",
    buildOperations: (state, actor, source, selected) => { const retreat = selected.find((id) => state.players[actor].retreat.includes(id))!; const target = selected.find((id) => battleRoles(state, opponentOf(actor)).includes(id))!; return [{ kind: "BANISH", cardIds: [source], sourceCardId: source }, { kind: "MOVE_TO_DECK_BOTTOM", cardId: retreat, requiresPreviousSuccess: true }, { ...modifier(source, target, "range", -2, "protective-field"), requiresPreviousSuccess: true }]; },
  },
  {
    cardNo: "BP01-073", effectId: "fantastic-infusion-torch", label: "神奇灌注·回底增幅", trigger: "CARD_MOVED_TO_DECK_BOTTOM", sourceZones: ["field", "base"], usage: "turn_once", ruleRefs: ["301.32", "301.41", "304.1"],
    contract: { cost: "none", target: "self", duration: "turn" },
    eventFilter: (_state, actor, _source, context) => eventOf(context, "CARD_MOVED_TO_DECK_BOTTOM")?.actor === actor,
    condition: (state, _actor, source) => !state.usage.effectUseKeysThisTurn.includes(useKey(source, "fantastic-infusion-torch")),
    buildOperations: (state, actor, source) => [{ ...modifier(source, source, "range", 1, "fantastic-infusion-range") }, { ...modifier(source, source, "power", faceUpCards(state, actor).filter((id) => state.cards[id]?.features.some((feature) => feature.includes("神奇四侠"))).length * 1000, "fantastic-infusion-power"), requiresPreviousSuccess: true }, { kind: "MARK_EFFECT_USED", key: useKey(source, "fantastic-infusion-torch"), requiresPreviousSuccess: true }],
  },
  {
    cardNo: "BP01-074", effectId: "wisdom-curse-mister-fantastic", label: "智慧诅咒·四手分歧", activation: "response", usage: "turn_once", sourceZones: ["field"], ruleRefs: ["301.12", "301.13", "301.32", "304.2"],
    contract: { cost: "none", duration: "instant" },
    canActivate: (state, actor, source) => state.players[actor].field.rear.includes(source) && !state.usage.effectUseKeysThisTurn.includes(useKey(source, "wisdom-curse-mister-fantastic")) && (state.players[actor].hand.length === 4 ? state.players[actor].hand.some((id) => effectiveValueV2(state, id, "level") === 4) && boardPlacementChoices(state, actor).length > 0 : state.players[actor].retreat.length > 0),
    targeting: (state, actor) => state.players[actor].hand.length === 4
      ? { choices: [...state.players[actor].hand.filter((id) => effectiveValueV2(state, id, "level") === 4), ...boardPlacementChoices(state, actor)], min: 2, max: 2, prompt: "选择手牌 1 张 Lv4 角色及其放置位置", choiceKind: "mixed" as const }
      : { choices: [...state.players[actor].retreat], min: 1, max: 1, prompt: "选择撤退区 1 张角色移回卡组底" },
    validateTargets: (state, actor, _source, selected) => state.players[actor].hand.length === 4
      ? selected.filter((id) => state.players[actor].hand.includes(id) && effectiveValueV2(state, id, "level") === 4).length === 1 && selected.filter((id) => boardPlacementChoices(state, actor).includes(id)).length === 1 ? null : "必须选择 Lv4 手牌角色和合法位置各 1"
      : selected.length === 1 && state.players[actor].retreat.includes(selected[0]) ? null : "必须选择撤退区 1 张角色",
    buildOperations: (state, actor, source, selected) => { const branch = state.players[actor].hand.length === 4; const operations: AtomicOperationV2[] = branch ? [boardPlacementOperation(selected.find((id) => state.players[actor].hand.includes(id))!, source, selected.find((id) => id.startsWith("zone:"))!)] : [{ kind: "MOVE_TO_DECK_BOTTOM", cardId: selected[0] }]; return [...operations, { kind: "MARK_EFFECT_USED", key: useKey(source, "wisdom-curse-mister-fantastic"), requiresPreviousSuccess: true }]; },
  },
  {
    cardNo: "BP01-077", effectId: "i-need-you-captain", label: "我需要你·抽牌盖放", trigger: "CHARACTER_SUMMONED", sourceZones: ["field", "base"], ruleRefs: ["301.12", "301.32", "304.1"],
    contract: { cost: "none", target: "controller-draw-and-next-deck-top-if-base-has-room", duration: "instant" },
    eventFilter: summonedSelf,
    condition: (state, actor) => state.players[actor].deck.length > 0,
    buildOperations: (state, actor, source) => [{ kind: "DRAW", actor, count: 1, sourceCardId: source }, ...(state.players[actor].deck.length >= 2 && state.players[actor].baseCards.length + state.players[actor].baseCovered.length < 6 ? [{ kind: "MOVE_TO_BASE" as const, cardId: state.players[actor].deck[1], face: "down" as const, sourceCardId: source, requiresPreviousSuccess: true }] : [])],
  },
  {
    cardNo: "BP01-078", effectId: "desperate-airdrop-falcon", label: "殊死空投·卡组顶判定", trigger: "CHARACTER_BATTLE_RESOLVED", sourceZones: ["retreat"], optional: true, ruleRefs: ["301.12", "301.13", "301.32", "304.1"],
    contract: { cost: "none", target: "own-deck-top", duration: "instant" },
    eventFilter: (_state, _actor, source, context) => eventOf(context, "CHARACTER_BATTLE_RESOLVED")?.defeatedCardIds.includes(source) ?? false,
    condition: (state, actor) => state.players[actor].deck.length > 0,
    buildOperations: (state, actor, source) => { const top = state.players[actor].deck[0]; const success = effectiveValueV2(state, top, "level") === 4 && state.cards[top]?.attribute === 3 && state.players[actor].baseCards.length + state.players[actor].baseCovered.length < 6; return [{ kind: "REVEAL", cardIds: [top], sourceCardId: source }, success ? { kind: "MOVE_TO_BASE", cardId: top, face: "up", sourceCardId: source, requiresPreviousSuccess: true } : { kind: "DISCARD", cardIds: [top], requiresPreviousSuccess: true }]; },
  },
  {
    cardNo: "BP01-080", effectId: "self-sacrifice-captain", label: "杀身成仁·低阶反击", trigger: "ATTACK_DECLARED", sourceZones: ["hand"], optional: true, ruleRefs: ["301.15", "301.32", "304.1"],
    contract: { cost: "resolution-first:banish-self-from-hand", target: "opposing-attacker", duration: "instant" },
    eventFilter: (state, actor, _source, context) => { const event = eventOf(context, "ATTACK_DECLARED"); if (!event || event.actor !== opponentOf(actor) || effectiveValueV2(state, event.attackerId, "level") !== 3) return false; const own = battleRoles(state, actor).reduce((sum, id) => sum + effectiveValueV2(state, id, "level"), 0); const enemy = battleRoles(state, opponentOf(actor)).reduce((sum, id) => sum + effectiveValueV2(state, id, "level"), 0); return own < enemy; },
    buildOperations: (_state, _actor, source, _selected, context) => [{ kind: "BANISH", cardIds: [source], sourceCardId: source }, { kind: "RETREAT", cardIds: [eventOf(context, "ATTACK_DECLARED")!.attackerId], sourceCardId: source, requiresPreviousSuccess: true }],
  },
  {
    cardNo: "BP01-081", effectId: "quantum-entanglement-ant-man", label: "量子纠缠·攻击者结附", trigger: "ATTACK_DECLARED", sourceZones: ["hand"], optional: true, ruleRefs: ["301.25", "301.32", "301.41", "304.1"],
    contract: { cost: "none", target: "self-and-opposing-attacker", duration: "instant" },
    eventFilter: (state, actor, _source, context) => { const event = eventOf(context, "ATTACK_DECLARED"); return Boolean(event && event.actor === opponentOf(actor) && event.target.kind === "character" && battleRoles(state, actor).includes(event.target.cardId) && state.cards[event.target.cardId]?.attribute === 3); },
    buildOperations: (_state, _actor, source, _selected, context) => [{ kind: "ATTACH", cardId: source, hostCardId: eventOf(context, "ATTACK_DECLARED")!.attackerId, sourceCardId: source }],
  },
  {
    cardNo: "BP01-085", effectId: "void-exile-witch-banish", label: "虚空放逐·裁剪撤退角色", trigger: "END_TRIGGERS_PROCESSED", sourceZones: ["field", "base"], optional: true, ruleRefs: ["301.15", "301.23", "301.32", "304.1"],
    contract: { cost: "resolution-first:banish-one-character-from-own-retreat", duration: "instant" },
    // "When the turn ends" applies to either player, as on SD03-018.
    eventFilter: (_state, _actor, _source, context) => context.triggerEvent?.type === "END_TRIGGERS_PROCESSED",
    condition: (state, actor, source) => state.players[actor].retreat.some((id) => state.cards[id]?.deckKind === "main") && hasEffectMoveTarget(state, actor, source),
    targeting: (state, actor) => ({ choices: state.players[actor].retreat.filter((id) => state.cards[id]?.deckKind === "main"), min: 1, max: 1, prompt: "打开撤退区，选择我方 1 张角色裁剪" }),
    buildOperations: (_state, _actor, source, selected) => [{ kind: "BANISH", cardIds: [selected[0]], sourceCardId: source }],
  },
  {
    cardNo: "BP01-085", effectId: "void-exile-witch-move", label: "虚空放逐·战基移动", trigger: "CARDS_BANISHED", sourceZones: ["field", "base"], ruleRefs: ["301.23", "301.32", "304.1"],
    ...moveAfterBanish("选择我方 1 张可移动角色及其合法战基移动目的地", "必须选择可移动角色及其对应合法目的地"),
  },
  {
    cardNo: "BP01-087", effectId: "flash-arrow-hawkeye", label: "闪光箭·复仇者支付压制", activation: "response", usage: "turn_once", sourceZones: ["field"], ruleRefs: ["301.13", "301.32", "301.41", "304.2"],
    contract: { cost: "resolution-first:discard-one-avenger-from-hand", duration: "turn" },
    canActivate: (state, actor, source) => !state.usage.effectUseKeysThisTurn.includes(useKey(source, "flash-arrow-hawkeye")) && state.players[actor].hand.some((id) => state.cards[id]?.features.some((feature) => feature.includes("复仇者联盟"))) && battleRoles(state, opponentOf(actor)).length > 0,
    targeting: (state, actor) => ({ choices: [...state.players[actor].hand.filter((id) => state.cards[id]?.features.some((feature) => feature.includes("复仇者联盟"))), ...battleRoles(state, opponentOf(actor))], min: 2, max: 2, prompt: "选择 1 张复仇者联盟手牌舍弃，并选择敌方战区 1 张角色本回合战力 -1000", choiceKind: "mixed" as const }),
    validateTargets: (state, actor, _source, selected) => selected.filter((id) => state.players[actor].hand.includes(id) && state.cards[id]?.features.some((feature) => feature.includes("复仇者联盟"))).length === 1 && selected.filter((id) => battleRoles(state, opponentOf(actor)).includes(id)).length === 1 ? null : "必须选择合法复仇者联盟手牌与敌方角色各 1",
    buildOperations: (state, actor, source, selected) => { const cost = selected.find((id) => state.players[actor].hand.includes(id))!; const target = selected.find((id) => battleRoles(state, opponentOf(actor)).includes(id))!; return [{ kind: "DISCARD", cardIds: [cost] }, { ...modifier(source, target, "power", -1000, "flash-arrow"), requiresPreviousSuccess: true }, { kind: "MARK_EFFECT_USED", key: useKey(source, "flash-arrow-hawkeye"), requiresPreviousSuccess: true }]; },
  },
  {
    cardNo: "BP01-090", effectId: "freedom-judgment-captain", label: "自由裁决·跳过战斗压制", activation: "action", sourceZones: ["hand"], ruleRefs: ["301.15", "301.32", "301.41", "304.2"],
    contract: { cost: "resolution-first:banish-self-from-hand", duration: "turn" },
    canActivate: (state, actor) => battleRoles(state, opponentOf(actor)).length > 0,
    targeting: (state, actor) => ({ choices: battleRoles(state, opponentOf(actor)), min: 1, max: 1, prompt: "裁剪手牌的美国队长，选择敌方战区 1 张角色失去我方战区角色战力合计数" }),
    buildOperations: (state, actor, source, selected) => { const total = battleRoles(state, actor).reduce((sum, id) => sum + effectiveValueV2(state, id, "power"), 0); return [{ kind: "BANISH", cardIds: [source], sourceCardId: source }, { kind: "SKIP_BATTLE_PHASE", actor, sourceCardId: source, requiresPreviousSuccess: true }, { ...modifier(source, selected[0], "power", -total, "freedom-judgment"), requiresPreviousSuccess: true }]; },
  },
];
