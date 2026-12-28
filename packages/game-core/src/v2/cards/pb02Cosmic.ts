import type { EffectDefinitionV2 } from "../effects/registry";
import type { GameStateV2, PlayerIndex } from "../model";
import { battleRoles, eventOf, faceUpRoles, opponentOf } from "../effects/selectors";
import { ifSuccessful } from "../effects/combinations";
import { costAndTarget, one } from "../effects/conditionalTargets";
import { field, ready, mark, entry, enemyBattle, delta } from "./bp02/shared";
import { description, activation, level, called } from "./bp02/firstShared";

const own = (s: GameStateV2, a: PlayerIndex) => s.players[a].retreat;
const prune = (s: GameStateV2, a: PlayerIndex) => one(own(s, a), "裁剪我方撤退区1张角色");
const attack = (effect: string): Partial<EffectDefinitionV2> => ({
  trigger: "ATTACK_DECLARED", optional: true, usage: "turn_once",
  eventFilter: (_s, a, id, c) => {
    const e = eventOf(c, "ATTACK_DECLARED");
    return e?.actor === a && e.attackerId === id;
  },
  condition: (s, _a, id) => ready(s, id, effect), targeting: prune,
});

export const cosmic: EffectDefinitionV2[] = [
  {
    ...description("PB02-011", "stone-power", "宝石之力", field, "prune-three", "own-retreat"),
    trigger: "CHARACTER_PLACED", optional: true, usage: "turn_once",
    eventFilter: (s, a, _id, c) => s.activePlayer === a && eventOf(c, "CHARACTER_PLACED")?.actor === opponentOf(a),
    condition: (s, a, id) => s.players[a].timeline.length >= 6 && ready(s, id, "stone-power"),
    targeting: (s, a) => ({ choices: own(s, a), min: 3, max: 3, prompt: "裁剪我方撤退区3张角色" }),
    buildOperations: (_s, _a, id, ids) => ifSuccessful({ kind: "BANISH", cardIds: [...ids], sourceCardId: id }, mark(id, "stone-power")),
  },
  {
    ...description("PB02-011", "stone-prune", "宝石之力·裁剪", field, "none", "enemy-battle"),
    trigger: "CARDS_BANISHED", continuation: true,
    eventFilter: (_s, _a, id, c) => {
      const e = eventOf(c, "CARDS_BANISHED");
      return e?.sourceCardId === id && e.fromRetreatCardIds?.length === 3;
    },
    targeting: (s, a) => one(enemyBattle(s, a), "裁剪敌方战区1张角色"),
    buildOperations: (_s, _a, id, ids) => [{ kind: "BANISH", cardIds: [...ids], sourceCardId: id }],
  },
  {
    ...description("PB02-012", "photon-impact", "光子冲击", ["field"], "prune", "attack-target", "turn"),
    ...attack("photon-impact"),
    buildOperations(s, a, id, ids, c) {
      const target = eventOf(c, "ATTACK_DECLARED")?.target;
      return ifSuccessful({ kind: "BANISH", cardIds: [...ids], sourceCardId: id }, mark(id, "photon-impact"),
        ...(target?.kind === "character" && enemyBattle(s, a).includes(target.cardId)
          ? [delta(s)(id, target.cardId, "power", -2000, "impact")] : []));
    },
  },
  {
    ...description("PB02-013", "binary-burst", "双星爆发", ["field"], "none", "retired-captain-marvel", "turn"),
    ...activation("binary-burst"),
    targeting: (s, a) => one(own(s, a).filter(c => s.cards[c].name.includes("惊奇队长")), "选择撤退区1张惊奇队长获得其效果"),
    buildOperations: (s, _a, id, [copy]) => ifSuccessful({ kind: "GRANT_COPIED_EFFECTS", grant: {
      id: "binary:" + id + ":" + s.effects.resolvedEffectIds.length, sourceCardId: id, targetCardId: id,
      copiedFromCardId: copy, copiedCardNo: s.cards[copy].cardNo, duration: "turn",
    } }, mark(id, "binary-burst")),
  },
  {
    ...description("PB02-015", "metabolic-reversal", "逆转代谢", field, "prune", "any-field-role", "turn"),
    ...activation("metabolic-reversal"),
    ...costAndTarget(own, s => [...faceUpRoles(s, 0), ...faceUpRoles(s, 1)], "裁剪撤退区1张角色", "选择撤退区1张角色和场上1张角色",
      (s, _a, id, cost, target) => ifSuccessful({ kind: "BANISH", cardIds: [cost], sourceCardId: id },
        mark(id, "metabolic-reversal"), ...(target ? [delta(s)(id, target, "level", -1, "reverse")] : []))),
  },
  {
    ...description("PB02-016", "energy-barrage", "能量弹幕", ["field"], "prune", "self", "turn"),
    ...attack("energy-barrage"),
    buildOperations: (s, _a, id, ids) => ifSuccessful({ kind: "BANISH", cardIds: [...ids], sourceCardId: id },
      mark(id, "energy-barrage"), { kind: "GRANT_KEYWORD", grant: {
        id: "barrage:" + id + ":" + s.effects.resolvedEffectIds.length, sourceCardId: id, targetCardId: id, keyword: "combo", duration: "turn",
      } }),
  },
  {
    ...description("PB02-017", "iron-rule", "铁腕统治", ["field"], "prune-purple", "enemy-battle-all", "turn"),
    trigger: "CHARACTER_PLACED", optional: true, eventFilter: called,
    targeting: (s, a) => one(own(s, a).filter(c => s.cards[c].attribute === 5), "裁剪我方撤退区1张紫色角色"),
    buildOperations: (s, a, id, ids) => ifSuccessful({ kind: "BANISH", cardIds: [...ids], sourceCardId: id },
      ...enemyBattle(s, a).map(c => delta(s)(id, c, "power", -500, "iron"))),
  },
  {
    ...description("PB02-018", "soul-resonance", "灵魂共鸣", ["field"], "prune", "random-enemy-cover"),
    ...activation("soul-resonance"), targeting: prune,
    buildOperations(s, a, id, [cost]) {
      const actor = opponentOf(a);
      return ifSuccessful({ kind: "BANISH", cardIds: [cost], sourceCardId: id }, mark(id, "soul-resonance"),
        ...(s.players[actor].baseCovered.length ? [{ kind: "BANISH_RANDOM_COVERED" as const, actor, sourceCardId: id,
          bonusIfLevel: { level: s.cards[cost].level, effectId: "soul-resonance" } }] : []));
    },
  },
  {
    ...description("PB02-019", "minion-slayer", "杂兵杀手", ["field"], "prune", "enemy-level-one"),
    trigger: "CHARACTER_PLACED", optional: true, eventFilter: entry, targeting: prune,
    buildOperations(s, a, id, ids) {
      const enemies = faceUpRoles(s, opponentOf(a)).filter(c => level(s, c) === 1);
      return ifSuccessful({ kind: "BANISH", cardIds: [...ids], sourceCardId: id },
        ...(battleRoles(s, a).length === 1 && enemies.length ? [{ kind: "RETREAT" as const, cardIds: enemies, sourceCardId: id }] : []));
    },
  },
];
