import {
  canMoveByEffect,
  battleRoles,
  eventOf,
  faceUpRoles,
  fieldChoices as boardPlacementChoices,
  openFieldZones,
  opponentOf,
  parseFieldZone as parseZone,
  useKey,
  zoneChoice,
} from "../../effects/selectors";
import { drawThenDiscard, pairedTargets } from "../../effects/combinations";
import type { GameStateV2, PlayerIndex } from "../../model";
import { battleControllerV2, cardControllerV2 } from "../../control";
import { effectiveValueV2 } from "../../effects/effectiveValues";
import { type EffectDefinitionV2 } from "../../effects/registry";

import { boardPlacementOperation, modifier, summonedSelf, revealThenKeepOne, mk44Attach } from "./mechanisms";

function detachableArmors(state: GameStateV2, actor: PlayerIndex) {
  return Object.values(state.attachments).flat().filter(id => cardControllerV2(state, id) === actor
    && canMoveByEffect(state, id) && state.cards[id]?.name.includes("反浩克装甲"));
}

export const yellowEffects: EffectDefinitionV2[] = [
  {
    cardNo: "BP01-032", effectId: "multiple-strikes-panther", label: "多重打击·相杀降临", trigger: "CHARACTER_BATTLE_RESOLVED", sourceZones: ["hand"], optional: true, ruleRefs: ["301.12", "301.20", "301.32", "301.41", "304.1", "305.6"],
    contract: { cost: "none", duration: "turn" },
    eventFilter: (state, actor, _source, context) => { const event = eventOf(context, "CHARACTER_BATTLE_RESOLVED"); return Boolean(event?.tied && [event.attackerId, event.targetId].some((id) => battleControllerV2(state, event, id) === actor && state.cards[id]?.attribute === 2)); },
    condition: (state, actor) => openFieldZones(state, actor).length > 0 && battleRoles(state, opponentOf(actor)).length > 0,
    targeting: (state, actor) => ({ choices: [...openFieldZones(state, actor).map(zoneChoice), ...battleRoles(state, opponentOf(actor))], min: 2, max: 2, prompt: "选择黑豹放置战区，并选择敌方战区 1 张角色本回合战力 -1000", choiceKind: "mixed" as const }),
    validateTargets: (state, actor, _source, selected) => selected.filter((id) => id.startsWith("zone:") && openFieldZones(state, actor).includes(parseZone(id))).length === 1 && selected.filter((id) => battleRoles(state, opponentOf(actor)).includes(id)).length === 1 ? null : "必须选择 1 个空战区和 1 张敌方战区角色",
    buildOperations: (state, actor, source, selected) => { const zone = parseZone(selected.find((id) => id.startsWith("zone:"))!); const target = selected.find((id) => battleRoles(state, opponentOf(actor)).includes(id))!; return [{ kind: "PLACE_FIELD", cardId: source, destination: zone, sourceCardId: source }, { ...modifier(source, target, "power", -1000, "multiple-strikes"), requiresPreviousSuccess: true }]; },
  },
  {
    cardNo: "BP01-033", effectId: "covering-fire-war-machine", label: "援护射击·后卫支援", trigger: "ATTACK_DECLARED", sourceZones: ["field"], ruleRefs: ["301.32", "301.41", "304.1"],
    contract: { cost: "none", duration: "turn" },
    eventFilter: (state, actor, source, context) => { const event = eventOf(context, "ATTACK_DECLARED"); return Boolean(state.players[actor].field.rear.includes(source) && event?.actor === actor && state.cards[event.attackerId]?.features.some((feature) => feature.includes("复仇者联盟"))); },
    condition: (state, actor) => battleRoles(state, opponentOf(actor)).length > 0,
    targeting: (state, actor) => ({ choices: battleRoles(state, opponentOf(actor)), min: 1, max: 1, prompt: "选择敌方战区 1 张角色本回合战力 -500" }),
    buildOperations: (_state, _actor, source, selected) => [modifier(source, selected[0], "power", -500, "covering-fire")],
  },
  ...revealThenKeepOne("BP01-034", "wisdom-curse-reveal", "wisdom-curse-select", "智慧诅咒", "机械"),
  mk44Attach("BP01-035", "mk44-tactical-attach", "MK44·战术特化结附"),
  {
    cardNo: "BP01-035", effectId: "mk44-tactical-move", label: "MK44·宿主战区移动", trigger: "CARD_ATTACHED", sourceZones: ["attachment"], optional: true, ruleRefs: ["301.23", "301.25", "301.32", "304.1"],
    contract: { cost: "none", duration: "instant" },
    eventFilter: (state, _actor, source, context) => { const event = eventOf(context, "CARD_ATTACHED"); return Boolean(event?.cardId === source && battleRoles(state, cardControllerV2(state, event.hostCardId) ?? 0).includes(event.hostCardId)); },
    condition: (state, _actor, source) => { const host = Object.entries(state.attachments).find(([, ids]) => ids.includes(source))?.[0]; const controller = host ? cardControllerV2(state, host) : null; return !!host && canMoveByEffect(state, host) && controller !== null && openFieldZones(state, controller).length > 0; },
    targeting: (state, _actor, source) => { const host = Object.entries(state.attachments).find(([, ids]) => ids.includes(source))![0]; const controller = cardControllerV2(state, host)!; return { choices: openFieldZones(state, controller).map(zoneChoice), min: 1, max: 1, prompt: "选择宿主移动到的空战区", choiceKind: "field_location" as const }; },
    buildOperations: (state, _actor, source, selected) => [{ kind: "MOVE_FIELD", cardId: Object.entries(state.attachments).find(([, ids]) => ids.includes(source))![0], destination: parseZone(selected[0]) }],
  },
  {
    cardNo: "BP01-037", effectId: "kin-summon-ultron", label: "眷族号召·奥创回场", trigger: "CHARACTER_SUMMONED", sourceZones: ["field", "base"], optional: true, ruleRefs: ["301.12", "301.32", "304.1"],
    contract: { cost: "none", duration: "instant" },
    eventFilter: summonedSelf,
    condition: (state, actor) => boardPlacementChoices(state, actor).length > 0 && state.players[actor].retreat.some((id) => effectiveValueV2(state, id, "level") <= 2 && state.cards[id]?.name.includes("奥创")),
    targeting: (state, actor) => ({ choices: [...state.players[actor].retreat.filter((id) => effectiveValueV2(state, id, "level") <= 2 && state.cards[id]?.name.includes("奥创")), ...boardPlacementChoices(state, actor)], min: 2, max: 2, prompt: "选择撤退区 1 张 Lv2 或以下【奥创】，再选择放置进战区或基地", choiceKind: "mixed" as const }),
    validateTargets: (state, actor, _source, selected) => selected.filter((id) => state.players[actor].retreat.includes(id) && effectiveValueV2(state, id, "level") <= 2 && state.cards[id]?.name.includes("奥创")).length === 1 && selected.filter((id) => boardPlacementChoices(state, actor).includes(id)).length === 1 ? null : "必须选择合法奥创和可用场上位置各 1",
    buildOperations: (state, actor, source, selected) => [boardPlacementOperation(selected.find((id) => state.players[actor].retreat.includes(id))!, source, selected.find((id) => id.startsWith("zone:"))!)],
  },
  {
    cardNo: "BP01-038", effectId: "wasp-circuit-swap", label: "蜂回路转·先锋替换", trigger: "TURN_STARTED", sourceZones: ["field"], optional: true, ruleRefs: ["301.23", "301.32", "301.41", "304.1"],
    contract: { cost: "none", duration: "turn" },
    eventFilter: (_state, actor, _source, context) => eventOf(context, "TURN_STARTED")?.actor === opponentOf(actor),
    condition: (state, actor, source) => { const vanguard = state.players[actor].field.vanguard[0]; return Boolean(vanguard && vanguard !== source && canMoveByEffect(state, source, vanguard) && state.cards[vanguard]?.attribute === 2 && !state.cards[vanguard]?.name.includes("黄蜂女")); },
    targeting: (state, actor) => ({ choices: [state.players[actor].field.vanguard[0]], min: 1, max: 1, prompt: "选择先锋区黄色非黄蜂女角色，与此卡互相替换" }),
    buildOperations: (_state, _actor, source, selected) => [{ kind: "SWAP_POSITIONS", cardIds: [source, selected[0]], sourceCardId: source }, { ...modifier(source, source, "power", 2500, "wasp-circuit"), requiresPreviousSuccess: true }],
  },
  {
    cardNo: "BP01-039", effectId: "conductive-surge-thor", label: "导电窜流·三黄降临", activation: "action", sourceZones: ["hand"], ruleRefs: ["301.12", "301.32", "304.2"],
    contract: { cost: "none", duration: "instant" },
    canActivate: (state, actor) => battleRoles(state, actor).filter((id) => state.cards[id]?.attribute === 2).length === 3 && openFieldZones(state, actor).length > 0,
    targeting: (state, actor) => ({ choices: openFieldZones(state, actor).map(zoneChoice), min: 1, max: 1, prompt: "选择雷神放置的空战区", choiceKind: "field_location" as const }),
    buildOperations: (_state, _actor, source, selected) => [{ kind: "PLACE_FIELD", cardId: source, destination: parseZone(selected[0]), sourceCardId: source }],
  },
  {
    cardNo: "BP01-040", effectId: "death-rebirth-ultron", label: "死与新生·机械献祭", activation: "action", sourceZones: ["hand"], ruleRefs: ["301.12", "301.15", "301.32", "304.2"],
    contract: { cost: "resolution-first:banish-three-different-named-machines-from-own-retreat", duration: "instant" },
    destinationHint: "distinct-names-zone",
    canActivate: (state, actor) => new Set(state.players[actor].retreat.filter((id) => state.cards[id]?.features.some((feature) => feature.includes("机械"))).map((id) => state.cards[id]?.name)).size >= 3 && boardPlacementChoices(state, actor).length > 0,
    targeting: (state, actor) => ({ choices: [...state.players[actor].retreat.filter((id) => state.cards[id]?.features.some((feature) => feature.includes("机械"))), ...boardPlacementChoices(state, actor)], min: 4, max: 4, prompt: "选择 3 张不同名【机械】角色裁剪，再选择此卡放置进战区或基地", choiceKind: "mixed" as const }),
    validateTargets: (state, actor, _source, selected) => { const costs = selected.filter((id) => state.players[actor].retreat.includes(id) && state.cards[id]?.features.some((feature) => feature.includes("机械"))); const zones = selected.filter((id) => boardPlacementChoices(state, actor).includes(id)); return costs.length === 3 && new Set(costs.map((id) => state.cards[id]?.name)).size === 3 && zones.length === 1 ? null : "必须选择 3 张不同名机械和 1 个可用场上位置"; },
    buildOperations: (state, actor, source, selected) => [{ kind: "BANISH", cardIds: selected.filter((id) => state.players[actor].retreat.includes(id)), sourceCardId: source }, { ...boardPlacementOperation(source, source, selected.find((id) => id.startsWith("zone:"))!), requiresPreviousSuccess: true }],
  },
  ...drawThenDiscard({
    cardNo: "BP01-041", sourceZones: ["field"], match: "source-and-actor",
    draw: {
      effectId: "shadow-dance-draw", label: "影舞·破绽抽牌", trigger: "BREACH_HIT", ruleRefs: ["301.12", "301.32", "304.1"],
      eventFilter: (_state, actor, source, context) => {
        const event = eventOf(context, "BREACH_HIT");
        return event?.attacker === actor && event.attackerCardId === source;
      },
    },
    discard: { effectId: "shadow-dance-discard", label: "影舞·抽后舍弃", ruleRefs: ["301.13", "301.32", "304.1"] },
    prompt: "选择抽牌后的 1 张手牌舍弃",
  }),
  {
    cardNo: "BP01-042", effectId: "family-oath-widow", label: "家族誓盟·黄色回场", trigger: "CHARACTER_SUMMONED", sourceZones: ["field", "base"], ruleRefs: ["301.12", "301.32", "304.1"],
    contract: { cost: "none", duration: "instant" },
    eventFilter: summonedSelf,
    ...pairedTargets((state, actor) => [
      state.players[actor].retreat.filter(id => state.cards[id]?.attribute === 2 && effectiveValueV2(state, id, "level") <= 2),
      openFieldZones(state, actor).map(zoneChoice),
    ], "选择撤退区 1 张 Lv2 或以下黄色角色及其放置战区",
    (_state, _actor, source, card, zone) => [boardPlacementOperation(card, source, zone)]),
  },
  {
    cardNo: "BP01-043", effectId: "unload-rearm-vision", label: "卸载重装·撤退抽牌", trigger: "CHARACTER_SUMMONED", sourceZones: ["field", "base"], ruleRefs: ["301.12", "301.14", "301.32", "304.1"],
    contract: { cost: "resolution-first:retreat-one-own-ultron", duration: "instant" },
    eventFilter: summonedSelf,
    condition: (state, actor) => faceUpRoles(state, actor).some((id) => state.cards[id]?.name.includes("奥创")) && state.players[actor].deck.length > 0,
    targeting: (state, actor) => ({ choices: faceUpRoles(state, actor).filter((id) => state.cards[id]?.name.includes("奥创")), min: 1, max: 1, prompt: "选择我方场上 1 张【奥创】角色撤退；如此做后抽 1 张" }),
    buildOperations: (_state, actor, source, selected) => [{ kind: "RETREAT", cardIds: [selected[0]], sourceCardId: source }, { kind: "DRAW", actor, count: 1, sourceCardId: source, requiresPreviousSuccess: true }],
  },
  {
    cardNo: "BP01-043", effectId: "unload-rearm-place", follows: "unload-rearm-vision", label: "卸载重装·机械入场", trigger: "TURN_CARDS_DRAWN", sourceZones: ["field", "base"], optional: true, ruleRefs: ["301.12", "301.32", "304.1"],
    contract: { cost: "none", duration: "instant" },
    eventFilter: (_state, actor, source, context) => { const event = eventOf(context, "TURN_CARDS_DRAWN"); return event?.actor === actor && event.count === 1 && event.sourceCardId === source; }, condition: (state, actor) => boardPlacementChoices(state, actor).length > 0 && state.players[actor].hand.some((id) => effectiveValueV2(state, id, "level") <= 3 && state.cards[id]?.features.some((feature) => feature.includes("机械"))),
    targeting: (state, actor) => ({ choices: [...state.players[actor].hand.filter((id) => effectiveValueV2(state, id, "level") <= 3 && state.cards[id]?.features.some((feature) => feature.includes("机械"))), ...boardPlacementChoices(state, actor)], min: 2, max: 2, prompt: "选择手牌 1 张 Lv3 或以下机械，再选择放置进战区或基地", choiceKind: "mixed" as const }),
    validateTargets: (state, actor, _source, selected) => selected.filter((id) => state.players[actor].hand.includes(id) && effectiveValueV2(state, id, "level") <= 3 && state.cards[id]?.features.some((feature) => feature.includes("机械"))).length === 1 && selected.filter((id) => boardPlacementChoices(state, actor).includes(id)).length === 1 ? null : "必须选择合法机械和可用场上位置各 1",
    buildOperations: (state, actor, source, selected) => [boardPlacementOperation(selected.find((id) => state.players[actor].hand.includes(id))!, source, selected.find((id) => id.startsWith("zone:"))!)],
  },
  {
    cardNo: "BP01-044", effectId: "leave-cover-retreat", label: "脱离掩护·自撤退", trigger: "CHARACTER_PLACED", sourceZones: ["field", "base"], optional: true, ruleRefs: ["301.14", "301.32", "304.1"],
    contract: { cost: "resolution-first:retreat-self", target: "self", duration: "instant" },
    eventFilter: (state, actor, source, context) => { const event = eventOf(context, "CHARACTER_PLACED"); return Boolean(state.activePlayer === actor && event?.actor === opponentOf(actor) && event.cardId !== source); }, buildOperations: (_state, _actor, source) => [{ kind: "RETREAT", cardIds: [source], sourceCardId: source }],
  },
  {
    cardNo: "BP01-044", effectId: "leave-cover-swap", follows: "leave-cover-retreat", label: "脱离掩护·钢铁侠替换", trigger: "CARDS_RETREATED", sourceZones: ["retreat"], optional: true, ruleRefs: ["301.23", "301.32", "304.1"],
    contract: { cost: "none", duration: "instant" },
    eventFilter: (_state, _actor, source, context) => { const event = eventOf(context, "CARDS_RETREATED"); return event?.reason === "effect" && event.sourceCardId === source && event.cardIds.includes(source); },
    ...pairedTargets((state, actor) => [
      state.players[actor].hand.filter(id => state.cards[id]?.name.includes("钢铁侠") && effectiveValueV2(state, id, "level") <= 4),
      state.players[actor].field.vanguard.filter(id => canMoveByEffect(state, id)),
    ], "选择手牌 Lv4 或以下【钢铁侠】和我方先锋角色互相替换",
    (_state, _actor, source, card, front) => [{ kind: "SWAP_POSITIONS", cardIds: [card, front], sourceCardId: source }]),
  },
  {
    cardNo: "BP01-045", effectId: "mind-projection-vision", label: "心灵投影·增幅传导", trigger: "CARD_VALUE_CHANGED", sourceZones: ["field"], usage: "turn_once", ruleRefs: ["301.32", "301.41", "304.1"],
    contract: { cost: "none", duration: "turn" },
    eventFilter: (_state, _actor, source, context) => { const event = eventOf(context, "CARD_VALUE_CHANGED"); return event?.targetCardId === source && event.valueType === "power" && event.delta > 0; }, condition: (state, actor, source) => !state.usage.effectUseKeysThisTurn.includes(useKey(source, "mind-projection-vision")) && battleRoles(state, actor).some((id) => id !== source && state.cards[id]?.features.some((feature) => feature.includes("机械"))),
    targeting: (state, actor, source) => ({ choices: battleRoles(state, actor).filter((id) => id !== source && state.cards[id]?.features.some((feature) => feature.includes("机械"))), min: 1, max: 1, prompt: "选择我方战区另一张机械角色，获得与本次增加相同的战力" }),
    buildOperations: (_state, _actor, source, selected, context) => [modifier(source, selected[0], "power", eventOf(context, "CARD_VALUE_CHANGED")!.delta, "mind-projection"), { kind: "MARK_EFFECT_USED", key: useKey(source, "mind-projection-vision"), requiresPreviousSuccess: true }],
  },
  {
    cardNo: "BP01-047", effectId: "central-control-hulkbuster", label: "中控系统·装甲解除", activation: "response", usage: "turn_once", sourceZones: ["field", "base"], ruleRefs: ["301.23", "301.25", "301.32", "301.41", "304.2"],
    contract: { cost: "none", duration: "turn" },
    canActivate: (state, actor, source) => !state.usage.effectUseKeysThisTurn.includes(useKey(source, "central-control-hulkbuster")) && openFieldZones(state, actor).length > 0 && detachableArmors(state, actor).length > 0,
    targeting: (state, actor) => ({ choices: [...detachableArmors(state, actor), ...openFieldZones(state, actor).map(zoneChoice)], min: 2, max: 2, prompt: "选择我方 1 张【反浩克装甲】结附卡及其解除到的空战区", choiceKind: "mixed" as const }),
    validateTargets: (state, actor, _source, selected) => selected.filter((id) => detachableArmors(state, actor).includes(id)).length === 1 && selected.filter((id) => id.startsWith("zone:") && openFieldZones(state, actor).includes(parseZone(id))).length === 1 ? null : "必须选择合法反浩克装甲和空战区各 1",
    buildOperations: (state, actor, source, selected) => { const armor = selected.find((id) => Object.values(state.attachments).flat().includes(id) && cardControllerV2(state, id) === actor)!; return [{ kind: "DETACH", cardId: armor, destination: parseZone(selected.find((id) => id.startsWith("zone:"))!) }, { ...modifier(source, armor, "power", 1000, "central-control"), requiresPreviousSuccess: true }, { kind: "MARK_EFFECT_USED", key: useKey(source, "central-control-hulkbuster"), requiresPreviousSuccess: true }]; },
  },
  {
    cardNo: "BP01-048", effectId: "agent-foresight-reveal", label: "特工预感·查看卡组顶", activation: "action", usage: "turn_once", sourceZones: ["field"], ruleRefs: ["301.13", "301.32", "301.41", "304.2"],
    contract: { cost: "none", target: "own-deck-top-up-to-three", duration: "instant" },
    canActivate: (state, actor, source) => !state.usage.effectUseKeysThisTurn.includes(useKey(source, "agent-foresight-reveal")) && state.players[actor].deck.length > 0,
    buildOperations: (state, actor, source) => [{ kind: "REVEAL", cardIds: state.players[actor].deck.slice(0, 3), sourceCardId: source }, { kind: "MARK_EFFECT_USED", key: useKey(source, "agent-foresight-reveal"), requiresPreviousSuccess: true }],
  },
  {
    cardNo: "BP01-048", effectId: "agent-foresight-reorder", follows: "agent-foresight-reveal", label: "特工预感·顶底排序", trigger: "CARDS_REVEALED", sourceZones: ["field"], ruleRefs: ["301.13", "301.32", "304.1"],
    contract: { cost: "none", duration: "instant" },
    eventFilter: (_state, _actor, source, context) => eventOf(context, "CARDS_REVEALED")?.sourceCardId === source,
    targeting: (_state, _actor, _source, context) => { const shown = eventOf(context, "CARDS_REVEALED")!.cards.map((item) => item.instanceId); return { choices: [...shown, ...Array.from({ length: shown.length + 1 }, (_, count) => `split:${count}`)], min: shown.length + 1, max: shown.length + 1, prompt: "调整展示卡顺序，并选择其中多少张放回卡组顶；其余按所定顺序放回卡组底", choiceKind: "deck_reorder" as const }; },
    validateTargets: (_state, _actor, _source, selected, context) => { const shown = eventOf(context, "CARDS_REVEALED")!.cards.map((item) => item.instanceId); const ordered = selected.filter((id) => shown.includes(id)); const split = selected.filter((id) => /^split:\d+$/.test(id)); return ordered.length === shown.length && shown.every((id) => ordered.includes(id)) && split.length === 1 && Number(split[0].slice(6)) <= shown.length ? null : "必须完整排列展示卡并选择合法顶底分界"; },
    buildOperations: (_state, actor, source, selected, context) => { const shown = eventOf(context, "CARDS_REVEALED")!.cards.map((item) => item.instanceId); const ordered = selected.filter((id) => shown.includes(id)); const split = Number(selected.find((id) => /^split:\d+$/.test(id))!.slice(6)); return [{ kind: "REORDER_DECK_CARDS", actor, inspectedCardIds: shown, topCardIds: ordered.slice(0, split), bottomCardIds: ordered.slice(split), sourceCardId: source }]; },
  },
  {
    cardNo: "BP01-050", effectId: "superconductive-shock", label: "超导感电·禁止移动", trigger: "CHARACTER_SUMMONED", sourceZones: ["field", "base"], ruleRefs: ["301.12", "301.23", "301.32", "304.1"],
    contract: { cost: "none", duration: "turn" },
    eventFilter: summonedSelf,
    condition: (state, actor) => faceUpRoles(state, opponentOf(actor)).length > 0,
    targeting: (state, actor) => ({ choices: faceUpRoles(state, opponentOf(actor)), min: 1, max: 1, prompt: "选择敌方场上 1 张角色，本回合不能战基移动" }),
    buildOperations: (_state, _actor, source, selected) => [{ kind: "FORBID_MOVE", cardId: selected[0], sourceCardId: source }],
  },
  {
    cardNo: "BP01-051", effectId: "support-strike-widow", label: "援助打击·黄色增幅", trigger: "CARDS_RETREATED", sourceZones: ["retreat"], ruleRefs: ["301.14", "301.32", "301.41", "304.1"],
    contract: { cost: "none", duration: "turn" },
    eventFilter: (_state, _actor, source, context) => { const event = eventOf(context, "CARDS_RETREATED"); return event?.reason === "summon_payment" && event.cardIds.includes(source); },
    condition: (state, actor) => faceUpRoles(state, actor).some((id) => state.cards[id]?.attribute === 2),
    targeting: (state, actor) => ({ choices: faceUpRoles(state, actor).filter((id) => state.cards[id]?.attribute === 2), min: 1, max: 1, prompt: "选择我方场上 1 张黄色角色，本回合战力 +2000" }),
    buildOperations: (_state, _actor, source, selected) => [modifier(source, selected[0], "power", 2000, "support-strike")],
  },
  {
    cardNo: "BP01-052", effectId: "tracker-hulkbuster", label: "追迹者·装甲追加入场", trigger: "CHARACTER_PLACED", sourceZones: ["hand"], optional: true, ruleRefs: ["301.12", "301.32", "304.1"],
    contract: { cost: "none", duration: "instant" },
    eventFilter: (state, actor, _source, context) => { const event = eventOf(context, "CHARACTER_PLACED"); return Boolean(event?.actor === actor && effectiveValueV2(state, event.cardId, "level") >= 4 && state.cards[event.cardId]?.features.some((feature) => feature.includes("机械"))); },
    condition: (state, actor) => !faceUpRoles(state, actor).some((id) => state.cards[id]?.name.includes("反浩克装甲")) && boardPlacementChoices(state, actor).length > 0,
    targeting: (state, actor) => ({ choices: boardPlacementChoices(state, actor), min: 1, max: 1, prompt: "选择反浩克装甲放置进战区或基地", choiceKind: "field_location" as const }),
    buildOperations: (_state, _actor, source, selected) => [boardPlacementOperation(source, source, selected[0])],
  },
  {
    cardNo: "BP01-053", effectId: "underdog-hulkbuster", label: "下克上·高阶目标增幅", trigger: "ATTACK_DECLARED", sourceZones: ["field"], ruleRefs: ["301.32", "301.41", "304.1"],
    contract: { cost: "none", target: "self", duration: "turn" },
    eventFilter: (state, actor, source, context) => { const event = eventOf(context, "ATTACK_DECLARED"); return Boolean(event?.actor === actor && event.attackerId === source && event.target.kind === "character" && effectiveValueV2(state, event.target.cardId, "level") >= 4); },
    buildOperations: (_state, _actor, source) => [modifier(source, source, "power", 1500, "underdog-hulkbuster")],
  },
  {
    cardNo: "BP01-054", effectId: "kin-remodel-ultron", label: "眷族重塑·机械换奥创", trigger: "CHARACTER_SUMMONED", sourceZones: ["field", "base"], optional: true, ruleRefs: ["301.12", "301.13", "301.32", "304.1"],
    contract: { cost: "resolution-first:discard-one-machine-from-hand", duration: "instant" },
    eventFilter: summonedSelf,
    condition: (state, actor) => state.players[actor].hand.some((id) => state.cards[id]?.features.some((feature) => feature.includes("机械"))) && state.players[actor].retreat.some((id) => effectiveValueV2(state, id, "level") >= 4 && state.cards[id]?.name.includes("奥创")),
    targeting: (state, actor) => ({ choices: [...state.players[actor].hand.filter((id) => state.cards[id]?.features.some((feature) => feature.includes("机械"))), ...state.players[actor].retreat.filter((id) => effectiveValueV2(state, id, "level") >= 4 && state.cards[id]?.name.includes("奥创"))], min: 2, max: 2, prompt: "选择 1 张机械手牌舍弃，并选择撤退区 1 张 Lv4 或以上奥创移回手牌", choiceKind: "mixed" as const }),
    validateTargets: (state, actor, _source, selected) => selected.filter((id) => state.players[actor].hand.includes(id) && state.cards[id]?.features.some((feature) => feature.includes("机械"))).length === 1 && selected.filter((id) => state.players[actor].retreat.includes(id) && effectiveValueV2(state, id, "level") >= 4 && state.cards[id]?.name.includes("奥创")).length === 1 ? null : "必须选择合法机械手牌与高阶奥创各 1",
    buildOperations: (state, actor, _source, selected) => [{ kind: "DISCARD", cardIds: [selected.find((id) => state.players[actor].hand.includes(id))!] }, { kind: "MOVE_TO_HAND", cardIds: [selected.find((id) => state.players[actor].retreat.includes(id))!], requiresPreviousSuccess: true }],
  },
  {
    cardNo: "BP01-057", effectId: "remnant-assembly-vision", label: "残械组装·机械入基地", trigger: "CHARACTER_SUMMONED", sourceZones: ["field", "base"], ruleRefs: ["301.12", "301.32", "304.1"],
    contract: { cost: "none", duration: "instant" },
    eventFilter: summonedSelf,
    condition: (state, actor) => state.players[actor].baseCards.length + state.players[actor].baseCovered.length < 6 && state.players[actor].retreat.some((id) => effectiveValueV2(state, id, "level") === 1 && state.cards[id]?.features.some((feature) => feature.includes("机械"))),
    targeting: (state, actor) => ({ choices: state.players[actor].retreat.filter((id) => effectiveValueV2(state, id, "level") === 1 && state.cards[id]?.features.some((feature) => feature.includes("机械"))), min: 1, max: 1, prompt: "选择撤退区 1 张 Lv1 机械角色放置进我方基地" }),
    buildOperations: (_state, _actor, source, selected) => [{ kind: "MOVE_TO_BASE", cardId: selected[0], face: "up", sourceCardId: source }],
  },
  {
    cardNo: "BP01-059", effectId: "hunting-instinct-panther", label: "狩猎本能·获得强袭", trigger: "CHARACTER_SUMMONED", sourceZones: ["field", "base"], ruleRefs: ["301.12", "301.32", "304.1", "305.4"],
    contract: { cost: "none", target: "self", duration: "turn" },
    eventFilter: summonedSelf,
    buildOperations: (_state, _actor, source) => [{ kind: "GRANT_KEYWORD", grant: { id: `bp01:${source}:hunting-instinct`, sourceCardId: source, targetCardId: source, keyword: "assault", duration: "turn" } }],
  },
  {
    cardNo: "BP01-060", effectId: "anti-tank-war-machine", label: "反坦克·先锋压制", trigger: "CHARACTER_SUMMONED", sourceZones: ["field", "base"], ruleRefs: ["301.12", "301.32", "301.41", "304.1"],
    contract: { cost: "none", target: "opponent-vanguard", duration: "turn" },
    eventFilter: summonedSelf,
    condition: (state, actor) => Boolean(state.players[opponentOf(actor)].field.vanguard[0]),
    buildOperations: (state, actor, source) => [modifier(source, state.players[opponentOf(actor)].field.vanguard[0], "power", -1000, "anti-tank")],
  },
];
