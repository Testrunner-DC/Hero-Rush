import type { EffectDefinitionV2 } from "../../effects/registry";
import { coverableDeckCount, coverDeckTop, ifSuccessful } from "../../effects/combinations";
import { costAndTarget, one } from "../../effects/conditionalTargets";
import { battleRoles, eventOf, hasFeature } from "../../effects/selectors";
import { effectiveValueV2 as value } from "../../effects/effectiveValues";
import { conflictsWithUniqueV2 } from "../../effects/keywords";
import { delta, enemyBattle, field, mark, ready } from "./shared";

const moved: EffectDefinitionV2["eventFilter"] = (_s, a, id, c) => {
  const e = eventOf(c, "BATTLE_BASE_MOVED");
  return e?.actor === a && e.cardId === id;
};
const attacks: EffectDefinitionV2["eventFilter"] = (_s, _a, id, c) => eventOf(c, "ATTACK_DECLARED")?.attackerId === id;

export const bp02Responses: EffectDefinitionV2[] = [
  {
    cardNo: "BP02-028", effectId: "quantum-shield", label: "量子护盾", sourceZones: field,
    trigger: "BATTLE_BASE_MOVED", eventFilter: moved, usage: "turn_once", referenceOnly: true, ruleRefs: ["301.24", "301.40", "304.1"],
    contract: { cost: "none", target: "one-own-void-lv1", resolution: "gain-referenced-power", duration: "turn" },
    condition: (s, _a, id) => ready(s, id, "quantum-shield"),
    targeting: (s, a) => one(s.players[a].void.filter(card => value(s, card, "level") === 1), "选择我方虚空区1张Lv1角色参照战力"),
    buildOperations: (s, _a, id, ids) => [mark(id, "quantum-shield"), delta(s)(id, id, "power", value(s, ids[0], "power"), "shield")],
  },
  {
    cardNo: "BP02-033", effectId: "end-of-time", label: "时间尽头", sourceZones: ["field"],
    activation: "action", usage: "turn_once", ruleRefs: ["301.17", "301.38", "304.2"],
    contract: { cost: "void-to-deck-bottom", target: "enemy-battle-lv3-or-less", resolution: "prune-enemy", duration: "instant" },
    canActivate: (s, _a, id) => ready(s, id, "end-of-time"),
    ...costAndTarget((s, a) => s.players[a].void, (s, a) => enemyBattle(s, a).filter(card => value(s, card, "level") <= 3),
      "选择我方虚空区1张角色移回卡组底", "选择我方虚空区1张角色和敌方战区1张Lv3或以下角色",
      (_s, _a, id, cost, target) => ifSuccessful({ kind: "MOVE_TO_DECK_BOTTOM", cardId: cost }, mark(id, "end-of-time"),
        ...(target ? [{ kind: "BANISH" as const, sourceCardId: id, cardIds: [target] }] : []))),
  },
  {
    cardNo: "BP02-033", effectId: "end-of-time-return", label: "时间尽头·回手", sourceZones: ["field"],
    trigger: "END_TRIGGERS_PROCESSED", ruleRefs: ["304.1"],
    contract: { cost: "none", target: "this-card", resolution: "return-to-hand", duration: "instant" },
    buildOperations: (_s, _a, id) => [{ kind: "RETURN_TO_HAND", cardIds: [id] }],
  },
  {
    cardNo: "BP02-039", effectId: "base-evacuation", label: "基地撤离", sourceZones: field,
    trigger: "BATTLE_BASE_MOVED", eventFilter: moved, usage: "turn_once", optional: true, ruleRefs: ["301.15", "301.24", "301.38", "304.1"],
    contract: { cost: "discard-one", target: "one-own-hand", resolution: "discard-then-select-human", duration: "instant" },
    condition: (s, _a, id) => ready(s, id, "base-evacuation"),
    targeting: (s, a) => one(s.players[a].hand, "舍弃1张手牌"),
    buildOperations: (_s, _a, id, ids) => ifSuccessful({ kind: "DISCARD", cardIds: [ids[0]], sourceCardId: id }, mark(id, "base-evacuation")),
  },
  {
    cardNo: "BP02-039", effectId: "base-evacuation-return", label: "基地撤离·回手", sourceZones: field,
    trigger: "CARDS_DISCARDED", continuation: true, ruleRefs: ["301.38", "304.1"],
    contract: { cost: "none", target: "own-human-retreat-lv3-or-less", resolution: "return-to-hand", duration: "instant" },
    eventFilter: (_s, _a, id, c) => eventOf(c, "CARDS_DISCARDED")?.sourceCardId === id,
    targeting: (s, a) => one(s.players[a].retreat.filter(card => value(s, card, "level") <= 3 && hasFeature(s, card, "人类")),
      "选择撤退区1张Lv3或以下的人类角色"),
    buildOperations: (_s, _a, _id, ids) => [{ kind: "RETURN_TO_HAND", cardIds: [ids[0]] }],
  },
  {
    cardNo: "BP02-066", effectId: "sleight-of-hand", label: "巧手戏法", sourceZones: field,
    activation: "action", usage: "turn_once", ruleRefs: ["301.2", "301.13", "301.38", "304.2"],
    contract: { cost: "cover-deck-top-two", target: "this-card", resolution: "return-if-both-covered", duration: "instant" },
    canActivate: (s, _a, id) => ready(s, id, "sleight-of-hand"),
    condition: (s, a) => coverableDeckCount(s, a) > 0,
    buildOperations(s, a, id) {
      const covers = coverDeckTop(s, a, 2, { sourceCardId: id });
      if (!covers.length) return [];
      return ifSuccessful(covers[0], mark(id, "sleight-of-hand"),
        ...(covers.length === 2 ? [covers[1], { kind: "RETURN_TO_HAND" as const, cardIds: [id] }] : []));
    },
  },
  {
    cardNo: "BP02-068", effectId: "combat-mimicry", label: "战斗模仿", sourceZones: ["field"],
    trigger: "ATTACK_DECLARED", eventFilter: attacks, optional: true, ruleRefs: ["301.15", "301.38", "301.40", "304.1"],
    contract: { cost: "discard-lv3-or-less", target: "one-own-hand", resolution: "gain-discarded-power", duration: "turn" },
    targeting: (s, a) => one(s.players[a].hand.filter(card => value(s, card, "level") <= 3), "舍弃我方手牌1张Lv3或以下的角色"),
    buildOperations: (s, _a, id, ids) => ifSuccessful({ kind: "DISCARD", cardIds: [ids[0]], sourceCardId: id },
      delta(s)(id, id, "power", value(s, ids[0], "power"), "mimicry")),
  },
  {
    cardNo: "BP02-088", effectId: "flight-in-space", label: "太空飞行", sourceZones: ["field"],
    trigger: "ATTACK_DECLARED", eventFilter: attacks, optional: true, usage: "turn_once", ruleRefs: ["301.17", "301.38", "304.1"],
    contract: { cost: "prune-retreat", target: "one-own-retreat", resolution: "prune-then-select-enemy", duration: "instant" },
    condition: (s, _a, id) => ready(s, id, "flight-in-space"),
    targeting: (s, a) => one(s.players[a].retreat, "裁剪我方撤退区1张角色"),
    buildOperations: (_s, _a, id, ids) => ifSuccessful({ kind: "BANISH", cardIds: [ids[0]], sourceCardId: id }, mark(id, "flight-in-space")),
  },
  {
    cardNo: "BP02-088", effectId: "flight-in-space-loss", label: "太空飞行·削弱", sourceZones: ["field"],
    trigger: "CARDS_BANISHED", continuation: true, ruleRefs: ["301.38", "301.40", "304.1"],
    contract: { cost: "none", target: "one-enemy-on-battle", resolution: "lose-source-power", duration: "turn" },
    eventFilter: (_s, _a, id, c) => {
      const e = eventOf(c, "CARDS_BANISHED");
      return e?.sourceCardId === id && e.fromRetreatCardIds?.length === 1;
    },
    targeting: (s, a) => one(enemyBattle(s, a), "选择敌方战区1张角色降低战力"),
    buildOperations: (s, _a, id, ids) => [delta(s)(id, ids[0], "power", -value(s, id, "power"), "flight")],
  },
  {
    cardNo: "BP02-089", effectId: "photonic-relay", label: "光子接力", sourceZones: ["field"],
    trigger: "CARD_VALUE_CHANGED", ruleRefs: ["301.40", "301.46", "304.1"],
    contract: { cost: "none", target: "all-own-battle-power-3000-plus", resolution: "range-plus-one", duration: "turn" },
    eventFilter: (_s, _a, id, c) => {
      const e = eventOf(c, "CARD_VALUE_CHANGED");
      return e?.targetCardId === id && e.valueType === "power" && e.delta > 0;
    },
    buildOperations: (s, a, id) => battleRoles(s, a).filter(card => value(s, card, "power") >= 3000)
      .map(card => delta(s)(id, card, "range", 1, "relay")),
  },
  {
    cardNo: "BP02-099", effectId: "dimensional-interference", label: "次元干涉", sourceZones: ["hand"],
    activation: "action", ruleRefs: ["301.12", "301.38", "304.2"],
    contract: { cost: "none", target: "this-card", resolution: "place-in-base-then-recover", duration: "instant" },
    condition: (s, a, id) => s.players[a].baseCards.length + s.players[a].baseCovered.length < 6 && !conflictsWithUniqueV2(s, a, id),
    buildOperations: (_s, a, id) => [{ kind: "MOVE_TO_BASE", cardId: id, face: "up", controller: a, sourceCardId: id }],
  },
  {
    cardNo: "BP02-099", effectId: "dimensional-return", label: "次元干涉·回手", sourceZones: ["base"],
    trigger: "CARDS_PLACED_IN_BASE", continuation: true, optional: true, ruleRefs: ["301.38", "304.2"],
    contract: { cost: "none", target: "own-void-lv3", resolution: "return-to-hand", duration: "instant" },
    eventFilter: (_s, a, id, c) => {
      const e = eventOf(c, "CARDS_PLACED_IN_BASE");
      return e?.actor === a && e.sourceCardId === id && e.face === "up" && e.cardIds.includes(id);
    },
    targeting: (s, a) => one(s.players[a].void.filter(card => value(s, card, "level") === 3), "选择我方虚空区1张Lv3角色"),
    buildOperations: (_s, _a, _id, ids) => [{ kind: "RETURN_TO_HAND", cardIds: [ids[0]] }],
  },
];
