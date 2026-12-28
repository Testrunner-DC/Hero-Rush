import { baseCardCount } from "../../effects/baseCards";
import type { GameStateV2, PlayerIndex, AtomicOperationV2 } from "../../model";
import { effectiveBattleDistanceV2 } from "../../battleTargetRules";
import { controlledFaceUpCardsV2 } from "../../control";
import { fieldPlacement, ifSuccessful, pairedTargets } from "../../effects/combinations";
import { costAndTarget, one } from "../../effects/conditionalTargets";
import { conflictsWithUniqueV2, samePrintedNameV2 } from "../../effects/keywords";
import type { EffectDefinitionV2, EffectContextV2 } from "../../effects/registry";
import { battleRoles, canMoveByEffect, eventOf, faceUpRoles, hasFeature } from "../../effects/selectors";
import { effectTargetFilter } from "../../effects/targeting";
import { activation, called, description, level } from "./firstShared";
import { delta, enemyBattle, field, mark, ready } from "./shared";

function arrival(c?: EffectContextV2) {
  return eventOf(c, "CHARACTER_PLACED")?.cardId ?? eventOf(c, "BATTLE_BASE_MOVED")?.cardId ?? eventOf(c, "CARD_DETACHED")?.cardId;
}
function top(s: GameStateV2, a: PlayerIndex) {
  const card = s.players[a].deck[0];
  return card && !battleRoles(s, a).some(c => samePrintedNameV2(s, c, card)) ? [card] : [];
}
function recruits(s: GameStateV2, a: PlayerIndex, id: string) {
  const controlled = controlledFaceUpCardsV2(s, a).filter(c => c !== id);
  return s.players[a].retreat.filter(c => (hasFeature(s, c, "人类") || hasFeature(s, c, "变种人"))
    && !conflictsWithUniqueV2(s, a, c, controlled));
}
function matched(s: GameStateV2, a: PlayerIndex, id: string): [string[], string[]] {
  const enemy = enemyBattle(s, a).filter(effectTargetFilter(s, id));
  const own = s.players[a].retreat.filter(c => hasFeature(s, c, "阿斯加德") && enemy.some(e => level(s, e) === level(s, c)));
  return [own, enemy.filter(e => own.some(c => level(s, e) === level(s, c)))];
}
const prunePair = pairedTargets(matched, "选择我方撤退区1张【阿斯加德】角色和敌方战区同等级的1张角色",
  (_s, _a, id, own, enemy) => [{ kind: "BANISH", cardIds: [own, enemy], sourceCardId: id }]);

