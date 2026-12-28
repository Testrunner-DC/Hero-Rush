import type { AtomicOperationV2, GameStateV2, PlayerIndex } from "../../model";
import { controlledFaceUpCardsV2 } from "../../control";
import { fieldPlacement, ifSuccessful } from "../../effects/combinations";
import { costAndTarget, one } from "../../effects/conditionalTargets";
import { conflictsWithUniqueV2 } from "../../effects/keywords";
import type { EffectDefinitionV2 } from "../../effects/registry";
import { battleRoles, eventOf, faceUpRoles, hasFeature, opponentOf } from "../../effects/selectors";
import { activation, description, level, timeline, wings } from "./firstShared";
import { delta, enemyBattle, entry, field, mark, ready } from "./shared";

function yellow(s: GameStateV2, a: PlayerIndex) {
  return controlledFaceUpCardsV2(s, a).filter(c => s.cards[c].attribute === 2);
}

// A placement may free or create new targets. Use the actual post-placement
// board and handle either destination before collecting ordinary entry effects.
const placed: EffectDefinitionV2["eventFilter"] = (_s, a, id, c) => {
  const e = eventOf(c, "CARD_PLACED_FIELD_BY_EFFECT") ?? eventOf(c, "CARDS_PLACED_IN_BASE");
  return e?.sourceCardId === id && e.actor === a && (e.type === "CARD_PLACED_FIELD_BY_EFFECT" || e.face === "up");
};
function placementWithOrigin(candidates: (s: GameStateV2, a: PlayerIndex, id: string) => string[], effect?: string) {
  const placement = fieldPlacement(candidates, undefined, "field");
  return { ...placement,
    buildOperations(s: GameStateV2, a: PlayerIndex, id: string, ids: readonly string[]) {
      const [op] = placement.buildOperations(s, a, id, ids);
      if (op?.kind !== "PLACE_FIELD" && op?.kind !== "MOVE_TO_BASE") return [];
      return ifSuccessful({ ...op, sourceCardId: id }, ...(effect ? [mark(id, effect)] : []));
    } };
}

