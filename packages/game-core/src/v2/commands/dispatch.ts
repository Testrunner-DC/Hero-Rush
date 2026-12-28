import type { CommandEnvelopeV2, CommandResultV2, GameStateV2 } from "../model";
import { allowedCommandTypesV2 } from "../commandPolicy";

import { rejectV2 } from "./commandResult";
import { chooseOrderV2, executeMulliganCommandV2 } from "./mulligan";
import { cancelSummonPaymentV2 } from "./summon";
import { executeActionCommandV2 } from "./actions";
import { executeBattleCommandV2 } from "./combat";
import { executeDecisionCommandV2 } from "./decisions";
import { cancelEffectTargetsV2, executeEffectCommandV2 } from "./activation";

export function executeCommandV2(state: GameStateV2, envelope: CommandEnvelopeV2): CommandResultV2 {
  if (state.status === "finished") return rejectV2(state, "GAME_FINISHED", "对局已经结束");
  if (envelope.expectedRevision !== state.revision) return rejectV2(state, "STALE_REVISION", "命令基于过期状态");
  if (!allowedCommandTypesV2(state, envelope.actor).includes(envelope.command.type)) {
    if (state.decision && state.decision.actor !== envelope.actor) {
      return rejectV2(state, "NOT_DECISION_ACTOR", "当前不是该选择的回答玩家");
    }
    if (state.decision && envelope.command.type === "CANCEL_EFFECT_TARGETS") {
      return rejectV2(state, "INVALID_FLOW", "当前决策不接受取消效果");
    }
    const priority = state.flow.kind === "BATTLE_RESPONSE" || state.flow.kind === "TURN_RESPONSE"
      ? state.flow.priority
      : state.activePlayer;
    if (state.status === "playing" && priority !== envelope.actor) {
      return rejectV2(state, "WRONG_ACTOR", "当前玩家没有该流程的操作权");
    }
    return rejectV2(state, "INVALID_FLOW", "当前流程不接受该命令");
  }
  if (envelope.command.type === "CHOOSE_ORDER") return chooseOrderV2(state, envelope.actor, envelope.command.order);
  if (envelope.command.type === "SUBMIT_MULLIGAN") return executeMulliganCommandV2(state, envelope);
  if (envelope.command.type === "CANCEL_SUMMON_PAYMENT") return cancelSummonPaymentV2(state, envelope);
  if (envelope.command.type === "CANCEL_EFFECT_TARGETS") return cancelEffectTargetsV2(state, envelope);
  if (envelope.command.type === "ANSWER_DECISION") return executeDecisionCommandV2(state, envelope);
  if (envelope.command.type === "ACTIVATE_EFFECT") return executeEffectCommandV2(state, envelope);
  if (state.flow.kind === "ACTION") return executeActionCommandV2(state, envelope);
  return executeBattleCommandV2(state, envelope);
}
