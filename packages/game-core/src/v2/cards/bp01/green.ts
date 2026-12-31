import { baseCardCount, cardsInBase } from "../../effects/baseCards";
import { movableToBase } from "../../effects/battleBaseTargets";
import {
  canMoveByEffect,
  battleRoles,
  eventOf,
  faceUpRoles,
  openFieldZones,
  opponentOf,
  parseFieldZone as parseZone,
  useKey,
  zoneChoice,
} from "../../effects/selectors";
import { ifSuccessful, drawThenDiscard } from "../../effects/combinations";
import type { FieldZoneV2, GameEventV2, GameStateV2, PlayerIndex } from "../../model";
import { effectiveValueV2 } from "../../effects/effectiveValues";
import { type EffectDefinitionV2 } from "../../effects/registry";

import { swappableBattleRoles, battleBaseMoveChoices, modifier, summonedSelf, moveAfterBanish } from "./mechanisms";

function splitArrowCount(event: Extract<GameEventV2, { type: "CARDS_RETREATED" }>) {
  // Attachments follow the host, but were not selected to pay the cost.
  return event.cardIds.filter(id => !event.followedAttachmentCardIds?.includes(id)).length;
}

function banishRetreatedSelf(cardNo: string, effectId: string, label: string): EffectDefinitionV2 {
  return {
    cardNo, effectId, label, trigger: "CARDS_RETREATED", sourceZones: ["retreat"],
    ruleRefs: ["301.15", "301.32", "304.1"],
    contract: { cost: "resolution-first:banish-self-from-retreat", target: "self", duration: "instant" },
    eventFilter: (_state, _actor, source, context) => {
      const event = eventOf(context, "CARDS_RETREATED");
      return Boolean(event?.cardIds.includes(source) && event.fromFieldCardIds?.includes(source));
    },
    buildOperations: (_state, _actor, source) => [{ kind: "BANISH", cardIds: [source], sourceCardId: source }],
  };
}

function storyTargets(state: GameStateV2, actor: PlayerIndex) {
  const attacked = state.usage.attackedCardIdsByPlayer[actor] ?? [];
  const x = battleRoles(state, actor).filter(id => !attacked.includes(id)).length;
  const enemy = opponentOf(actor);
  const roles = x > 0 ? faceUpRoles(state, enemy).filter(id => effectiveValueV2(state, id, "level") === x) : [];
  const covered = state.players[enemy].baseCovered;
  return { x, roles, random: x > 0 && covered.length > 0 ? `mode:random-base:${x}` : null };
}

function matchingBattleRoles(state: GameStateV2, actor: PlayerIndex) {
  const roles = (side: PlayerIndex) => battleRoles(state, side).map(id => ({ id, level: effectiveValueV2(state, id, "level") }));
  const own = roles(actor);
  const enemy = roles(opponentOf(actor));
  return [
    ...own.filter(card => enemy.some(other => other.level === card.level)),
    ...enemy.filter(card => own.some(other => other.level === card.level)),
  ].map(card => card.id);
}