export const firstYellow: EffectDefinitionV2[] = [
  {
    ...description("BP02-015", "hulk-revival", "浩克回归", field, "place-human-hulk", "self"),
    trigger: "CHARACTER_PLACED", optional: true, eventFilter: entry,
    ...fieldPlacement((s, a) => s.players[a].retreat.filter(c => s.cards[c].name.includes("浩克") && hasFeature(s, c, "人类")),
      (_s, _a, id) => ({ kind: "RETREAT", cardIds: [id], sourceCardId: id }), "field"),
  },
  {
    ...description("BP02-015", "void-riposte", "虚空反击", field, "none", "enemy-battle-lv3-or-less"),
    trigger: "CARDS_BANISHED", optional: true, usage: "turn_once",
    eventFilter(s, a, _id, ctx) {
      const e = eventOf(ctx, "CARDS_BANISHED");
      return !!e?.fromFieldCardIds?.some(c => (e.previousControllers?.[c] ?? s.cards[c].owner) === a);
    },
    condition: (s, _a, id) => ready(s, id, "void-riposte"),
    targeting: (s, a) => one(enemyBattle(s, a).filter(c => level(s, c) <= 3), "裁剪敌方战区1张Lv3或以下角色"),
    buildOperations: (_s, _a, id, [card]) => ifSuccessful({ kind: "BANISH", cardIds: [card], sourceCardId: id }, mark(id, "void-riposte")),
  },
  {
    ...description("BP02-016", "mutant-recall", "变种人召回", ["field"], "discard-mutant", "own-yellow-lv3"),
    ...activation("mutant-recall"),
    ...costAndTarget((s, a) => s.players[a].hand.filter(c => hasFeature(s, c, "变种人")),
      (s, a) => faceUpRoles(s, a).filter(c => s.cards[c].attribute === 2 && level(s, c) === 3),
      "舍弃1张【变种人】手牌", "选择舍弃的【变种人】手牌及移回手牌的黄色Lv3角色",
      (_s, _a, id, cost, target) => ifSuccessful({ kind: "DISCARD", cardIds: [cost], sourceCardId: id }, mark(id, "mutant-recall"),
        ...(target ? [{ kind: "MOVE_TO_HAND" as const, cardIds: [target], sourceCardId: id }] : []))),
  },
  {
    ...description("BP02-017", "machine-recruit", "机械增援", ["field"], "place-machine", "own-open-zone"),
    ...activation("machine-recruit"),
    ...placementWithOrigin((s, a) => {
      const limit = yellow(s, a).length;
      return s.players[a].hand.filter(c => hasFeature(s, c, "机械") && level(s, c) <= limit);
    }, "machine-recruit"),
  },
  {
    ...description("BP02-017", "machine-recruit-retreat", "机械增援·撤退", ["field"], "none", "lowest-yellow"),
    trigger: "CARD_PLACED_FIELD_BY_EFFECT", additionalTriggers: ["CARDS_PLACED_IN_BASE"], continuation: true, eventFilter: placed,
    targeting(s, a) {
      const choices = yellow(s, a);
      const min = Math.min(...choices.map(c => level(s, c)));
      return one(choices.filter(c => level(s, c) === min), "撤退我方场上1张等级最低的黄色卡牌");
    },
    buildOperations: (_s, _a, id, [card]) => [{ kind: "RETREAT", cardIds: [card], sourceCardId: id }],
  },
  {
    ...description("BP02-018", "hulk-counter", "浩克·应对", field, "discard-hulk", "own-hand"),
    ...activation("hulk-counter", "response"),
    targeting: (s, a) => one(s.players[a].hand.filter(c => s.cards[c].name.includes("浩克")), "舍弃手牌中1张名称含【浩克】的角色"),
    buildOperations: (_s, _a, id, [cost]) => ifSuccessful({ kind: "DISCARD", cardIds: [cost], sourceCardId: id }, mark(id, "hulk-counter")),
  },
  {
    ...description("BP02-018", "hulk-counter-draw", "浩克·抽牌", field, "none", "own-deck"),
    trigger: "CARDS_DISCARDED", continuation: true, optional: true,
    eventFilter: (_s, _a, id, c) => eventOf(c, "CARDS_DISCARDED")?.sourceCardId === id,
    buildOperations: (_s, a, id) => [{ kind: "DRAW", actor: a, count: 1, sourceCardId: id }],
  },
  {
    ...description("BP02-020", "timeline-reinforcement", "时间线增援", ["hand"], "retreat-mutant", "own-battle"),
    trigger: "BREACH_HIT", optional: true, eventFilter: timeline,
    targeting: (s, a) => one(battleRoles(s, a).filter(c => hasFeature(s, c, "变种人")), "撤退我方战区1张【变种人】角色"),
    buildOperations: (_s, _a, id, [card]) => [{ kind: "RETREAT", cardIds: [card], sourceCardId: id }],
  },
  {
    ...description("BP02-020", "timeline-reinforcement-place", "时间线增援·进场", ["hand"], "none", "own-battle-zone"),
    trigger: "CARDS_RETREATED", continuation: true,
    eventFilter: (_s, _a, id, c) => eventOf(c, "CARDS_RETREATED")?.sourceCardId === id,
    ...fieldPlacement((_s, _a, id) => [id]),
  },
  {
    ...description("BP02-021", "move-reinforcement", "战基移动·增援", ["hand"], "none", "own-battle-zone"),
    trigger: "BATTLE_BASE_MOVED", optional: true,
    eventFilter: (_s, a, _id, c) => eventOf(c, "BATTLE_BASE_MOVED")?.actor === opponentOf(a),
    ...fieldPlacement((_s, _a, id) => [id]),
  },
  {
    ...description("BP02-021", "base-conceal", "进场盖伏", ["field"], "none", "enemy-base"),
    trigger: "CHARACTER_PLACED", optional: true, eventFilter: entry,
    targeting: (s, a) => one(s.players[opponentOf(a)].baseCards, "盖伏敌方基地1张角色"),
    buildOperations: (_s, _a, _id, [cardId]) => [{ kind: "COVER", cardId }],
  },
  {
    ...description("BP02-022", "level-four-link", "四级联结", ["hand"], "attach-self", "own-character"),
    activation: "action", canActivate: (s, a) => faceUpRoles(s, a).some(c => level(s, c) === 4),
    targeting: (s, a) => one(faceUpRoles(s, a), "选择我方场上1张角色结附"),
    buildOperations: (_s, _a, id, [hostCardId]) => [{ kind: "ATTACH", cardId: id, hostCardId, sourceCardId: id }],
  },
  {
    ...description("BP02-023", "wing-ambush", "侧翼伏击", ["hand"], "place-front", "all-enemy-wings", "turn"),
    trigger: "ATTACK_DECLARED", optional: true,
    eventFilter(s, a, _id, c) {
      const e = eventOf(c, "ATTACK_DECLARED");
      return e?.actor === opponentOf(a) && wings(s, e.actor).includes(e.attackerId);
    },
    condition: (s, a, id) => !s.players[a].field.vanguard.length && !conflictsWithUniqueV2(s, a, id),
    buildOperations: (s, a, id) => ifSuccessful({ kind: "PLACE_FIELD", cardId: id, destination: "vanguard", sourceCardId: id },
      ...wings(s, opponentOf(a)).map(c => delta(s)(id, c, "range", 2, "ambush", "replace"))),
  },
  {
    ...description("BP02-023", "ambush-discard", "进场弃牌", field, "none", "two-hand"),
    trigger: "CHARACTER_PLACED", eventFilter: entry, mandatoryHandCheck: true,
    targeting(s, a) {
      const choices = s.players[a].hand;
      const n = Math.min(2, choices.length);
      return { choices, min: n, max: n, prompt: "舍弃2张手牌" };
    },
    buildOperations: (_s, _a, id, ids) => ids.length ? [{ kind: "DISCARD", cardIds: [...ids], sourceCardId: id }] : [],
  },
  {
    ...description("BP02-024", "fantastic-counter", "神奇四侠·应对", ["hand"], "place-self", "own-open-zone"),
    activation: "response", canActivate: (s, a) => s.players[a].hand.length === 4,
    ...placementWithOrigin((_s, _a, id) => [id]),
  },
  {
    ...description("BP02-024", "fantastic-counter-return", "神奇四侠·回手", field, "none", "another-fantastic-four-lv4"),
    trigger: "CARD_PLACED_FIELD_BY_EFFECT", additionalTriggers: ["CARDS_PLACED_IN_BASE"], continuation: true, eventFilter: placed,
    targeting: (s, a, id) => one(faceUpRoles(s, a).filter(c => c !== id && level(s, c) === 4 && hasFeature(s, c, "神奇四侠")), "将我方场上另1张Lv4【神奇四侠】角色移回手牌"),
    buildOperations: (_s, _a, id, [card]) => [{ kind: "MOVE_TO_HAND", cardIds: [card], sourceCardId: id }],
  },
  {
    ...description("BP02-024", "fantastic-impact", "神奇四侠·削弱", field, "none", "enemy-battle-lv4-or-less", "turn"),
    trigger: "CHARACTER_PLACED", eventFilter: entry,
    targeting: (s, a) => one(enemyBattle(s, a).filter(c => level(s, c) <= 4), "选择敌方战区1张Lv4或以下角色战力-2000"),
    buildOperations: (s, _a, id, [target]) => [delta(s)(id, target, "power", -2000, "impact")],
  },
  {
    ...description("BP02-025", "front-vulnerability", "先锋弱化", field, "prune-own-retreat", "enemy-front", "turn"),
    ...activation("front-vulnerability", "response"),
    targeting: (s, a) => one(s.players[a].retreat, "裁剪我方撤退区1张角色"),
    buildOperations(s, a, id, [cost]) {
      const cardId = s.players[opponentOf(a)].field.vanguard[0];
      const bonus: AtomicOperationV2[] = cardId ? [{ kind: "AMPLIFY_POWER_LOSS", cardId, amount: 1000 }] : [];
      return ifSuccessful({ kind: "BANISH", cardIds: [cost], sourceCardId: id }, mark(id, "front-vulnerability"), ...bonus);
    },
  },
];
