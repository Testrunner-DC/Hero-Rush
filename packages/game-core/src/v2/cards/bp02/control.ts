import type { EffectDefinitionV2 } from "../../effects/registry";
import { conflictsWithUniqueV2 } from "../../effects/keywords";
import { one } from "../../effects/conditionalTargets";
import { eventOf, faceUpRoles, opponentOf } from "../../effects/selectors";
import { effectiveValueV2 } from "../../effects/effectiveValues";
import { field } from "./shared";
import type { GameStateV2, PlayerIndex } from "../../model";

// 301.4, 301.47/48. The player whose field currently holds Sentry is "you".
// Compute the maximum before filtering out untargetable characters.
function levels(s: GameStateV2, a: PlayerIndex) {
  const roles = faceUpRoles(s, a).map(id => ({ id, lv: effectiveValueV2(s, id, "level") }));
  return { roles, total: roles.reduce((sum, card) => sum + card.lv, 0) };
}

export const bp02Control: EffectDefinitionV2[] = [
  {
    cardNo: "BP02-034", effectId: "ghost-attach", label: "潜入敌后", sourceZones: ["hand"],
    activation: "response", ruleRefs: ["301.4", "301.25", "304.2"],
    contract: { cost: "none", target: "either-field-role-lv4-or-less", resolution: "attach-self-from-hand", duration: "instant" },
    targeting: (s, a) => one([...faceUpRoles(s, a), ...faceUpRoles(s, opponentOf(a))]
      .filter(c => effectiveValueV2(s, c, "level") <= 4), "选择任一方场上1张Lv4或以下角色结附"),
    buildOperations: (_s, _a, id, ids) => [{ kind: "ATTACH", cardId: id, hostCardId: ids[0], sourceCardId: id }],
  },
  {
    cardNo: "BP02-041", effectId: "void-infiltration", label: "虚无", sourceZones: ["hand"],
    activation: "response", ruleRefs: ["301.4", "304.2", "305.6"],
    contract: { cost: "none", target: "this-card", resolution: "place-in-enemy-base", duration: "instant" },
    condition(s, a, id) {
      const enemy = opponentOf(a);
      const base = s.players[enemy];
      return !base.baseCovered.length && base.baseCards.length < 6 && !conflictsWithUniqueV2(s, enemy, id);
    },
    buildOperations: (_s, a, id) => [{ kind: "MOVE_TO_BASE", cardId: id, controller: opponentOf(a), face: "up", sourceCardId: id }],
  },
  {
    cardNo: "BP02-041", effectId: "void-judgment", label: "虚无·裁剪", sourceZones: field,
    trigger: "TURN_STARTED", targetingActor: "opponent", ruleRefs: ["301.4", "301.17", "301.47", "301.48", "304.1"],
    contract: { cost: "none", target: "opponent-chooses-highest-own-lv", resolution: "prune-one", duration: "instant" },
    eventFilter: (_s, a, _id, ctx) => eventOf(ctx, "TURN_STARTED")?.actor === opponentOf(a),
    targeting(s, a) {
      const { total, roles } = levels(s, a);
      const max = Math.max(...roles.map(c => c.lv));
      return one(total > levels(s, opponentOf(a)).total ? roles.filter(c => c.lv === max).map(c => c.id) : [],
        "选择敌方场上1张Lv最高的角色裁剪");
    },
    buildOperations: (_s, _a, id, ids) => [{ kind: "BANISH", cardIds: [ids[0]], sourceCardId: id }],
  },
];