export const greenEffects: EffectDefinitionV2[] = [
  {
    cardNo: "BP01-091", effectId: "hacker-arrow-hawkeye", label: "黑客箭·基地盖卡撤退", trigger: "CARDS_PLACED_IN_BASE", sourceZones: ["field", "base"], optional: true, usage: "turn_once", ruleRefs: ["301.13", "301.32", "304.1"],
    contract: { cost: "resolution-first:discard-one-from-hand", duration: "instant" },
    eventFilter: (_state, actor, _source, context) => eventOf(context, "CARDS_PLACED_IN_BASE")?.actor === opponentOf(actor),
    condition: (state, actor, source) => !state.usage.effectUseKeysThisTurn.includes(useKey(source, "hacker-arrow-hawkeye")) && faceUpRoles(state, actor).every((id) => state.cards[id]?.attribute === 4) && state.players[actor].hand.length > 0,
    targeting: (state, actor) => ({ choices: [...state.players[actor].hand], min: 1, max: 1, prompt: "舍弃 1 张手牌，随机撤退敌方基地 2 张盖卡" }),
    buildOperations: (state, actor, source, [cost]) => ifSuccessful(
      { kind: "DISCARD", cardIds: [cost] },
      { kind: "MARK_EFFECT_USED", key: useKey(source, "hacker-arrow-hawkeye") },
      ...(state.players[opponentOf(actor)].baseCovered.length ? [{
        kind: "RETREAT_RANDOM_BASE_COVERED" as const, actor: opponentOf(actor), count: 2, sourceCardId: source,
      }] : [])),
  },
  banishRetreatedSelf("BP01-092", "quantum-superposition-banish", "量子叠加·自身裁剪"),
  {
    cardNo: "BP01-092", effectId: "quantum-superposition-place", follows: "quantum-superposition-banish", label: "量子叠加·复仇者入基地", trigger: "CARDS_BANISHED", sourceZones: ["void"], optional: true, ruleRefs: ["301.12", "301.32", "304.1"],
    contract: { cost: "none", duration: "instant" },
    eventFilter: (_state, _actor, source, context) => eventOf(context, "CARDS_BANISHED")?.sourceCardId === source,
    condition: (state, actor) => baseCardCount(state, actor) >= 4 && state.players[actor].baseCards.length + state.players[actor].baseCovered.length < 6 && state.players[actor].hand.some((id) => state.cards[id]?.features.some((feature) => feature.includes("复仇者联盟"))),
    targeting: (state, actor) => ({ choices: state.players[actor].hand.filter((id) => state.cards[id]?.features.some((feature) => feature.includes("复仇者联盟"))), min: 1, max: 1, prompt: "选择手牌 1 张复仇者联盟角色放置进我方基地" }),
    buildOperations: (_state, _actor, source, selected) => [{ kind: "MOVE_TO_BASE", cardId: selected[0], face: "up", sourceCardId: source }],
  },
  {
    cardNo: "BP01-093", effectId: "thunder-confidant-mighty-thor", label: "雷霆知音·侧翼战力承接", trigger: "ATTACK_DECLARED", sourceZones: ["field"], ruleRefs: ["301.32", "301.41", "304.1"],
    contract: { cost: "none", duration: "turn" },
    eventFilter: (state, actor, source, context) => { const event = eventOf(context, "ATTACK_DECLARED"); return Boolean(event?.actor === actor && event.attackerId === source && (state.players[actor].field.flankLeft.includes(source) || state.players[actor].field.flankRight.includes(source))); },
    condition: (state, actor, source) => battleRoles(state, actor).some((id) => id !== source && (state.players[actor].field.flankLeft.includes(id) || state.players[actor].field.flankRight.includes(id)) && effectiveValueV2(state, id, "power") <= 4000 && !(state.usage.attackedCardIdsByPlayer[actor] ?? []).includes(id)),
    targeting: (state, actor, source) => ({ choices: battleRoles(state, actor).filter((id) => id !== source && (state.players[actor].field.flankLeft.includes(id) || state.players[actor].field.flankRight.includes(id)) && effectiveValueV2(state, id, "power") <= 4000 && !(state.usage.attackedCardIdsByPlayer[actor] ?? []).includes(id)), min: 1, max: 1, prompt: "选择另一侧翼未攻击且战力 4000 或以下角色，获得其战力并令其本回合不能攻击" }),
    buildOperations: (state, _actor, source, selected) => [modifier(source, source, "power", effectiveValueV2(state, selected[0], "power"), "thunder-confidant-mighty"), { kind: "FORBID_ATTACK", cardId: selected[0], sourceCardId: source, requiresPreviousSuccess: true }],
  },
  {
    cardNo: "BP01-094", effectId: "god-of-stories-loki", label: "故事之神·未攻击清场", trigger: "END_TRIGGERS_PROCESSED", sourceZones: ["field", "base"], optional: true, ruleRefs: ["301.12", "301.32", "304.1"],
    contract: { cost: "none", duration: "instant" },
    eventFilter: (_state, actor, _source, context) => eventOf(context, "END_TRIGGERS_PROCESSED")?.actor === actor,
    condition: (state, actor) => {
      const { roles, random } = storyTargets(state, actor);
      return roles.length > 0 || random !== null;
    },
    targeting: (state, actor) => {
      const { x, roles, random } = storyTargets(state, actor);
      const prompt = roles.length && random ? `选择敌方场上 1 张 Lv${x} 角色，或随机撤退敌方基地 ${x} 张盖卡`
        : roles.length ? `选择敌方场上 1 张 Lv${x} 角色撤退` : `随机撤退敌方基地 ${x} 张盖卡`;
      return { choices: random ? [...roles, random] : roles, min: 1, max: 1, prompt, choiceKind: "mixed" };
    },
    validateTargets: (state, actor, _source, selected) => {
      const { roles, random } = storyTargets(state, actor);
      return selected.length === 1 && (roles.includes(selected[0]) || selected[0] === random) ? null : "请选择符合等级的角色或可用的随机撤退选项";
    },
    buildOperations: (state, actor, source, [choice]) => choice.startsWith("mode:random-base:")
      ? [{ kind: "RETREAT_RANDOM_BASE_COVERED", actor: opponentOf(actor), count: storyTargets(state, actor).x, sourceCardId: source }]
      : [{ kind: "RETREAT", cardIds: [choice], sourceCardId: source }],
  },
  {
    cardNo: "BP01-095", effectId: "sacrifice-for-justice-captain", label: "舍身取义·低阶移入基地", trigger: "CARDS_DISCARDED", sourceZones: ["retreat"], optional: true, ruleRefs: ["301.12", "301.15", "301.32", "304.1"],
    contract: { cost: "resolution-first:banish-self-from-retreat", duration: "instant" },
    eventFilter: (_state, _actor, source, context) => eventOf(context, "CARDS_DISCARDED")?.cardIds.includes(source) ?? false,
    condition: (state, actor) => movableToBase(state, opponentOf(actor)).some((id) => effectiveValueV2(state, id, "level") <= 3),
    targeting: (state, actor) => ({ choices: movableToBase(state, opponentOf(actor)).filter((id) => effectiveValueV2(state, id, "level") <= 3), min: 1, max: 1, prompt: "裁剪撤退区的美国队长，并选择敌方战区 1 张 Lv3 或以下角色移至其基地" }),
    buildOperations: (_state, _actor, source, selected) => [{ kind: "BANISH", cardIds: [source], sourceCardId: source }, { kind: "MOVE_BATTLE_BASE", cardId: selected[0], destination: "base", requiresPreviousSuccess: true }],
  },
  {
    cardNo: "BP01-096", effectId: "body-as-shield-captain", label: "我身作盾·美国队长替换", activation: "response", usage: "turn_once", sourceZones: ["field", "base"], ruleRefs: ["301.13", "301.23", "301.32", "304.2"],
    contract: { cost: "resolution-first:discard-one-from-hand", duration: "instant" },
    canActivate: (state, actor, source) => canMoveByEffect(state, source) && !state.usage.effectUseKeysThisTurn.includes(useKey(source, "body-as-shield-captain")) && state.players[actor].hand.length > 0 && swappableBattleRoles(state, actor).some((id) => id !== source && state.cards[id]?.name.includes("美国队长")),
    targeting: (state, actor, source) => ({ choices: [...state.players[actor].hand, ...swappableBattleRoles(state, actor).filter((id) => id !== source && state.cards[id]?.name.includes("美国队长"))], min: 2, max: 2, prompt: "选择 1 张手牌舍弃，并选择战区另一张美国队长与此卡互相替换", choiceKind: "mixed" as const }),
    validateTargets: (state, actor, source, selected) => selected.filter((id) => state.players[actor].hand.includes(id)).length === 1 && selected.filter((id) => swappableBattleRoles(state, actor).includes(id) && id !== source && state.cards[id]?.name.includes("美国队长")).length === 1 ? null : "必须选择 1 张手牌和另一张美国队长",
    buildOperations: (state, actor, source, selected) => {
      const cost = selected.find(id => state.players[actor].hand.includes(id))!;
      const captain = selected.find(id => id !== cost)!;
      return ifSuccessful({ kind: "DISCARD", cardIds: [cost] },
        { kind: "SWAP_POSITIONS", cardIds: [source, captain], sourceCardId: source },
        { kind: "MARK_EFFECT_USED", key: useKey(source, "body-as-shield-captain") });
    },
  },
  {
    cardNo: "BP01-098", effectId: "chaos-vision-witch", label: "混沌灵视·攻击限制结附", trigger: "CARDS_DISCARDED", sourceZones: ["retreat"], optional: true, ruleRefs: ["301.12", "301.25", "301.32", "304.1"],
    contract: { cost: "none", duration: "instant" },
    eventFilter: (_state, _actor, source, context) => eventOf(context, "CARDS_DISCARDED")?.cardIds.includes(source) ?? false,
    condition: (state, actor) => faceUpRoles(state, opponentOf(actor)).length > 0,
    targeting: (state, actor) => ({ choices: faceUpRoles(state, opponentOf(actor)), min: 1, max: 1, prompt: "选择敌方场上 1 张角色，把此卡结附并撤退该角色其他所有结附卡" }),
    buildOperations: (state, _actor, source, selected) => [{ kind: "ATTACH", cardId: source, hostCardId: selected[0], sourceCardId: source }, ...((state.attachments[selected[0]] ?? []).length > 0 ? [{ kind: "RETREAT" as const, cardIds: [...state.attachments[selected[0]]], sourceCardId: source, requiresPreviousSuccess: true }] : [])],
  },
  {
    cardNo: "BP01-099", effectId: "pym-arrow-hawkeye", label: "皮姆箭·高阶入场裁剪", trigger: "CHARACTER_PLACED", sourceZones: ["field", "base"], optional: true, ruleRefs: ["301.13", "301.15", "301.32", "304.1"],
    contract: { cost: "resolution-first:discard-two-from-hand", duration: "instant" },
    eventFilter: (state, actor, _source, context) => { const event = eventOf(context, "CHARACTER_PLACED"); return Boolean(event?.actor === opponentOf(actor) && effectiveValueV2(state, event.cardId, "level") >= 4); },
    condition: (state, actor) => state.players[actor].hand.length >= 2 && faceUpRoles(state, opponentOf(actor)).length > 0,
    targeting: (state, actor) => ({ choices: [...state.players[actor].hand, ...faceUpRoles(state, opponentOf(actor))], min: 3, max: 3, prompt: "选择我方 2 张手牌舍弃，并选择敌方场上 1 张角色与皮姆箭一同裁剪", choiceKind: "mixed" as const }),
    validateTargets: (state, actor, _source, selected) => selected.filter((id) => state.players[actor].hand.includes(id)).length === 2 && selected.filter((id) => faceUpRoles(state, opponentOf(actor)).includes(id)).length === 1 ? null : "必须选择 2 张手牌和敌方场上 1 张角色",
    buildOperations: (state, actor, source, selected) => [{ kind: "DISCARD", cardIds: selected.filter((id) => state.players[actor].hand.includes(id)) }, { kind: "BANISH", cardIds: [source, selected.find((id) => faceUpRoles(state, opponentOf(actor)).includes(id))!], sourceCardId: source, requiresPreviousSuccess: true }],
  },
  {
    cardNo: "BP01-100", effectId: "sound-disarm-daredevil", label: "听声缴械·入场减 R", trigger: "CHARACTER_PLACED", sourceZones: ["field", "base"], ruleRefs: ["301.32", "301.41", "304.1", "305.1"],
    contract: { cost: "none", duration: "turn" },
    eventFilter: (_state, actor, source, context) => { const event = eventOf(context, "CHARACTER_PLACED"); return event?.actor === actor && event.cardId === source; },
    condition: (state, actor) => faceUpRoles(state, opponentOf(actor)).length > 0,
    targeting: (state, actor) => ({ choices: faceUpRoles(state, opponentOf(actor)), min: 1, max: 1, prompt: "选择敌方场上 1 张角色，本回合 R-1" }),
    buildOperations: (_state, _actor, source, selected) => [modifier(source, selected[0], "range", -1, "sound-disarm")],
  },
  {
    cardNo: "BP01-101", effectId: "split-arrow-retreat-base", label: "分导箭·撤退基地费用", trigger: "ATTACK_DECLARED", sourceZones: ["field", "base"], optional: true, usage: "turn_once", ruleRefs: ["301.12", "301.32", "304.1"],
    onAttackTarget: true,
    contract: { cost: "resolution-first:retreat-one-to-three-own-base-cards", duration: "instant" },
    eventFilter: (_state, actor, _source, context) => { const event = eventOf(context, "ATTACK_DECLARED"); return Boolean(event && event.actor === opponentOf(actor) && event.target.kind === "breach"); },
    condition: (state, actor, source) => !state.usage.effectUseKeysThisTurn.includes(useKey(source, "split-arrow-retreat-base")) && state.players[actor].baseCards.length + state.players[actor].baseCovered.length > 0,
    targeting: (state, actor) => { const choices = cardsInBase(state, actor); return { choices, min: 1, max: Math.min(3, choices.length), prompt: "选择我方基地最多 3 张卡撤退，以撤退数量作为 X" }; },
    buildOperations: (_state, _actor, source, selected) => [{ kind: "RETREAT", cardIds: [...selected], sourceCardId: source }, { kind: "MARK_EFFECT_USED", key: useKey(source, "split-arrow-retreat-base"), requiresPreviousSuccess: true }],
  },
  {
    cardNo: "BP01-101", effectId: "split-arrow-place", follows: "split-arrow-retreat-base", label: "分导箭·原本等级入场", trigger: "CARDS_RETREATED", sourceZones: ["field", "base", "retreat"], optional: true, ruleRefs: ["301.12", "301.32", "304.1"],
    contract: { cost: "none", duration: "instant" },
    eventFilter: (_state, _actor, source, context) => { const event = eventOf(context, "CARDS_RETREATED"); return event?.reason === "effect" && event.sourceCardId === source && splitArrowCount(event) >= 1 && splitArrowCount(event) <= 3; },
    condition: (state, actor, _source, context) => { const x = splitArrowCount(eventOf(context, "CARDS_RETREATED")!); return state.players[actor].hand.some((id) => state.cards[id]?.level === x) && openFieldZones(state, actor).length > 0; },
    targeting: (state, actor, _source, context) => { const x = splitArrowCount(eventOf(context, "CARDS_RETREATED")!); return { choices: [...state.players[actor].hand.filter((id) => state.cards[id]?.level === x), ...openFieldZones(state, actor).map(zoneChoice)], min: 2, max: 2, prompt: `选择手牌 1 张原本 Lv${x} 角色及其战区放置位置`, choiceKind: "mixed" as const }; },
    validateTargets: (state, actor, _source, selected, context) => { const x = splitArrowCount(eventOf(context, "CARDS_RETREATED")!); return selected.filter((id) => state.players[actor].hand.includes(id) && state.cards[id]?.level === x).length === 1 && selected.filter((id) => id.startsWith("zone:") && openFieldZones(state, actor).includes(parseZone(id))).length === 1 ? null : "必须选择原本等级等于 X 的手牌角色和空战区"; },
    buildOperations: (state, actor, source, selected) => [{ kind: "PLACE_FIELD", cardId: selected.find((id) => state.players[actor].hand.includes(id))!, destination: parseZone(selected.find((id) => id.startsWith("zone:"))!), sourceCardId: source }],
  },
  banishRetreatedSelf("BP01-102", "quantum-collapse-self", "量子坍塌·自身裁剪"),
  {
    cardNo: "BP01-102", effectId: "quantum-collapse-enemy-base", follows: "quantum-collapse-self", label: "量子坍塌·低阶基地裁剪", trigger: "CARDS_BANISHED", sourceZones: ["void"], ruleRefs: ["301.15", "301.32", "304.1"],
    contract: { cost: "none", duration: "instant" },
    eventFilter: (_state, _actor, source, context) => eventOf(context, "CARDS_BANISHED")?.sourceCardId === source,
    condition: (state, actor) => state.players[opponentOf(actor)].baseCards.some((id) => effectiveValueV2(state, id, "level") <= 3),
    targeting: (state, actor) => ({ choices: state.players[opponentOf(actor)].baseCards.filter((id) => effectiveValueV2(state, id, "level") <= 3), min: 1, max: 1, prompt: "选择敌方基地 1 张 Lv3 或以下角色裁剪" }),
    buildOperations: (_state, _actor, source, selected) => [{ kind: "BANISH", cardIds: [selected[0]], sourceCardId: source }],
  },
  {
    cardNo: "BP01-103", effectId: "tactical-intimidation-winter-soldier", label: "战术恐吓·先锋后移", trigger: "BATTLE_BASE_MOVED", sourceZones: ["field", "base"], optional: true, ruleRefs: ["301.23", "301.32", "304.1"],
    contract: { cost: "none", target: "opponent-vanguard-to-rear", duration: "instant" },
    eventFilter: (_state, actor, source, context) => { const event = eventOf(context, "BATTLE_BASE_MOVED"); return event?.actor === actor && event.cardId === source; },
    condition: (state, actor) => Boolean(state.players[opponentOf(actor)].field.vanguard[0] && canMoveByEffect(state, state.players[opponentOf(actor)].field.vanguard[0]) && !state.players[opponentOf(actor)].field.rear[0]),
    buildOperations: (state, actor, source) => [{ kind: "MOVE_FIELD", cardId: state.players[opponentOf(actor)].field.vanguard[0], destination: "rear", sourceCardId: source }],
  },
  {
    cardNo: "BP01-104", effectId: "rewind-witch-pair", label: "时光倒流·同等级回顶", trigger: "CARDS_DISCARDED", sourceZones: ["retreat"], optional: true, ruleRefs: ["301.13", "301.32", "304.1"],
    contract: { cost: "none", duration: "instant" },
    eventFilter: (_state, _actor, source, context) => eventOf(context, "CARDS_DISCARDED")?.cardIds.includes(source) ?? false,
    condition: (state, actor) => matchingBattleRoles(state, actor).length > 0,
    targeting: (state, actor) => ({ choices: matchingBattleRoles(state, actor), min: 2, max: 2, prompt: "选择双方战区各 1 张 Lv 相同的角色移回各自卡组顶", choiceKind: "mixed" as const }),
    validateTargets: (state, actor, _source, selected) => { const own = selected.find((id) => battleRoles(state, actor).includes(id)); const enemy = selected.find((id) => battleRoles(state, opponentOf(actor)).includes(id)); return own && enemy && effectiveValueV2(state, own, "level") === effectiveValueV2(state, enemy, "level") ? null : "必须选择双方各 1 张等级相同的战区角色"; },
    buildOperations: (state, actor, source, selected) => [{ kind: "MOVE_TO_DECK_TOP", cardId: selected.find((id) => battleRoles(state, actor).includes(id))!, sourceCardId: source }, { kind: "MOVE_TO_DECK_TOP", cardId: selected.find((id) => battleRoles(state, opponentOf(actor)).includes(id))!, sourceCardId: source }],
  },
  {
    cardNo: "BP01-104", effectId: "rewind-witch-bottom", label: "时光倒流·撤退区回底", activation: "action", usage: "turn_once", sourceZones: ["field"], ruleRefs: ["301.13", "301.32", "304.2"],
    contract: { cost: "none", duration: "instant" },
    canActivate: (state, actor, source) => !state.usage.effectUseKeysThisTurn.includes(useKey(source, "rewind-witch-bottom")) && state.players[actor].retreat.length > 0,
    targeting: (state, actor) => ({ choices: [...state.players[actor].retreat], min: 1, max: 1, prompt: "选择我方撤退区 1 张角色移回卡组底" }),
    buildOperations: (_state, _actor, source, selected) => [{ kind: "MOVE_TO_DECK_BOTTOM", cardId: selected[0] }, { kind: "MARK_EFFECT_USED", key: useKey(source, "rewind-witch-bottom"), requiresPreviousSuccess: true }],
  },
  {
    cardNo: "BP01-105", effectId: "mind-sync-panther", label: "精神同步·强敌增幅", trigger: "ATTACK_DECLARED", sourceZones: ["field", "base"], usage: "turn_once", ruleRefs: ["301.32", "301.41", "304.1"],
    contract: { cost: "none", target: "friendly-attacker", duration: "turn" },
    eventFilter: (state, actor, _source, context) => { const event = eventOf(context, "ATTACK_DECLARED"); return Boolean(event?.actor === actor && event.target.kind === "character" && effectiveValueV2(state, event.target.cardId, "power") >= 5000); },
    condition: (state, _actor, source) => !state.usage.effectUseKeysThisTurn.includes(useKey(source, "mind-sync-panther")),
    buildOperations: (_state, _actor, source, _selected, context) => [{ ...modifier(source, eventOf(context, "ATTACK_DECLARED")!.attackerId, "power", 1000, "mind-sync") }, { kind: "MARK_EFFECT_USED", key: useKey(source, "mind-sync-panther"), requiresPreviousSuccess: true }],
  },
  {
    cardNo: "BP01-106", effectId: "search-comrade-falcon", label: "搜寻战友·绿色换二抽", trigger: "CHARACTER_SUMMONED", sourceZones: ["field", "base"], optional: true, ruleRefs: ["301.13", "301.32", "304.1"],
    contract: { cost: "resolution-first:discard-one-green-from-hand", duration: "instant" },
    eventFilter: summonedSelf,
    condition: (state, actor) => state.players[actor].hand.some((id) => state.cards[id]?.attribute === 4) && state.players[actor].deck.length > 0,
    targeting: (state, actor) => ({ choices: state.players[actor].hand.filter((id) => state.cards[id]?.attribute === 4), min: 1, max: 1, prompt: "选择我方手牌 1 张绿色角色舍弃，然后抽 2 张卡" }),
    buildOperations: (_state, actor, source, selected) => [{ kind: "DISCARD", cardIds: [selected[0]] }, { kind: "DRAW", actor, count: 2, sourceCardId: source, requiresPreviousSuccess: true }],
  },
  {
    cardNo: "BP01-107", effectId: "freedom-glory-cover", label: "自由威光·撤退后盖放", trigger: "CARDS_DISCARDED", sourceZones: ["retreat"], optional: true, ruleRefs: ["301.12", "301.32", "304.1"],
    contract: { cost: "none", target: "self-to-own-covered-base", duration: "instant" },
    eventFilter: (_state, _actor, source, context) => eventOf(context, "CARDS_DISCARDED")?.cardIds.includes(source) ?? false,
    condition: (state, actor) => state.players[actor].baseCards.length + state.players[actor].baseCovered.length < 6,
    buildOperations: (_state, _actor, source) => [{ kind: "MOVE_TO_BASE", cardId: source, face: "down", sourceCardId: source }],
  },
  {
    cardNo: "BP01-108", effectId: "airbag-arrow-hawkeye", label: "安全气囊箭·复仇者换盖卡", activation: "action", usage: "turn_once", sourceZones: ["field", "base"], ruleRefs: ["301.13", "301.32", "304.2"],
    contract: { cost: "resolution-first:discard-one-avenger-from-hand", duration: "instant" },
    canActivate: (state, actor, source) => !state.usage.effectUseKeysThisTurn.includes(useKey(source, "airbag-arrow-hawkeye")) && state.players[actor].hand.some((id) => state.cards[id]?.features.some((feature) => feature.includes("复仇者联盟"))) && state.players[actor].deck.length > 0 && state.players[actor].baseCards.length + state.players[actor].baseCovered.length < 6,
    targeting: (state, actor) => ({ choices: state.players[actor].hand.filter((id) => state.cards[id]?.features.some((feature) => feature.includes("复仇者联盟"))), min: 1, max: 1, prompt: "选择我方手牌 1 张复仇者联盟角色舍弃，把卡组顶最多 2 张卡盖放基地" }),
    buildOperations: (state, actor, source, selected) => { const count = Math.min(2, state.players[actor].deck.length, 6 - state.players[actor].baseCards.length - state.players[actor].baseCovered.length); return [{ kind: "DISCARD", cardIds: [selected[0]] }, ...state.players[actor].deck.slice(0, count).map((cardId) => ({ kind: "MOVE_TO_BASE" as const, cardId, face: "down" as const, sourceCardId: source, requiresPreviousSuccess: true })), { kind: "MARK_EFFECT_USED", key: useKey(source, "airbag-arrow-hawkeye"), requiresPreviousSuccess: true }]; },
  },
  {
    cardNo: "BP01-109", effectId: "sound-location-daredevil", label: "听声辨位·敌方盖放手牌", trigger: "CHARACTER_PLACED", sourceZones: ["field", "base"], targetingActor: "opponent", ruleRefs: ["301.12", "301.32", "304.1"],
    contract: { cost: "none", duration: "instant" },
    eventFilter: (_state, actor, source, context) => { const event = eventOf(context, "CHARACTER_PLACED"); return event?.actor === actor && event.cardId === source; },
    condition: (state, actor) => state.players[opponentOf(actor)].hand.length > 0 && state.players[opponentOf(actor)].baseCards.length + state.players[opponentOf(actor)].baseCovered.length < 6,
    targeting: (state, actor) => ({ choices: [...state.players[opponentOf(actor)].hand], min: 1, max: 1, prompt: "选择你自己的 1 张手牌盖放进基地" }),
    buildOperations: (_state, _actor, source, selected) => [{ kind: "MOVE_TO_BASE", cardId: selected[0], face: "down", sourceCardId: source }],
  },
  banishRetreatedSelf("BP01-111", "quantum-gate-banish", "量子门·自身裁剪"),
  {
    cardNo: "BP01-111", effectId: "quantum-gate-move", follows: "quantum-gate-banish", label: "量子门·战基移动", trigger: "CARDS_BANISHED", sourceZones: ["void"], ruleRefs: ["301.23", "301.32", "304.1"],
    ...moveAfterBanish("选择我方场上 1 张角色及其合法战基移动目的地", "必须选择可移动角色及其合法目的地"),
  },
  {
    cardNo: "BP01-112", effectId: "black-shroud-daredevil", label: "漆黑笼罩·撤退敌方盖卡", trigger: "CHARACTER_PLACED", sourceZones: ["field", "base"], ruleRefs: ["301.12", "301.32", "304.1"],
    contract: { cost: "none", target: "one-random-opposing-set-base-card", duration: "instant" },
    eventFilter: (_state, actor, source, context) => { const event = eventOf(context, "CHARACTER_PLACED"); return event?.actor === actor && event.cardId === source; },
    condition: (state, actor) => state.players[opponentOf(actor)].baseCovered.length > 0,
    buildOperations: (_state, actor, source) => [{ kind: "RETREAT_RANDOM_BASE_COVERED", actor: opponentOf(actor), sourceCardId: source }],
  },
  {
    cardNo: "BP01-113", effectId: "sudden-falcon", label: "突如其来·后卫攻击移动", trigger: "ATTACK_DECLARED", sourceZones: ["field", "base"], optional: true, usage: "turn_once", ruleRefs: ["301.23", "301.32", "304.1"],
    contract: { cost: "none", duration: "instant" },
    eventFilter: (state, actor, _source, context) => { const event = eventOf(context, "ATTACK_DECLARED"); return Boolean(event?.actor === opponentOf(actor) && state.players[opponentOf(actor)].field.rear.includes(event.attackerId)); },
    condition: (state, actor, source) => !state.usage.effectUseKeysThisTurn.includes(useKey(source, "sudden-falcon")) && battleBaseMoveChoices(state, actor, source).length > 0,
    targeting: (state, actor, source) => ({ choices: battleBaseMoveChoices(state, actor, source), min: 1, max: 1, prompt: "选择猎鹰本次战基移动的合法目的地", choiceKind: "field_location" as const }),
    buildOperations: (_state, _actor, source, selected) => [{ kind: "MOVE_BATTLE_BASE", cardId: source, destination: selected[0].slice(5) as FieldZoneV2 | "base" }, { kind: "MARK_EFFECT_USED", key: useKey(source, "sudden-falcon"), requiresPreviousSuccess: true }],
  },
  {
    cardNo: "BP01-114", effectId: "hit-and-run-winter-soldier", label: "打带跑·移动压制", trigger: "BATTLE_BASE_MOVED", sourceZones: ["field", "base"], ruleRefs: ["301.23", "301.32", "301.41", "304.1"],
    contract: { cost: "none", duration: "turn" },
    eventFilter: (_state, actor, source, context) => { const event = eventOf(context, "BATTLE_BASE_MOVED"); return event?.actor === actor && event.cardId === source; },
    condition: (state, actor) => battleRoles(state, opponentOf(actor)).length > 0,
    targeting: (state, actor) => ({ choices: battleRoles(state, opponentOf(actor)), min: 1, max: 1, prompt: "选择敌方战区 1 张角色，本回合战力 -1000" }),
    buildOperations: (_state, _actor, source, selected) => [modifier(source, selected[0], "power", -1000, "hit-and-run")],
  },
  {
    cardNo: "BP01-116", effectId: "rear-guard-evacuation-base", label: "殿后撤离·角色移入基地", trigger: "ATTACK_DECLARED", sourceZones: ["field", "base"], optional: true, ruleRefs: ["301.12", "301.23", "301.32", "304.1"],
    contract: { cost: "none", duration: "instant" },
    eventFilter: (state, actor, _source, context) => { const event = eventOf(context, "ATTACK_DECLARED"); return Boolean(event?.actor === opponentOf(actor) && (state.players[opponentOf(actor)].field.flankLeft.includes(event.attackerId) || state.players[opponentOf(actor)].field.flankRight.includes(event.attackerId))); },
    condition: (state, actor) => movableToBase(state, actor).length > 0,
    targeting: (state, actor) => ({ choices: movableToBase(state, actor), min: 1, max: 1, prompt: "选择我方战区 1 张角色移动至基地" }),
    buildOperations: (_state, _actor, source, selected) => [{ kind: "MOVE_BATTLE_BASE", cardId: selected[0], destination: "base", sourceCardId: source }],
  },
  {
    cardNo: "BP01-116", effectId: "rear-guard-evacuation-move", follows: "rear-guard-evacuation-base", label: "殿后撤离·猎鹰战基移动", trigger: "BATTLE_BASE_MOVED", sourceZones: ["field", "base"], ruleRefs: ["301.23", "301.32", "304.1"],
    contract: { cost: "none", duration: "instant" },
    eventFilter: (_state, _actor, source, context) => eventOf(context, "BATTLE_BASE_MOVED")?.sourceCardId === source,
    condition: (state, actor, source) => battleBaseMoveChoices(state, actor, source).length > 0,
    targeting: (state, actor, source) => ({ choices: battleBaseMoveChoices(state, actor, source), min: 1, max: 1, prompt: "选择猎鹰本次战基移动的合法目的地", choiceKind: "field_location" as const }),
    buildOperations: (_state, _actor, source, selected) => [{ kind: "MOVE_BATTLE_BASE", cardId: source, destination: selected[0].slice(5) as FieldZoneV2 | "base" }],
  },
  ...drawThenDiscard({
    cardNo: "BP01-118", sourceZones: ["field", "base"], match: "source-and-actor",
    draw: {
      effectId: "run-search-draw", label: "跑带搜·移动抽牌", trigger: "BATTLE_BASE_MOVED", ruleRefs: ["301.13", "301.23", "301.32", "304.1"],
      eventFilter: (_state, actor, source, context) => {
        const event = eventOf(context, "BATTLE_BASE_MOVED");
        return event?.actor === actor && event.cardId === source;
      },
    },
    discard: { effectId: "run-search-discard", label: "跑带搜·抽后舍弃", ruleRefs: ["301.13", "301.32", "304.1"] },
    prompt: "抽牌后选择我方 1 张手牌舍弃",
  }),
  {
    cardNo: "BP01-119", effectId: "fair-justice-captain", label: "公平正义·Lv6 替换", trigger: "CARDS_DISCARDED", sourceZones: ["retreat"], optional: true, ruleRefs: ["301.12", "301.23", "301.32", "304.1"],
    contract: { cost: "none", duration: "instant" },
    eventFilter: (_state, _actor, source, context) => eventOf(context, "CARDS_DISCARDED")?.cardIds.includes(source) ?? false,
    condition: (state, actor) => faceUpRoles(state, actor).some((id) => canMoveByEffect(state, id) && effectiveValueV2(state, id, "level") === 6),
    targeting: (state, actor) => ({ choices: faceUpRoles(state, actor).filter((id) => canMoveByEffect(state, id) && effectiveValueV2(state, id, "level") === 6), min: 1, max: 1, prompt: "选择我方场上 1 张 Lv6 角色与撤退区的美国队长互相替换" }),
    buildOperations: (_state, _actor, source, [target]) => [{ kind: "SWAP_POSITIONS", cardIds: [source, target], sourceCardId: source }],
  },
  banishRetreatedSelf("BP01-120", "quantum-tunneling-banish", "量子隧穿·自身裁剪"),
  {
    cardNo: "BP01-120", effectId: "quantum-tunneling-return", follows: "quantum-tunneling-banish", label: "量子隧穿·虚空角色回顶", trigger: "CARDS_BANISHED", sourceZones: ["void"], ruleRefs: ["301.13", "301.32", "304.1"],
    contract: { cost: "none", duration: "instant" },
    eventFilter: (_state, _actor, source, context) => eventOf(context, "CARDS_BANISHED")?.sourceCardId === source,
    condition: (state, actor, source) => state.players[actor].void.some((id) => id !== source && state.cards[id]?.level === 3 && !state.cards[id]?.name.includes("蚁人")),
    targeting: (state, actor, source) => ({ choices: state.players[actor].void.filter((id) => id !== source && state.cards[id]?.level === 3 && !state.cards[id]?.name.includes("蚁人")), min: 1, max: 1, prompt: "选择我方虚空区 1 张原本 Lv3 且非蚁人的角色移回卡组顶" }),
    buildOperations: (_state, _actor, source, selected) => [{ kind: "MOVE_TO_DECK_TOP", cardId: selected[0], sourceCardId: source }],
  },
];
