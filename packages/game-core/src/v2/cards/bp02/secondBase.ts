import type { EffectDefinitionV2 } from "../../effects/registry";
import type { GameStateV2, PlayerIndex } from "../../model";
import { eventPlacement, ifSuccessful, pairedTargets } from "../../effects/combinations";
import { costAndTarget, one } from "../../effects/conditionalTargets";
import { conflictsWithUniqueV2 } from "../../effects/keywords";
import { battleRoles, combatLosses, eventOf, faceUpRoles, fieldChoices, hasFeature, opponentOf } from "../../effects/selectors";
import { effectiveValueV2 as value } from "../../effects/effectiveValues";
import { entry, field, mark, ready, delta } from "./shared";
import { payToReturn } from "./secondHelpers";

const enemyLowLevel = (s: GameStateV2, a: PlayerIndex) =>
  faceUpRoles(s, opponentOf(a)).filter(card => value(s, card, "level") <= 4);

// 301.21.e, 304.2.e: a set card cannot establish a legal Lv1 placement.
// Re-evaluate after payment, when the card in RETREAT has regained its type.
const availableLv1 = (s: GameStateV2, a: PlayerIndex) => s.players[a].retreat.filter(card =>
  s.cards[card].deckKind === "main" && value(s, card, "level") === 1 && !conflictsWithUniqueV2(s, a, card));

function compulsory(choices: string[], amount: number, prompt: string) {
  const count = Math.min(amount, choices.length);
  return { choices, min: count, max: count, prompt };
}

