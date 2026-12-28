import type { EffectDefinitionV2 } from "../../effects/registry";
import { coverableDeckCount, coverDeckTop, ifSuccessful } from "../../effects/combinations";
import { followUp, one } from "../../effects/conditionalTargets";
import { eventOf, hasFeature } from "../../effects/selectors";
import { effectiveValueV2 as value } from "../../effects/effectiveValues";
import { alliedEntry, delta, enemyBattle, entry, field, mark, ready } from "./shared";

export const bp02Placement: EffectDefinitionV2[] = [
  {
    cardNo: "BP02-012", effectId: "genesis-awakening", label: "创世觉醒", sourceZones: ["field"],
    trigger: "CHARACTER_PLACED", optional: true, eventFilter: entry, ruleRefs: ["301.22", "301.38", "304.1"],
    contract: { cost: "flip-own-set-card", target: "one-own-covered", resolution: "flip-then-draw-two-if-empty", duration: "instant" },
    targeting: (s, a) => one(s.players[a].baseCovered, "翻开我方基地1张盖卡"),
    buildOperations: (s, a, _id, ids) => ifSuccessful({ kind: "FLIP_BASE_FACE_UP", cardId: ids[0] },
      ...(!s.players[a].hand.length ? [{ kind: "DRAW" as const, actor: a, count: 2 }] : [])),
  },
  {
    cardNo: "BP02-036", effectId: "cluster-burst", label: "集束爆破", sourceZones: field,
    trigger: "CHARACTER_PLACED", optional: true, eventFilter: entry, ruleRefs: ["301.13", "301.38", "301.40", "304.1"],
    contract: { cost: "cover-deck-top", target: "one-enemy-on-battle", resolution: "power-minus-2000", duration: "turn" },
    condition: (s, a) => coverableDeckCount(s, a) > 0,
    targeting: followUp(enemyBattle, "选择敌方战区1张角色战力-2000"),
    allowNoTargets: true,
    buildOperations(s, a, id, ids) {
      const [cover] = coverDeckTop(s, a, 1, { sourceCardId: id });
      return cover ? ifSuccessful(cover, ...(ids.length ? [delta(s)(id, ids[0], "power", -2000, "burst")] : [])) : [];
    },
  },
  {
    cardNo: "BP02-057", effectId: "hegemony-counter", label: "霸势反击", sourceZones: ["field"],
    trigger: "CHARACTER_SUMMONED", ruleRefs: ["301.19", "301.38", "301.40", "304.1"],
    contract: { cost: "none", target: "one-enemy-battle-range-four-plus", resolution: "retreat-then-self-range-minus-one", duration: "turn" },
    eventFilter: (_s, a, id, c) => {
      const call = eventOf(c, "CHARACTER_SUMMONED");
      return call?.actor === a && call.cardId === id;
    },
    condition: (s, a) => s.players[a].baseCards.some(card => hasFeature(s, card, "人类")),
    targeting: (s, a) => one(enemyBattle(s, a).filter(card => value(s, card, "range") >= 4), "撤退敌方战区1张R4或以上的角色"),
    buildOperations: (s, _a, id, ids) => ifSuccessful({ kind: "RETREAT", cardIds: [ids[0]], sourceCardId: id },
      delta(s)(id, id, "range", -1, "counter")),
  },
  {
    cardNo: "BP02-070", effectId: "time-lover", label: "时间恋人", sourceZones: field,
    trigger: "CHARACTER_PLACED", optional: true, eventFilter: alliedEntry, ruleRefs: ["301.17", "301.36", "301.38", "304.1"],
    contract: { cost: "return-from-retreat", target: "own-captain-america-lv6", resolution: "return-then-prune-self", duration: "instant" },
    targeting: (s, a) => one(s.players[a].retreat.filter(card => value(s, card, "level") === 6 && s.cards[card].name.includes("美国队长")),
      "选择撤退区1张Lv6且名称含美国队长的角色"),
    buildOperations: (_s, _a, id, ids) => ifSuccessful({ kind: "RETURN_TO_HAND", cardIds: [ids[0]] },
      { kind: "BANISH", cardIds: [id], sourceCardId: id }),
  },
  {
    cardNo: "BP02-079", effectId: "the-nightsword", label: "夜之剑", sourceZones: field,
    trigger: "CHARACTER_PLACED", eventFilter: entry, ruleRefs: ["301.40", "304.1"],
    contract: { cost: "none", target: "one-enemy-on-battle", resolution: "power-minus-1000-per-asgard-base-role", duration: "turn" },
    targeting: (s, a) => one(enemyBattle(s, a), "选择敌方战区1张角色降低战力"),
    buildOperations(s, a, id, ids) {
      const count = s.players[a].baseCards.filter(card => hasFeature(s, card, "阿斯加德")).length;
      return count ? [delta(s)(id, ids[0], "power", -1000 * count, "nightsword")] : [];
    },
  },
  {
    cardNo: "BP02-096", effectId: "shadow-prowl", label: "暗影潜行", sourceZones: field,
    trigger: "CHARACTER_PLACED", optional: true, eventFilter: entry, ruleRefs: ["301.17", "301.38", "304.1"],
    contract: { cost: "prune-hand-lv2-or-less", target: "own-hand", resolution: "prune-then-select-enemy", duration: "instant" },
    targeting: (s, a) => one(s.players[a].hand.filter(card => value(s, card, "level") <= 2), "裁剪我方手牌1张Lv2或以下的角色"),
    buildOperations: (_s, _a, id, ids) => [{ kind: "BANISH", cardIds: [ids[0]], sourceCardId: id }],
  },
  {
    cardNo: "BP02-096", effectId: "shadow-prowl-loss", label: "暗影潜行·削弱", sourceZones: field,
    trigger: "CARDS_BANISHED", continuation: true, ruleRefs: ["301.38", "301.40", "304.1"],
    contract: { cost: "none", target: "one-enemy-on-battle", resolution: "power-minus-1000-per-pruned-range", duration: "turn" },
    eventFilter: (_s, _a, id, c) => {
      const e = eventOf(c, "CARDS_BANISHED");
      return e?.sourceCardId === id && e.cardIds.length === 1 && !e.fromRetreatCardIds?.length;
    },
    targeting: (s, a) => one(enemyBattle(s, a), "选择敌方战区1张角色降低战力"),
    buildOperations(s, _a, id, ids, c) {
      const card = eventOf(c, "CARDS_BANISHED")?.cardIds[0];
      const r = card ? value(s, card, "range") : 0;
      return r ? [delta(s)(id, ids[0], "power", -1000 * r, "shadow")] : [];
    },
  },
  {
    cardNo: "BP02-097", effectId: "forbidden-specimen", label: "禁忌标本", sourceZones: field,
    trigger: "CHARACTER_PLACED", optional: true, usage: "turn_once", eventFilter: alliedEntry,
    ruleRefs: ["301.13", "301.38", "301.40", "304.1"],
    contract: { cost: "cover-deck-top", target: "this-card", resolution: "self-power-minus-2000", duration: "turn" },
    condition: (s, a, id) => ready(s, id, "forbidden-specimen") && coverableDeckCount(s, a) > 0,
    buildOperations(s, a, id) {
      const [cover] = coverDeckTop(s, a, 1, { sourceCardId: id });
      return cover ? ifSuccessful(cover, mark(id, "forbidden-specimen"), delta(s)(id, id, "power", -2000, "specimen")) : [];
    },
  },
];
