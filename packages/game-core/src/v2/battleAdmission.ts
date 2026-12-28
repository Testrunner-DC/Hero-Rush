import type { AttackTargetV2, GameCommandV2, GameStateV2, PlayerIndex } from "./model";
import { attackTargetRuleIssueV2, legalAttackTargetsV2, locateBattleFieldCardV2 } from "./battleTargetRules";
import { promoAttackTargetRestrictionV2 } from "./cards/promoContinuous";
import { commandRejectionV2 } from "./commandPolicy";
import { effectiveValueV2 } from "./effects/effectiveValues";
import { hasKeywordV2 } from "./effects/keywords";

function targetRules(state: GameStateV2) {
  return [
    (id: string) => effectiveValueV2(state, id, "range"),
    (id: string, keyword: "airRaid") => hasKeywordV2(state, id, keyword),
    (id: string, target: AttackTargetV2) => promoAttackTargetRestrictionV2(
      state, id, target, cardId => effectiveValueV2(state, cardId, "level"),
    ),
  ] as const;
}

export function attackIssueV2(state: GameStateV2, actor: PlayerIndex, attackerId: string, target: AttackTargetV2) {
  return attackTargetRuleIssueV2(state, actor, attackerId, target, ...targetRules(state));
}

export function attackTargetsV2(state: GameStateV2, actor: PlayerIndex, attackerId: string) {
  return legalAttackTargetsV2(state, actor, attackerId, ...targetRules(state));
}

export function inspectInterceptV2(
  state: GameStateV2,
  actor: PlayerIndex,
  command: Extract<GameCommandV2, { type: "ACTIVATE_KEYWORD" }>,
) {
  if (state.flow.kind !== "BATTLE_RESPONSE" || !state.battle || state.battle.priorityPlayer !== actor || state.flow.priority !== actor) {
    return commandRejectionV2("WRONG_ACTOR", "当前不由该玩家持有战斗应对优先权");
  }
  if (command.keyword !== "intercept" || !hasKeywordV2(state, command.sourceCardId, "intercept")) {
    return commandRejectionV2("EFFECT_NOT_AVAILABLE", "该角色不具备【拦截】");
  }
  // A character on this player's field is controlled by them even if its owner differs.
  if (!locateBattleFieldCardV2(state.players[actor], command.sourceCardId)) {
    return commandRejectionV2("INVALID_SOURCE", "【拦截】来源必须是己方战区角色");
  }
  if ((state.usage.interceptUsedCardIds ?? []).includes(command.sourceCardId)) {
    return commandRejectionV2("LIMIT_REACHED", "该角色本回合已经使用过【拦截】");
  }
  if (state.battle.target?.kind === "character" && state.battle.target.cardId === command.sourceCardId) {
    return commandRejectionV2("INVALID_TARGET", "当前攻击目标已经是该【拦截】角色");
  }
  const attackerId = state.battle.attackerId;
  if (!attackerId) return commandRejectionV2("INVALID_FLOW", "【拦截】缺少当前攻击者");
  const target: AttackTargetV2 = { kind: "character", cardId: command.sourceCardId };
  const issue = attackIssueV2(state, state.activePlayer, attackerId, target);
  if (issue) return commandRejectionV2(issue.code, issue.message);
  return { ok: true, battle: state.battle, target } as const;
}