export const bpSecondBase: EffectDefinitionV2[] = [
  {
    cardNo: "BP02-051", effectId: "bifrost-crossing", label: "跨越彩虹桥", sourceZones: ["base"],
    activation: "action", usage: "turn_once", ruleRefs: ["301.15", "301.38", "304.2"],
    contract: { cost: "discard-one", target: "own-hand", resolution: "offer-asgard-placement", duration: "instant" },
    canActivate: (s, _a, id) => ready(s, id, "bifrost-crossing"),
    targeting: (s, a) => one(s.players[a].hand, "选择舍弃1张手牌"),
    buildOperations: (_s, _a, id, ids) => ifSuccessful({ kind: "DISCARD", cardIds: [ids[0]], sourceCardId: id },
      mark(id, "bifrost-crossing")),
  },
  {
    cardNo: "BP02-051", effectId: "bifrost-place", label: "跨越彩虹桥·放置", sourceZones: ["base"],
    trigger: "CARDS_DISCARDED", continuation: true, optional: true, ruleRefs: ["301.14", "301.38", "304.2"],
    contract: { cost: "none", target: "asgard-in-hand", resolution: "place-in-base-and-cover-self", duration: "instant" },
    eventFilter: (_s, _a, id, c) => eventOf(c, "CARDS_DISCARDED")?.sourceCardId === id,
    condition: (s, a) => fieldChoices(s, a).includes("zone:base"),
    targeting: (s, a) => one(s.players[a].hand.filter(card =>
      hasFeature(s, card, "阿斯加德") && !conflictsWithUniqueV2(s, a, card)), "选择手牌中1张阿斯加德角色放置进基地"),
    buildOperations: (_s, a, id, ids) => ifSuccessful({
      kind: "MOVE_TO_BASE", cardId: ids[0], controller: a, face: "up", sourceCardId: id,
    }, { kind: "COVER", cardId: id }),
  },
  {
    cardNo: "BP02-052", effectId: "awaken-einherjar", label: "英灵觉醒", sourceZones: field,
    activation: "action", usage: "turn_once", ruleRefs: ["301.21", "301.38", "304.2"],
    contract: { cost: "retreat-set", target: "one-own-set", resolution: "enable-lv1-placement", duration: "instant" },
    canActivate: (s, a, id) => ready(s, id, "awaken-einherjar") && availableLv1(s, a).length > 0,
    targeting: (s, a) => one(s.players[a].baseCovered, "撤退1张我方基地盖卡"),
    buildOperations: (_s, _a, id, ids) => ifSuccessful({ kind: "RETREAT", cardIds: [ids[0]], sourceCardId: id },
      mark(id, "awaken-einherjar")),
  },
  {
    cardNo: "BP02-052", effectId: "awaken-place", label: "英灵觉醒·放置", sourceZones: field,
    trigger: "CARDS_RETREATED", continuation: true, ruleRefs: ["301.21", "301.38", "304.2"],
    contract: { cost: "none", target: "retreat-level-one", resolution: "place-face-up-in-base", duration: "instant" },
    eventFilter: (_s, _a, id, c) => eventOf(c, "CARDS_RETREATED")?.sourceCardId === id,
    condition: (s, a) => fieldChoices(s, a).includes("zone:base"),
    targeting: (s, a) => one(availableLv1(s, a), "选择撤退区1张Lv1角色放置进基地"),
    buildOperations: (_s, a, id, ids) => [{ kind: "MOVE_TO_BASE", cardId: ids[0], controller: a, face: "up", sourceCardId: id }],
  },
  {
    cardNo: "BP02-053", effectId: "mind-takeover", label: "心灵接管", sourceZones: ["hand"],
    activation: "action", ruleRefs: ["301.25", "301.38", "304.2"],
    contract: { cost: "prune-retreat", target: "own-field-character", resolution: "attach-self", duration: "instant" },
    ...pairedTargets((s, a) => [s.players[a].retreat, faceUpRoles(s, a)], "选择我方撤退区1张角色和场上1张角色",
      (_s, _a, id, payment, hostCardId) => ifSuccessful({ kind: "BANISH", cardIds: [payment], sourceCardId: id },
        { kind: "ATTACH", cardId: id, hostCardId, sourceCardId: id })),
  },
  {
    cardNo: "BP02-054", effectId: "veil-of-mind", label: "心灵帷幕", sourceZones: ["void"],
    trigger: "CARDS_BANISHED", optional: true, ruleRefs: ["301.17", "301.38", "304.1"],
    contract: { cost: "prune-mutant-hand", target: "own-battle-location", resolution: "place-self-from-void", duration: "instant" },
    eventFilter: (_s, _a, id, c) => eventOf(c, "CARDS_BANISHED")?.fromRetreatCardIds?.includes(id) === true,
    ...payToReturn((s, a) => s.players[a].hand.filter(card => hasFeature(s, card, "变种人")), "BANISH", "裁剪手牌中1张变种人"),
  },
  {
    cardNo: "BP02-056", effectId: "assisted-strike", label: "协同突击", sourceZones: ["hand"],
    trigger: "ATTACK_DECLARED", optional: true, ruleRefs: ["301.3", "301.38", "304.1"],
    onAttackTarget: true,
    contract: { cost: "place-self", target: "attacked-x-men", resolution: "return-defender-to-hand", duration: "instant" },
    eventFilter: (s, a, _id, c) => {
      const e = eventOf(c, "ATTACK_DECLARED");
      return e?.actor === opponentOf(a) && e.target.kind === "character" && battleRoles(s, a).includes(e.target.cardId)
        && hasFeature(s, e.target.cardId, "X战警");
    },
    ...eventPlacement((_s, _a, id) => [id], "battle", (s, a, _id, c) => {
      const target = eventOf(c, "ATTACK_DECLARED")?.target;
      return target?.kind === "character" && faceUpRoles(s, a).includes(target.cardId)
        ? [{ kind: "RETURN_TO_HAND", cardIds: [target.cardId] }] : [];
    }),
  },
  {
    cardNo: "BP02-059", effectId: "mirror-dimension", label: "镜像维度", sourceZones: ["field"],
    trigger: "ATTACK_DECLARED", usage: "turn_once", ruleRefs: ["301.38", "301.41", "304.1"],
    contract: { cost: "prune-three-retreat", target: "opposing-attacker", resolution: "set-range-one", duration: "turn" },
    eventFilter: (_s, a, _id, c) => eventOf(c, "ATTACK_DECLARED")?.actor === opponentOf(a),
    condition: (s, _a, id) => ready(s, id, "mirror-dimension"),
    targeting: (s, a) => compulsory(s.players[a].retreat, 3, "裁剪我方撤退区3张角色"),
    buildOperations(s, a, id, ids, c) {
      // 304.1.b: this trigger is mandatory even when nothing can be pruned.
      if (!ids.length) return [mark(id, "mirror-dimension")];
      const target = eventOf(c, "ATTACK_DECLARED")?.attackerId;
      return ifSuccessful({ kind: "BANISH", cardIds: [...ids], sourceCardId: id }, mark(id, "mirror-dimension"),
        ...(ids.length === 3 && target && faceUpRoles(s, opponentOf(a)).includes(target)
          ? [delta(s)(id, target, "range", 1, "mirror", "replace")] : []));
    },
  },
  {
    cardNo: "BP02-061", effectId: "sword-of-bone", label: "白骨之剑", sourceZones: field,
    trigger: "CHARACTER_SUMMONED", optional: true, ruleRefs: ["301.2", "301.38", "304.1"],
    contract: { cost: "bottom-six-void", target: "own-void", resolution: "offer-enemy-retreat-after-six", duration: "instant" },
    eventFilter: (_s, _a, id, c) => eventOf(c, "CHARACTER_SUMMONED")?.cardId === id,
    condition: (s, a) => s.players[a].void.length > 0,
    targeting: (s, a) => compulsory(s.players[a].void, 6, "选择我方虚空区6张角色移回卡组底"),
    buildOperations: (_s, _a, id, ids) => ids.map((cardId, index) => ({
      kind: "MOVE_TO_DECK_BOTTOM", cardId, requiresPreviousSuccess: index > 0, ...(index === 5 ? { sourceCardId: id } : {}),
    })),
  },
  {
    cardNo: "BP02-061", effectId: "sword-of-bone-retreat", label: "白骨之剑·撤退", sourceZones: field,
    trigger: "CARD_MOVED_TO_DECK_BOTTOM", continuation: true, optional: true, ruleRefs: ["301.38", "304.1"],
    contract: { cost: "none", target: "enemy-field-character", resolution: "retreat", duration: "instant" },
    eventFilter: (_s, _a, id, c) => eventOf(c, "CARD_MOVED_TO_DECK_BOTTOM")?.sourceCardId === id,
    targeting: (s, a) => one(faceUpRoles(s, opponentOf(a)), "选择敌方场上1张角色撤退"),
    buildOperations: (_s, _a, id, ids) => [{ kind: "RETREAT", cardIds: [ids[0]], sourceCardId: id }],
  },
  {
    cardNo: "BP02-063", effectId: "undying-blessing", label: "不灭祝福", sourceZones: ["base"],
    trigger: "CARDS_RETREATED", optional: true, usage: "turn_once", ruleRefs: ["301.16", "301.38", "304.1"],
    contract: { cost: "place-lost-asgard", target: "lv6-before-retreat", resolution: "place-then-prune-self", duration: "instant" },
    eventFilter: (s, a, _id, c) => combatLosses(s, a, c).length > 0,
    condition: (s, _a, id) => ready(s, id, "undying-blessing"),
    ...eventPlacement((s, a, _id, c) => {
      const levels = eventOf(c, "CARDS_RETREATED")?.fromFieldLevels;
      return combatLosses(s, a, c).filter(card => s.players[s.cards[card].owner].retreat.includes(card)
        && (levels?.[card] ?? s.cards[card].level) === 6 && hasFeature(s, card, "阿斯加德"));
    }, "field", (_s, _a, id) => [mark(id, "undying-blessing"), { kind: "BANISH", cardIds: [id], sourceCardId: id }]),
  },
  {
    cardNo: "BP02-064", effectId: "causality-control", label: "因果操控", sourceZones: field,
    trigger: "CHARACTER_PLACED", eventFilter: entry, optional: true, ruleRefs: ["301.25", "301.36", "301.38", "304.1"],
    contract: { cost: "prune-low-level-enemy", target: "enemy-field-lv4-or-below", resolution: "bottom-self", duration: "instant" },
    condition(s, a) {
      const names = battleRoles(s, a).flatMap(host => [host, ...(s.attachments[host] ?? [])]).map(card => s.cards[card].name);
      return names.some(name => name.includes("神奇先生")) && names.some(name => name.includes("隐形女"));
    },
    targeting: (s, a) => one(enemyLowLevel(s, a), "裁剪敌方场上1张Lv4或以下角色"),
    buildOperations: (_s, _a, id, ids) => ifSuccessful({ kind: "BANISH", cardIds: [ids[0]], sourceCardId: id },
      { kind: "MOVE_TO_DECK_BOTTOM", cardId: id }),
  },
  {
    cardNo: "BP02-069", effectId: "pack-hunt", label: "围猎", sourceZones: ["base"],
    activation: "action", usage: "turn_once", ruleRefs: ["301.17", "301.38", "304.2"],
    contract: { cost: "prune-other-base", target: "self-and-lv4-or-below-enemy", resolution: "prune", duration: "instant" },
    canActivate: (s, _a, id) => ready(s, id, "pack-hunt"),
    ...costAndTarget((s, a, id) => s.players[a].baseCards.filter(card => card !== id), enemyLowLevel,
      "裁剪我方基地另1张角色", "选择我方基地另1张角色和敌方场上1张Lv4或以下角色",
      (_s, _a, id, payment, target) => ifSuccessful({ kind: "BANISH", cardIds: [payment], sourceCardId: id },
        { kind: "BANISH", cardIds: target ? [id, target] : [id], sourceCardId: id }, mark(id, "pack-hunt"))),
  },
];
