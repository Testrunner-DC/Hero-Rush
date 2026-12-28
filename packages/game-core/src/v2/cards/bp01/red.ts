import { sourcePlaced } from "../../effects/sourceEvents";
import { movableToBase } from "../../effects/battleBaseTargets";
import {
  battleRoles,
  eventOf,
  faceUpRoles,
  openFieldZones,
  opponentOf,
  parseFieldZone as parseZone,
  useKey,
  zoneChoice,
} from "../../effects/selectors";
import { coverableDeckCount, coverDeckTop } from "../../effects/combinations";
import { effectiveValueV2 } from "../../effects/effectiveValues";
import { type EffectDefinitionV2 } from "../../effects/registry";

import { modifier, summonedSelf, revealThenKeepOne, mk44Attach } from "./mechanisms";

export const redEffects: EffectDefinitionV2[] = [
  {
    cardNo: "BP01-001", effectId: "antimatter-iron-man-banish", label: "反物质·号召裁剪", trigger: "CHARACTER_SUMMONED", sourceZones: ["field", "base"], ruleRefs: ["301.15", "301.32", "304.1"],
    contract: { cost: "none", duration: "instant" },
    eventFilter: summonedSelf,
    condition: (state, actor, _source, context) => { const x = eventOf(context, "CHARACTER_SUMMONED")?.paymentCardIds.length ?? 0; return faceUpRoles(state, opponentOf(actor)).some((id) => effectiveValueV2(state, id, "level") <= x); },
    targeting: (state, actor, _source, context) => { const x = eventOf(context, "CHARACTER_SUMMONED")!.paymentCardIds.length; return { choices: faceUpRoles(state, opponentOf(actor)).filter((id) => effectiveValueV2(state, id, "level") <= x), min: 1, max: 1, prompt: `选择敌方场上 1 张 Lv${x} 或以下角色裁剪` }; },
    buildOperations: (_state, _actor, source, selected) => [{ kind: "BANISH", cardIds: [selected[0]], sourceCardId: source }],
  },
  {
    cardNo: "BP01-002", effectId: "shadow-agent-widow-response", label: "潜龙谍影·战力压制", activation: "response", sourceZones: ["hand"], ruleRefs: ["301.13", "301.32", "301.41", "304.2"],
    contract: { cost: "resolution-first:discard-self-from-hand", duration: "turn" },
    canActivate: (state, actor) => battleRoles(state, opponentOf(actor)).length > 0,
    targeting: (state, actor) => ({ choices: battleRoles(state, opponentOf(actor)), min: 1, max: 1, prompt: "舍弃此卡，并选择敌方战区 1 张角色本回合战力 -2000" }),
    buildOperations: (_state, _actor, source, selected) => [{ kind: "DISCARD", cardIds: [source] }, { ...modifier(source, selected[0], "power", -2000, "shadow-agent"), requiresPreviousSuccess: true }],
  },
  {
    cardNo: "BP01-003", effectId: "thunder-confidant-end", label: "雷霆知音·未攻击惩戒", trigger: "END_TRIGGERS_PROCESSED", sourceZones: ["field"], ruleRefs: ["301.32", "301.41", "304.1"],
    contract: { cost: "none", duration: "turn" },
    eventFilter: (state, actor, source, context) => eventOf(context, "END_TRIGGERS_PROCESSED")?.actor === actor && (state.players[actor].field.flankLeft.includes(source) || state.players[actor].field.flankRight.includes(source)) && !(state.usage.attackedCardIdsByPlayer[actor] ?? []).includes(source),
    condition: (state, actor) => battleRoles(state, opponentOf(actor)).length > 0,
    targeting: (state, actor) => ({ choices: battleRoles(state, opponentOf(actor)), min: 1, max: 1, prompt: "选择敌方战区 1 张角色，使其本回合失去等同雷神当前战力的战力" }),
    buildOperations: (state, _actor, source, selected) => [modifier(source, selected[0], "power", -effectiveValueV2(state, source, "power"), "thunder-confidant")],
  },
  {
    cardNo: "BP01-005", effectId: "red-room-specimen-boost", label: "红房实验品·攻击支援", trigger: "ATTACK_DECLARED", sourceZones: ["hand"], optional: true, ruleRefs: ["301.13", "301.32", "301.41", "304.1"],
    contract: { cost: "resolution-first:discard-self-from-hand", duration: "turn" },
    eventFilter: (state, actor, _source, context) => { const event = eventOf(context, "ATTACK_DECLARED"); return Boolean(event && event.actor === actor && state.cards[event.attackerId]?.attribute === 1); },
    condition: (state, actor) => battleRoles(state, actor).some((id) => state.cards[id]?.attribute === 1),
    targeting: (state, actor) => ({ choices: battleRoles(state, actor).filter((id) => state.cards[id]?.attribute === 1), min: 1, max: 1, prompt: "舍弃此卡，并选择我方战区 1 张红色角色本回合战力 +3000" }),
    buildOperations: (_state, _actor, source, selected) => [{ kind: "DISCARD", cardIds: [source] }, { ...modifier(source, selected[0], "power", 3000, "red-room"), requiresPreviousSuccess: true }],
  },
  {
    cardNo: "BP01-007", effectId: "void-reconstruction-vision", label: "虚空重构·幻视归来", trigger: "CARDS_BANISHED", sourceZones: ["void"], optional: true, ruleRefs: ["301.12", "301.13", "301.15", "301.32", "301.41", "304.1"],
    contract: { cost: "resolution-first:discard-two-from-hand", duration: "turn" },
    eventFilter: (_state, _actor, source, context) => eventOf(context, "CARDS_BANISHED")?.fromRetreatCardIds?.includes(source) ?? false,
    condition: (state, actor) => state.players[actor].hand.length >= 2 && openFieldZones(state, actor).length > 0,
    targeting: (state, actor) => ({ choices: [...state.players[actor].hand, ...openFieldZones(state, actor).map(zoneChoice)], min: 3, max: 3, prompt: "选择 2 张手牌舍弃，并选择幻视放置的空战区", choiceKind: "mixed" as const }),
    validateTargets: (state, actor, _source, selected) => selected.filter((id) => state.players[actor].hand.includes(id)).length === 2 && selected.filter((id) => id.startsWith("zone:") && openFieldZones(state, actor).includes(parseZone(id))).length === 1 ? null : "必须选择 2 张手牌和 1 个空战区",
    buildOperations: (state, actor, source, selected) => {
      const hand = selected.filter((id) => state.players[actor].hand.includes(id));
      const zone = parseZone(selected.find((id) => id.startsWith("zone:"))!);
      const enemyVanguard = state.players[opponentOf(actor)].field.vanguard[0];
      return [{ kind: "DISCARD", cardIds: hand }, { kind: "PLACE_FIELD", cardId: source, destination: zone, sourceCardId: source, requiresPreviousSuccess: true }, ...(enemyVanguard ? [{ ...modifier(source, enemyVanguard, "power", -1000, "void-reconstruction"), requiresPreviousSuccess: true }] : [])];
    },
  },
  {
    cardNo: "BP01-008", effectId: "unload-pulse-banish-attachments", label: "卸载脉冲·清除结附", trigger: "CHARACTER_PLACED", sourceZones: ["field", "base"], optional: true, ruleRefs: ["301.15", "301.25", "301.32", "304.1"],
    contract: { cost: "none", target: "all-attachments-on-both-players-face-up-characters", duration: "instant" },
    eventFilter: sourcePlaced,
    condition: (state) => ([0, 1] as const).flatMap((seat) => faceUpRoles(state, seat)).some((host) => (state.attachments[host] ?? []).length > 0),
    buildOperations: (state, _actor, source) => [{ kind: "BANISH", cardIds: ([0, 1] as const).flatMap((seat) => faceUpRoles(state, seat)).flatMap((host) => state.attachments[host] ?? []), sourceCardId: source }],
  },
  {
    cardNo: "BP01-009", effectId: "assemble-pulse-iron-man", label: "组装脉冲·裁剪压制", activation: "action", usage: "turn_once", sourceZones: ["field"], ruleRefs: ["301.13", "301.15", "301.32", "301.41", "304.2"],
    contract: { cost: "resolution-first:banish-one-red-level-5-or-higher-from-own-retreat", duration: "turn" },
    canActivate: (state, actor, source) => state.players[actor].baseCards.length + state.players[actor].baseCovered.length === 0 && !state.usage.effectUseKeysThisTurn.includes(useKey(source, "assemble-pulse-iron-man")) && state.players[actor].retreat.some((id) => effectiveValueV2(state, id, "level") >= 5 && state.cards[id]?.attribute === 1) && battleRoles(state, opponentOf(actor)).length > 0,
    targeting: (state, actor) => ({ choices: [...state.players[actor].retreat.filter((id) => effectiveValueV2(state, id, "level") >= 5 && state.cards[id]?.attribute === 1), ...battleRoles(state, opponentOf(actor))], min: 2, max: 2, prompt: "选择我方撤退区 1 张 Lv5+ 红色角色裁剪，并选择敌方战区 1 张角色战力 -1000", choiceKind: "mixed" as const }),
    validateTargets: (state, actor, _source, selected) => selected.filter((id) => state.players[actor].retreat.includes(id) && effectiveValueV2(state, id, "level") >= 5 && state.cards[id]?.attribute === 1).length === 1 && selected.filter((id) => battleRoles(state, opponentOf(actor)).includes(id)).length === 1 ? null : "必须选择 1 张合法裁剪费用和 1 张敌方战区角色",
    buildOperations: (state, actor, source, selected) => {
      const cost = selected.find((id) => state.players[actor].retreat.includes(id))!;
      const target = selected.find((id) => battleRoles(state, opponentOf(actor)).includes(id))!;
      return [{ kind: "BANISH", cardIds: [cost], sourceCardId: source }, { ...modifier(source, target, "power", -1000, "assemble-pulse"), requiresPreviousSuccess: true }, { kind: "MARK_EFFECT_USED", key: useKey(source, "assemble-pulse-iron-man"), requiresPreviousSuccess: true }];
    },
  },
  {
    cardNo: "BP01-010", effectId: "evolution-load-attach", label: "进化加载·机械结附", activation: "action", sourceZones: ["hand"], ruleRefs: ["301.25", "301.32", "304.2"],
    contract: { cost: "none", duration: "instant" },
    canActivate: (state, actor) => faceUpRoles(state, actor).some((id) => effectiveValueV2(state, id, "level") >= 4 && state.cards[id]?.features.some((feature) => feature.includes("机械"))),
    targeting: (state, actor) => ({ choices: faceUpRoles(state, actor).filter((id) => effectiveValueV2(state, id, "level") >= 4 && state.cards[id]?.features.some((feature) => feature.includes("机械"))), min: 1, max: 1, prompt: "选择我方场上 1 张 Lv4+【机械】角色作为结附宿主" }),
    buildOperations: (_state, _actor, source, selected) => [{ kind: "ATTACH", cardId: source, hostCardId: selected[0], sourceCardId: source }],
  },
  {
    cardNo: "BP01-010", effectId: "evolution-load-rear-recover", label: "进化加载·后卫回收", activation: "action", usage: "turn_once", sourceZones: ["field"], ruleRefs: ["301.12", "301.28", "301.32", "304.2"],
    contract: { cost: "none", duration: "instant" },
    canActivate: (state, actor, source) => state.players[actor].field.rear.includes(source) && !state.usage.effectUseKeysThisTurn.includes(useKey(source, "evolution-load-rear-recover")) && state.players[actor].baseCovered.length > 0,
    targeting: (state, actor) => ({ choices: [...state.players[actor].baseCovered], min: 1, max: 1, prompt: "选择我方基地 1 张盖卡展示；若为 Lv1【机械】角色则移回手牌" }),
    buildOperations: (state, _actor, source, selected) => [{ kind: "REVEAL", cardIds: [selected[0]], sourceCardId: source }, ...(effectiveValueV2(state, selected[0], "level") === 1 && state.cards[selected[0]]?.features.some((feature) => feature.includes("机械")) ? [{ kind: "MOVE_TO_HAND" as const, cardIds: [selected[0]], sourceCardId: source, requiresPreviousSuccess: true }] : []), { kind: "MARK_EFFECT_USED", key: useKey(source, "evolution-load-rear-recover"), requiresPreviousSuccess: true }],
  },
  {
    cardNo: "BP01-011", effectId: "gale-thunder-thor", label: "疾风迅雷·额外攻击", trigger: "CHARACTER_SUMMONED", sourceZones: ["field", "base"], ruleRefs: ["301.12", "301.32", "304.1"],
    contract: { cost: "none", target: "controller-draw-and-self-extra-character-attack", duration: "turn" },
    eventFilter: summonedSelf,
    condition: (state, actor) => state.players[actor].deck.length > 0,
    buildOperations: (_state, actor, source) => [{ kind: "DRAW", actor, count: 1, sourceCardId: source }, { kind: "GRANT_ADDITIONAL_CHARACTER_ATTACK", cardId: source, requiresPreviousSuccess: true }],
  },
  {
    cardNo: "BP01-012", effectId: "thunder-flash-charge", label: "雷霆闪充·卡组顶盖放", trigger: "CHARACTER_SUMMONED", sourceZones: ["field"], optional: true, ruleRefs: ["301.12", "301.28", "301.32", "304.1"],
    contract: { cost: "none", target: "own-deck-top-two", duration: "instant" },
    eventFilter: (_state, actor, source, context) => { const event = eventOf(context, "CHARACTER_SUMMONED"); return event?.actor === actor && event.cardId === source && event.destination !== "base"; },
    condition: (state, actor) => state.players[actor].baseCards.some((id) => state.cards[id]?.attribute === 1) && coverableDeckCount(state, actor) >= 2,
    buildOperations: (state, actor, sourceCardId) => coverDeckTop(state, actor, 2, { sourceCardId }),
  },
  {
    cardNo: "BP01-013", effectId: "wakanda-forever-cover", label: "瓦坎达万岁·移动盖伏", trigger: "CHARACTER_SUMMONED", sourceZones: ["field", "base"], ruleRefs: ["301.12", "301.23", "301.28", "301.32", "304.1"],
    contract: { cost: "none", duration: "instant" },
    eventFilter: summonedSelf,
    condition: (state, actor) => movableToBase(state, opponentOf(actor)).some((id) => state.cards[id]?.features.some((feature) => feature.includes("人类")) && effectiveValueV2(state, id, "power") >= 5000),
    targeting: (state, actor) => ({ choices: movableToBase(state, opponentOf(actor)).filter((id) => state.cards[id]?.features.some((feature) => feature.includes("人类")) && effectiveValueV2(state, id, "power") >= 5000), min: 1, max: 1, prompt: "选择敌方战区 1 张战力 5000+【人类】角色移动至其基地并盖伏" }),
    buildOperations: (_state, _actor, _source, selected) => [{ kind: "MOVE_BATTLE_BASE", cardId: selected[0], destination: "base" }, { kind: "COVER", cardId: selected[0], requiresPreviousSuccess: true }],
  },
  {
    cardNo: "BP01-014", effectId: "defense-program-ultron", label: "防御程序·奥创撤退", trigger: "CHARACTER_SUMMONED", sourceZones: ["field", "base"], optional: true, ruleRefs: ["301.14", "301.32", "304.1"],
    contract: { cost: "none", duration: "instant" },
    eventFilter: summonedSelf,
    condition: (state, actor, source) => faceUpRoles(state, actor).some((id) => id !== source && state.cards[id]?.name.includes("奥创")) && battleRoles(state, opponentOf(actor)).some((id) => effectiveValueV2(state, id, "level") <= 3),
    targeting: (state, actor) => ({ choices: battleRoles(state, opponentOf(actor)).filter((id) => effectiveValueV2(state, id, "level") <= 3), min: 1, max: 1, prompt: "选择敌方战区 1 张 Lv3 或以下角色撤退" }),
    buildOperations: (_state, _actor, _source, selected) => [{ kind: "RETREAT", cardIds: [selected[0]] }],
  },
  {
    cardNo: "BP01-015", effectId: "disintegration-ray-vision", label: "瓦解射线·低战力裁剪", trigger: "CHARACTER_SUMMONED", sourceZones: ["field", "base"], optional: true, ruleRefs: ["301.15", "301.32", "304.1"],
    contract: { cost: "none", duration: "instant" },
    eventFilter: summonedSelf,
    condition: (state, actor) => battleRoles(state, opponentOf(actor)).some((id) => effectiveValueV2(state, id, "power") <= 4000),
    targeting: (state, actor) => ({ choices: battleRoles(state, opponentOf(actor)).filter((id) => effectiveValueV2(state, id, "power") <= 4000), min: 1, max: 1, prompt: "选择敌方战区 1 张战力 4000 或以下角色裁剪" }),
    buildOperations: (_state, _actor, source, selected) => [{ kind: "BANISH", cardIds: [selected[0]], sourceCardId: source }],
  },
  {
    cardNo: "BP01-016", effectId: "higher-dimensional-shock", label: "高维震荡·高阶号召驱逐", trigger: "CHARACTER_SUMMONED", sourceZones: ["field"], optional: true, usage: "turn_once", ruleRefs: ["301.12", "301.23", "301.32", "304.1"],
    contract: { cost: "none", duration: "instant" },
    eventFilter: (state, actor, _source, context) => { const event = eventOf(context, "CHARACTER_SUMMONED"); return Boolean(event?.actor === actor && effectiveValueV2(state, event.cardId, "level") >= 4); },
    condition: (state, actor, source) => !state.usage.effectUseKeysThisTurn.includes(useKey(source, "higher-dimensional-shock")) && movableToBase(state, opponentOf(actor)).some((id) => effectiveValueV2(state, id, "level") <= 3),
    targeting: (state, actor) => ({ choices: movableToBase(state, opponentOf(actor)).filter((id) => effectiveValueV2(state, id, "level") <= 3), min: 1, max: 1, prompt: "选择敌方战区 1 张 Lv3 或以下角色移动至其基地" }),
    buildOperations: (_state, _actor, source, selected) => [{ kind: "MOVE_BATTLE_BASE", cardId: selected[0], destination: "base" }, { kind: "MARK_EFFECT_USED", key: useKey(source, "higher-dimensional-shock"), requiresPreviousSuccess: true }],
  },
  {
    cardNo: "BP01-017", effectId: "vengeful-rage-hulk", label: "复仇暴怒·撤退区裁剪", trigger: "CHARACTER_SUMMONED", sourceZones: ["field", "base"], optional: true, ruleRefs: ["301.15", "301.32", "301.41", "304.1"],
    contract: { cost: "none", duration: "turn" },
    eventFilter: summonedSelf,
    condition: (state, actor) => state.players[opponentOf(actor)].retreat.length > 0,
    targeting: (state, actor) => ({ choices: [...state.players[opponentOf(actor)].retreat], min: 1, max: 1, prompt: "选择敌方撤退区 1 张角色裁剪；如此做后浩克本回合战力 +1000" }),
    buildOperations: (_state, _actor, source, selected) => [{ kind: "BANISH", cardIds: [selected[0]], sourceCardId: source }, { ...modifier(source, source, "power", 1000, "vengeful-rage"), requiresPreviousSuccess: true }],
  },
  {
    cardNo: "BP01-018", effectId: "equal-strike-iron-man", label: "对等打击·人数劣势压制", trigger: "CHARACTER_SUMMONED", sourceZones: ["field", "base"], ruleRefs: ["301.32", "301.41", "304.1"],
    contract: { cost: "none", duration: "turn" },
    eventFilter: summonedSelf,
    condition: (state, actor) => battleRoles(state, actor).length < battleRoles(state, opponentOf(actor)).length && battleRoles(state, opponentOf(actor)).some((id) => effectiveValueV2(state, id, "level") <= 3),
    targeting: (state, actor) => ({ choices: battleRoles(state, opponentOf(actor)).filter((id) => effectiveValueV2(state, id, "level") <= 3), min: 1, max: 1, prompt: "选择敌方战区 1 张 Lv3 或以下角色本回合战力 -2000" }),
    buildOperations: (_state, _actor, source, selected) => [modifier(source, selected[0], "power", -2000, "equal-strike")],
  },
  {
    cardNo: "BP01-019", effectId: "vibranium-excavation", label: "振金挖掘·攻击增幅", trigger: "ATTACK_DECLARED", sourceZones: ["field"], optional: true, usage: "turn_once", ruleRefs: ["301.13", "301.32", "301.41", "304.1"],
    contract: { cost: "resolution-first:discard-own-deck-top-one", target: "self", duration: "turn" },
    eventFilter: (_state, actor, source, context) => { const event = eventOf(context, "ATTACK_DECLARED"); return event?.actor === actor && event.attackerId === source; },
    condition: (state, actor, source) => state.players[actor].deck.length > 0 && !state.usage.effectUseKeysThisTurn.includes(useKey(source, "vibranium-excavation")),
    buildOperations: (_state, actor, source) => [{ kind: "DISCARD_DECK_TOP", actor, count: 1 }, { ...modifier(source, source, "power", 2000, "vibranium-excavation"), requiresPreviousSuccess: true }, { kind: "MARK_EFFECT_USED", key: useKey(source, "vibranium-excavation"), requiresPreviousSuccess: true }],
  },
  {
    cardNo: "BP01-020", effectId: "tear-everything-hulk", label: "撕裂一切·裁剪抽牌", trigger: "CHARACTER_SUMMONED", sourceZones: ["field", "base"], ruleRefs: ["301.12", "301.15", "301.32", "304.1"],
    contract: { cost: "resolution-first:banish-one-red-from-own-retreat", duration: "instant" },
    eventFilter: summonedSelf,
    condition: (state, actor) => state.players[actor].deck.length > 0 && state.players[actor].retreat.some((id) => state.cards[id]?.attribute === 1),
    targeting: (state, actor) => ({ choices: state.players[actor].retreat.filter((id) => state.cards[id]?.attribute === 1), min: 1, max: 1, prompt: "选择我方撤退区 1 张红色角色裁剪；如此做后抽 1 张" }),
    buildOperations: (_state, actor, source, selected) => [{ kind: "BANISH", cardIds: [selected[0]], sourceCardId: source }, { kind: "DRAW", actor, count: 1, sourceCardId: source, requiresPreviousSuccess: true }],
  },
  ...revealThenKeepOne("BP01-021", "thunder-call-reveal", "thunder-call-select", "雷霆呼唤", "人类"),
  {
    cardNo: "BP01-022", effectId: "top-agent-widow", label: "顶级特工·常驻角色撤退", trigger: "CHARACTER_SUMMONED", sourceZones: ["field", "base"], optional: true, ruleRefs: ["301.14", "301.32", "304.1"],
    contract: { cost: "none", duration: "instant" },
    eventFilter: summonedSelf,
    condition: (state, actor, source) => faceUpRoles(state, actor).some((id) => id !== source && state.cards[id]?.features.some((feature) => feature.includes("复仇者联盟"))) && faceUpRoles(state, opponentOf(actor)).some((id) => effectiveValueV2(state, id, "level") <= 3 && /(?:^|,)AUTO(?:,|$)|^常驻/.test(state.cards[id]?.effectText ?? "")),
    targeting: (state, actor) => ({ choices: faceUpRoles(state, opponentOf(actor)).filter((id) => effectiveValueV2(state, id, "level") <= 3 && /(?:^|,)AUTO(?:,|$)|^常驻/.test(state.cards[id]?.effectText ?? "")), min: 1, max: 1, prompt: "选择敌方场上 1 张 Lv3 或以下、具有【常驻】效果的角色撤退" }),
    buildOperations: (_state, _actor, _source, selected) => [{ kind: "RETREAT", cardIds: [selected[0]] }],
  },
  mk44Attach("BP01-023", "mk44-melee-attach", "MK44·肉搏特化结附"),
  {
    cardNo: "BP01-026", effectId: "farewell-gift-surfer", label: "临别赠礼·盖放回底", trigger: "CARDS_RETREATED", sourceZones: ["retreat"], optional: true, ruleRefs: ["301.12", "301.23", "301.28", "301.32", "304.1"],
    contract: { cost: "none", target: "own-deck-top-and-self-in-retreat", duration: "instant" },
    eventFilter: (_state, _actor, source, context) => { const event = eventOf(context, "CARDS_RETREATED"); return event?.reason === "summon_payment" && event.cardIds.includes(source); },
    condition: (state, actor) => state.players[actor].deck.length > 0 && state.players[actor].baseCards.length + state.players[actor].baseCovered.length < 6,
    buildOperations: (state, actor, source) => [{ kind: "MOVE_TO_BASE", cardId: state.players[actor].deck[0], face: "down", sourceCardId: source }, { kind: "MOVE_TO_DECK_BOTTOM", cardId: source, requiresPreviousSuccess: true }],
  },
  {
    cardNo: "BP01-028", effectId: "behind-enemy-lines-infiltrate", label: "深入敌后·潜入基地", activation: "action", sourceZones: ["hand"], ruleRefs: ["301.12", "301.32", "304.2"],
    contract: { cost: "none", target: "self-to-opponent-base", duration: "instant" },
    canActivate: (state, actor) => state.players[opponentOf(actor)].baseCards.length > 0 && state.players[opponentOf(actor)].baseCards.length + state.players[opponentOf(actor)].baseCovered.length < 6,
    buildOperations: (_state, actor, source) => [{ kind: "MOVE_TO_BASE", cardId: source, face: "up", controller: opponentOf(actor), sourceCardId: source }],
  },
  {
    cardNo: "BP01-028", effectId: "behind-enemy-lines-retreat", label: "深入敌后·敌方指定撤退", trigger: "CHARACTER_PLACED", sourceZones: ["field", "base"], targetingActor: "opponent", ruleRefs: ["301.14", "301.32", "304.1"],
    contract: { cost: "none", duration: "instant" },
    eventFilter: (_state, actor, source, context) => { const event = eventOf(context, "CHARACTER_PLACED"); return event?.actor === actor && event.cardId === source; },
    condition: (state, actor) => state.players[actor].baseCards.some((id) => effectiveValueV2(state, id, "level") <= 3),
    targeting: (state, actor) => ({ choices: state.players[actor].baseCards.filter((id) => effectiveValueV2(state, id, "level") <= 3), min: 1, max: 1, prompt: "选择对方基地 1 张 Lv3 或以下角色撤退" }),
    buildOperations: (_state, _actor, _source, selected) => [{ kind: "RETREAT", cardIds: [selected[0]] }],
  },
  {
    cardNo: "BP01-030", effectId: "add-leverage-attach", label: "加杠杆·Lv1 红色结附", activation: "action", sourceZones: ["hand"], ruleRefs: ["301.25", "301.32", "304.2"],
    contract: { cost: "none", duration: "instant" },
    canActivate: (state, actor) => faceUpRoles(state, actor).some((id) => effectiveValueV2(state, id, "level") === 1 && state.cards[id]?.attribute === 1),
    targeting: (state, actor) => ({ choices: faceUpRoles(state, actor).filter((id) => effectiveValueV2(state, id, "level") === 1 && state.cards[id]?.attribute === 1), min: 1, max: 1, prompt: "选择我方场上 1 张 Lv1 红色角色作为宿主" }),
    buildOperations: (_state, _actor, source, selected) => [{ kind: "ATTACH", cardId: source, hostCardId: selected[0], sourceCardId: source }],
  },
];
