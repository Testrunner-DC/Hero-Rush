import type { EffectDefinitionV2 } from "../effects/registry";
import type { GameStateV2, PlayerIndex } from "../model";
import { discardTop, ifSuccessful, turnModifier } from "../effects/combinations";
import { hasEffectMoveTarget, movementOperation, movementTargeting } from "../effects/battleBaseTargets";
import { battleRoles, eventOf, faceUpRoles, opponentOf, useKey } from "../effects/selectors";
import { effectiveValueV2 } from "../effects/effectiveValues";

const called: EffectDefinitionV2["eventFilter"] = (_s, actor, source, ctx) => {
  const e = eventOf(ctx, "CHARACTER_SUMMONED");
  return e?.actor === actor && e.cardId === source;
};
const unused = (s: GameStateV2, source: string, effect: string) => !s.usage.effectUseKeysThisTurn.includes(useKey(source, effect));
const enemyCharacters = (s: GameStateV2, a: PlayerIndex) => faceUpRoles(s, opponentOf(a));
const modifier = (s: GameStateV2) => turnModifier("doomsday:" + s.effects.resolvedEffectIds.length, "delta");

const movement = movementTargeting();
const moveChoices = movement.targeting!;

export const doomsdayEffects: EffectDefinitionV2[] = [
  {
    cardNo: "BP02-006", effectId: "ability-drain", label: "能力汲取", sourceZones: ["field"],
    trigger: "CHARACTER_PLACED", usage: "turn_once", ruleRefs: ["301.38", "301.40", "304.1"],
    contract: { cost: "none", target: "entering-opponent", resolution: "debuff-then-buff", duration: "turn" },
    eventFilter: (_s, a, _id, ctx) => eventOf(ctx, "CHARACTER_PLACED")?.actor === opponentOf(a),
    condition: (s, a, id, ctx) => unused(s, id, "ability-drain") && enemyCharacters(s, a).includes(eventOf(ctx, "CHARACTER_PLACED")?.cardId ?? ""),
    buildOperations(s, _a, id, _ids, ctx) {
      const target = eventOf(ctx, "CHARACTER_PLACED")?.cardId;
      if (!target) return [];
      const change = modifier(s);
      return [{ kind: "MARK_EFFECT_USED", key: useKey(id, "ability-drain") },
        ...ifSuccessful(change(id, target, "power", -1000, "drain"), change(id, id, "power", 1000, "gain"))];
    },
  },
  {
    cardNo: "BP02-035", effectId: "grapple-arrow", label: "抓钩箭", sourceZones: ["field", "base"],
    activation: "response", usage: "turn_once", ruleRefs: ["301.15", "301.24", "301.38", "304.2"],
    contract: { cost: "discard-top-one", target: "ally-and-destination", resolution: "battle-base-move", duration: "instant" },
    canActivate: (s, _a, id) => unused(s, id, "grapple-arrow"),
    condition: (s, a) => s.players[a].deck.length > 0,
    ...movement,
    allowNoTargets: true,
    targeting(s, a, id) {
      if (hasEffectMoveTarget(s, a, id)) return moveChoices(s, a, id);
      return { choices: [], min: 0, max: 0, prompt: "舍弃我方卡组顶1张卡" };
    },
    buildOperations: (_s, a, id, ids) => ifSuccessful(
      { kind: "DISCARD_DECK_TOP", actor: a, count: 1, sourceCardId: id },
      { kind: "MARK_EFFECT_USED", key: useKey(id, "grapple-arrow") },
      ...(ids.length ? [movementOperation(ids)] : [])),
  },
  {
    cardNo: "BP02-038", effectId: "base-dismantlement", label: "拆除基地", sourceZones: ["retreat"],
    trigger: "CARDS_DISCARDED", optional: true, ruleRefs: ["301.15", "301.16", "301.29", "304.1"],
    contract: { cost: "none", target: "opponent-covered", resolution: "retreat-random-two", duration: "instant" },
    eventFilter: (_s, _a, id, ctx) => !!eventOf(ctx, "CARDS_DISCARDED")?.cardIds.includes(id),
    condition: (s, a) => s.players[opponentOf(a)].baseCovered.length > 0,
    buildOperations: (_s, a, id) => [{ kind: "RETREAT_RANDOM_BASE_COVERED", actor: opponentOf(a), count: 2, sourceCardId: id }],
  },
  {
    cardNo: "BP02-055", effectId: "sneak-card-steal", label: "妙手窃牌", sourceZones: ["field", "base"],
    trigger: "CHARACTER_SUMMONED", optional: true, eventFilter: called, ruleRefs: ["301.19", "304.1"],
    contract: { cost: "none", target: "orange-retreat-level-5-plus", resolution: "return-to-hand", duration: "instant" },
    targeting: (s, a) => ({ choices: s.players[a].retreat.filter(id => s.cards[id].attribute === 6 && effectiveValueV2(s, id, "level") >= 5),
      min: 1, max: 1, prompt: "选择我方撤退区1张Lv5或以上的橙色角色" }),
    buildOperations: (_s, _a, _id, ids) => [{ kind: "RETURN_TO_HAND", cardIds: [ids[0]] }],
  },
  {
    cardNo: "BP02-060", effectId: "sling-ring-escape", label: "悬戒脱身", sourceZones: ["retreat"],
    trigger: "CARDS_RETREATED", optional: true, ruleRefs: ["301.15", "301.38", "301.45", "304.1"],
    contract: { cost: "discard-top-one", target: "this-card", resolution: "return-to-deck-top", duration: "instant" },
    eventFilter: (_s, _a, id, ctx) => !!eventOf(ctx, "CARDS_RETREATED")?.fromFieldCardIds?.includes(id),
    condition: (s, a) => s.players[a].deck.length > 0,
    buildOperations: (_s, a, id) => ifSuccessful({ kind: "DISCARD_DECK_TOP", actor: a, count: 1, sourceCardId: id },
      { kind: "MOVE_TO_DECK_TOP", cardId: id, sourceCardId: id }),
  },
  {
    cardNo: "BP02-062", effectId: "through-the-storm", label: "穿越风暴", sourceZones: ["retreat"],
    trigger: "CARDS_RETREATED", additionalTriggers: ["CARDS_DISCARDED", "CARDS_DISCARDED_TO_LIMIT", "CARD_DETACHED"],
    ruleRefs: ["301.15", "301.16", "301.40", "304.1"],
    contract: { cost: "none", target: "one-enemy-on-field", resolution: "power-minus-1000", duration: "turn" },
    eventFilter: (_s, _a, id, { triggerEvent: e }) => e?.type === "CARD_DETACHED" ? e.destination === "retreat" && e.cardId === id
      : !!e && (e.type === "CARDS_RETREATED" || e.type === "CARDS_DISCARDED" || e.type === "CARDS_DISCARDED_TO_LIMIT") && e.cardIds.includes(id),
    targeting: (s, a) => ({ choices: enemyCharacters(s, a), min: 1, max: 1, prompt: "选择敌方场上1张角色战力-1000" }),
    buildOperations: (s, _a, id, ids) => [modifier(s)(id, ids[0], "power", -1000, "storm")],
  },
  discardTop("BP02-065", "barrier-annihilation", "屏障歼灭",
    (s, a) => battleRoles(s, opponentOf(a)).filter(id => effectiveValueV2(s, id, "level") <= 4 && effectiveValueV2(s, id, "range") === 0),
    "选择敌方战区1张Lv4或以下且R为0的角色", (_s, _a, id, target) => ({ kind: "RETREAT", cardIds: [target], sourceCardId: id }), "field"),
  {
    cardNo: "BP02-084", effectId: "tempest-unleashed", label: "风暴释放", sourceZones: ["field", "base"],
    trigger: "CHARACTER_SUMMONED", eventFilter: called, ruleRefs: ["301.19", "301.29", "301.38", "304.1"],
    contract: { cost: "none", target: "opponent-covered", resolution: "draw-then-retreat-random", duration: "instant" },
    buildOperations: (_s, a, id) => ifSuccessful({ kind: "DRAW", actor: a, count: 1, sourceCardId: id },
      { kind: "RETREAT_RANDOM_BASE_COVERED", actor: opponentOf(a), count: 1, sourceCardId: id }),
  },
];