export const firstGreen: EffectDefinitionV2[] = [
  {
    ...description("BP02-040", "wakanda-aid", "瓦坎达支援", field, "attach-wakanda", "own-character", "turn"),
    ...activation("wakanda-aid"),
    ...pairedTargets((s, a) => [s.players[a].hand.filter(c => hasFeature(s, c, "瓦坎达") && !conflictsWithUniqueV2(s, a, c)), faceUpRoles(s, a)],
      "选择手牌1张【瓦坎达】角色和我方场上1张角色",
      (s, _a, id, cardId, hostCardId) => ifSuccessful({ kind: "ATTACH", cardId, hostCardId, sourceCardId: id },
        mark(id, "wakanda-aid"), delta(s)(id, hostCardId, "power", 1000, "wakanda"))),
  },
  {
    ...description("BP02-042", "long-shot", "远程狙击", ["field"], "discard-top-two", "distant-enemy", "turn"),
    trigger: "CHARACTER_PLACED", additionalTriggers: ["BATTLE_BASE_MOVED", "CARD_DETACHED"], usage: "turn_once", optional: true,
    eventFilter(s, a, id, c) {
      const target = arrival(c);
      return !!target && enemyBattle(s, a).includes(target) && effectiveBattleDistanceV2(s, id, target) >= 4;
    },
    condition: (s, a, id) => ready(s, id, "long-shot") && s.players[a].deck.length >= 2,
    buildOperations: (s, a, id, _ids, c) => ifSuccessful({ kind: "DISCARD_DECK_TOP", actor: a, count: 2, sourceCardId: id },
      mark(id, "long-shot"), delta(s)(id, arrival(c)!, "power", -2000, "shot")),
  },
  {
    ...description("BP02-043", "battle-relay", "战区接力", ["field"], "bottom-another-role", "own-deck-top"),
    trigger: "ATTACK_DECLARED", usage: "turn_once", optional: true,
    eventFilter: (_s, _a, id, c) => eventOf(c, "ATTACK_DECLARED")?.attackerId === id,
    condition: (s, _a, id) => ready(s, id, "battle-relay"),
    targeting: (s, a, id) => one(battleRoles(s, a).filter(c => c !== id), "将我方战区另1张角色移回卡组底"),
    buildOperations: (s, a, id, [cardId]) => ifSuccessful({ kind: "MOVE_TO_DECK_BOTTOM", cardId, sourceCardId: id },
      mark(id, "battle-relay"), { kind: "REVEAL", cardIds: [s.players[a].deck[0]], sourceCardId: id }),
  },
  {
    ...description("BP02-043", "battle-relay-place", "战区接力·进场", ["field"], "none", "different-name-top"),
    trigger: "CARDS_REVEALED", continuation: true,
    eventFilter(s, a, id, c) {
      const e = eventOf(c, "CARDS_REVEALED");
      return e?.sourceCardId === id && e.cards[0]?.instanceId === s.players[a].deck[0];
    },
    ...fieldPlacement(top),
  },
  {
    ...description("BP02-044", "human-assembly", "人类集结", field, "discard-one", "own-hand"),
    ...activation("human-assembly"),
    targeting: (s, a) => one(s.players[a].hand, "舍弃1张手牌"),
    buildOperations: (_s, _a, id, [cost]) => ifSuccessful({ kind: "DISCARD", cardIds: [cost], sourceCardId: id }, mark(id, "human-assembly")),
  },
  {
    ...description("BP02-044", "human-assembly-attach", "人类集结·结附", field, "none", "two-human-retreat"),
    trigger: "CARDS_DISCARDED", continuation: true,
    eventFilter: (_s, _a, id, c) => eventOf(c, "CARDS_DISCARDED")?.sourceCardId === id,
    targeting(s, a) {
      const choices = s.players[a].retreat.filter(c => hasFeature(s, c, "人类") && !conflictsWithUniqueV2(s, a, c));
      const count = Math.min(choices.length, 2);
      return { choices, min: count, max: count, prompt: "选择我方撤退区2张【人类】角色结附" };
    },
    buildOperations: (_s, _a, id, ids) => ids.map(cardId => ({ kind: "ATTACH", cardId, hostCardId: id, sourceCardId: id })),
  },
  {
    ...description("BP02-045", "asgard-aid", "阿斯加德支援", ["field"], "prune-hand", "asgard-retreat"),
    trigger: "CHARACTER_PLACED", optional: true, eventFilter: called,
    ...costAndTarget((s, a) => s.players[a].hand, (s, a) => s.players[a].retreat.filter(c => hasFeature(s, c, "阿斯加德") && !conflictsWithUniqueV2(s, a, c)),
      "裁剪1张手牌", "选择裁剪的手牌和结附的【阿斯加德】角色",
      (_s, _a, id, cost, cardId) => ifSuccessful({ kind: "BANISH", cardIds: [cost], sourceCardId: id },
        ...(cardId ? [{ kind: "ATTACH" as const, cardId, hostCardId: id, sourceCardId: id }] : []))),
  },
  {
    ...description("BP02-047", "mutant-link", "变种人联结", ["base"], "none", "mutant-retreat"),
    ...activation("mutant-link"), condition: (s, _a, id) => (s.attachments[id]?.length ?? 0) <= 2,
    targeting: (s, a) => one(s.players[a].retreat.filter(c => hasFeature(s, c, "变种人") && !conflictsWithUniqueV2(s, a, c)), "选择我方撤退区1张【变种人】角色结附"),
    buildOperations: (_s, _a, id, [cardId]) => ifSuccessful({ kind: "ATTACH", cardId, hostCardId: id, sourceCardId: id }, mark(id, "mutant-link")),
  },
  {
    ...description("BP02-047", "base-discovery", "基地探索", ["base"], "reveal-set-card", "own-set-base"),
    ...activation("base-discovery"),
    targeting: (s, a) => one(s.players[a].baseCovered, "展示我方基地1张盖卡"),
    buildOperations(s, a, id, [cardId]) {
      const flip: AtomicOperationV2[] = s.cards[cardId].level === baseCardCount(s, a) ? [{ kind: "FLIP_BASE_FACE_UP", cardId }] : [];
      return ifSuccessful({ kind: "REVEAL", cardIds: [cardId], sourceCardId: id }, mark(id, "base-discovery"), ...flip);
    },
  },
  {
    ...description("BP02-049", "human-swap", "召唤替换", field, "discard-two", "own-hand"),
    trigger: "CHARACTER_PLACED", eventFilter: called, optional: true,
    targeting: (s, a) => ({ choices: s.players[a].hand, min: 2, max: 2, prompt: "舍弃2张手牌" }),
    buildOperations: (_s, _a, id, ids) => [{ kind: "DISCARD", cardIds: [...ids], sourceCardId: id }],
  },
  {
    ...description("BP02-049", "human-swap-place", "召唤替换·进场", field, "none", "human-or-mutant-retreat"),
    trigger: "CARDS_DISCARDED", continuation: true,
    eventFilter: (_s, _a, id, c) => eventOf(c, "CARDS_DISCARDED")?.sourceCardId === id && eventOf(c, "CARDS_DISCARDED")?.cardIds.length === 2,
    condition: (s, _a, id) => canMoveByEffect(s, id),
    targeting: (s, a, id) => one(recruits(s, a, id), "选择我方撤退区1张【人类】或【变种人】角色与此卡替换"),
    buildOperations: (_s, _a, id, [card]) => [{ kind: "SWAP_POSITIONS", cardIds: [id, card], sourceCardId: id }],
  },
  {
    ...description("BP02-050", "asgard-sacrifice", "阿斯加德献祭", field, "prune-self", "self"),
    ...activation("asgard-sacrifice"),
    buildOperations: (_s, _a, id) => [mark(id, "asgard-sacrifice"), { kind: "BANISH", cardIds: [id], sourceCardId: id }],
  },
  {
    ...description("BP02-050", "asgard-sacrifice-prune", "阿斯加德献祭·裁剪", ["void"], "none", "matching-level-asgard-enemy"),
    trigger: "CARDS_BANISHED", continuation: true,
    eventFilter(_s, _a, id, c) {
      const e = eventOf(c, "CARDS_BANISHED");
      return e?.sourceCardId === id && e.cardIds.includes(id);
    },
    ...prunePair,
    validateTargets: (s, a, id, ids) => prunePair.validateTargets(s, a, id, ids)
      ?? (level(s, ids[0]) === level(s, ids[1]) ? null : "必须选择相同等级的角色"),
  },
];
