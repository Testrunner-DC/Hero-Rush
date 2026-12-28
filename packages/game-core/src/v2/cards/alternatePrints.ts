import type { EffectDefinitionV2 } from "../effects/registry";
import { eventOf, parseFieldZone, faceUpRoles, hasFeature, openFieldZones, opponentOf } from "../effects/selectors";
import { fieldPlacement, ifSuccessful } from "../effects/combinations";
import { followUp, one } from "../effects/conditionalTargets";
import { conflictsWithUniqueV2 } from "../effects/keywords";
import { field, entry, enemyBattle } from "./bp02/shared";
import { description, level } from "./bp02/firstShared";

// These English prints have different instructions from their same-name originals.
export const alternatePrints: EffectDefinitionV2[] = [
  {
    ...description("EB01-014", "web-resonance", "命运共鸣·回手", ["attachment"], "none", "web-in-retreat-or-void"),
    trigger: "CARD_ATTACHED",
    eventFilter: (_s, _a, id, c) => eventOf(c, "CARD_ATTACHED")?.cardId === id,
    targeting: (s, a) => one([...s.players[a].retreat, ...s.players[a].void].filter(c => hasFeature(s, c, "蛛网")),
      "选择撤退区或虚空区1张蛛网角色回手"),
    buildOperations: (_s, _a, id, ids) => [{ kind: "MOVE_TO_HAND", cardIds: [...ids], sourceCardId: id }],
  },
  {
    ...description("EB01-014", "web-reinforce", "命运共鸣·出击", ["hand"], "prune-five-web", "own-retreat"),
    activation: "action",
    condition: (s, a, id) => openFieldZones(s, a).length > 0 && !conflictsWithUniqueV2(s, a, id),
    targeting: (s, a) => ({ choices: s.players[a].retreat.filter(c => hasFeature(s, c, "蛛网")), min: 5, max: 5, prompt: "裁剪撤退区5张蛛网角色" }),
    buildOperations: (_s, _a, id, ids) => [{ kind: "BANISH", cardIds: [...ids], sourceCardId: id }],
  },
  {
    ...description("EB01-014", "web-reinforce-place", "命运共鸣·进场", ["hand"], "none", "empty-battle"),
    trigger: "CARDS_BANISHED", continuation: true,
    eventFilter: (_s, _a, id, c) => {
      const e = eventOf(c, "CARDS_BANISHED");
      return e?.sourceCardId === id && e.fromRetreatCardIds?.length === 5;
    },
    ...fieldPlacement((_s, _a, id) => [id]),
    buildOperations: (_s, _a, id, [zone]) => [{ kind: "PLACE_FIELD", cardId: id, destination: parseFieldZone(zone), sourceCardId: id }],
  },
  {
    ...description("EB01-014", "web-reinforce-retreat", "命运共鸣·撤退", ["field"], "none", "enemy-field"),
    trigger: "CARD_PLACED_FIELD_BY_EFFECT", continuation: true,
    eventFilter: (_s, _a, id, c) => {
      const e = eventOf(c, "CARD_PLACED_FIELD_BY_EFFECT");
      return e?.cardId === id && e.sourceCardId === id && e.fromZone === "hand";
    },
    targeting: (s, a) => one(faceUpRoles(s, opponentOf(a)), "撤退敌方场上1张角色"),
    buildOperations: (_s, _a, id, ids) => [{ kind: "RETREAT", cardIds: [...ids], sourceCardId: id }],
  },
  {
    ...description("LP01-056", "lasting-arrow", "集束箭", field, "discard-two", "enemy-battle", "permanent"),
    trigger: "CHARACTER_PLACED", eventFilter: entry, allowNoTargets: true,
    condition: (s, a) => !!s.players[a].deck.length,
    targeting: followUp((s, a) => s.players[a].deck.length > 2 ? enemyBattle(s, a) : [], "选择敌方战区1张角色降低战力"),
    buildOperations(s, a, id, [target]) {
      const discard = { kind: "DISCARD_DECK_TOP" as const, count: 2, actor: a, sourceCardId: id };
      if (!target) return [discard];
      const total = s.players[a].deck.slice(0, 2).reduce((n, c) => n + level(s, c), 0);
      return ifSuccessful(discard, { kind: "ADD_MODIFIER", modifier: {
        id: "arrow:" + id + ":" + s.effects.resolvedEffectIds.length, sourceCardId: id, targetCardId: target,
        type: "power", mode: "delta", value: -1000 * total, duration: "permanent",
      } });
    },
  },
];
