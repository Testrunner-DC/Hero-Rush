import { otherPlayerV2 } from "../invariants";
import type { CommandEnvelopeV2, CommandResultV2, GameEventV2, GameStateV2, PlayerIndex } from "../model";
import { inspectActivationV2 } from "../effects/activation";
import { queueActivatedEffectV2, resolveEffectQueueV2 } from "../effects/index";

import { rejectV2, successV2 } from "./commandResult";

export function cancelEffectTargetsV2(
  state: GameStateV2,
  envelope: CommandEnvelopeV2,
): CommandResultV2 {
  if (state.status !== "playing" || state.decision?.kind !== "EFFECT_TARGETS"
    || state.decision.continuation.kind !== "RESUME_EFFECT_TARGETS" || envelope.command.type !== "CANCEL_EFFECT_TARGETS") {
    return rejectV2(state, "INVALID_FLOW", "当前没有可取消的效果目标选择");
  }
  const decision = state.decision;
  if (decision.actor !== envelope.actor) return rejectV2(state, "NOT_DECISION_ACTOR", "当前不是该选择的回答玩家");
  if (envelope.command.decisionId !== decision.id) return rejectV2(state, "STALE_DECISION", "选择已过期，请按最新状态重新选择");
  const { sourceCardId, effectId } = state.decision.continuation;
  const cancelledEvent: GameEventV2 = { type: "EFFECT_TARGETS_CANCELLED", actor: envelope.actor, sourceCardId, effectId };
  return successV2({ ...state, revision: state.revision + 1, decision: null }, [cancelledEvent]);
}

export function executeEffectCommandV2(state: GameStateV2, envelope: CommandEnvelopeV2): CommandResultV2 {
  if (envelope.command.type !== "ACTIVATE_EFFECT" || state.status !== "playing" || state.decision) {
    return rejectV2(state, "INVALID_FLOW", "当前不能起动效果");
  }
  const actor = envelope.actor;
  const { sourceCardId, effectId } = envelope.command;
  const admission = inspectActivationV2(state, actor, sourceCardId, effectId);
  if (!admission.ok) return rejectV2(state, admission.code, admission.message);
  const { activationFlow, targeting } = admission;
  if (targeting) {
    const nextState: GameStateV2 = {
      ...state,
      revision: state.revision + 1,
      decision: {
        id: `effect-targets:${actor}:${state.revision + 1}:${sourceCardId}:${effectId}`,
        kind: "EFFECT_TARGETS",
        actor,
        choices: targeting.choices,
        min: targeting.min,
        max: targeting.max,
        prompt: targeting.prompt,
        choiceKind: targeting.choiceKind ?? "card",
        continuation: { kind: "RESUME_EFFECT_TARGETS", sourceCardId, effectId, activationFlow },
      },
    };
    return successV2(nextState, [{
      type: "EFFECT_TARGETS_REQUESTED",
      actor,
      sourceCardId,
      effectId,
      min: targeting.min,
      max: targeting.max,
    }]);
  }
  return resolveActivationV2(state, actor, sourceCardId, effectId, activationFlow);
}

// Targeted and untargeted actions share the same revision and priority transition.
export function resolveActivationV2(
  state: GameStateV2, actor: PlayerIndex, sourceCardId: string, effectId: string,
  activationFlow: "action" | "battle_response" | "turn_response", selected?: string[],
): CommandResultV2 {
  const queued = queueActivatedEffectV2(state, actor, sourceCardId, effectId, selected);
  if (!queued) return rejectV2(state, "EFFECT_NOT_IMPLEMENTED", "效果定义不存在");
  const resolved = resolveEffectQueueV2({ ...queued.state, decision: null });
  let nextState: GameStateV2 = { ...resolved.state, revision: state.revision + 1 };
  if (activationFlow === "battle_response" && nextState.battle) {
    const priority = otherPlayerV2(actor);
    nextState = {
      ...nextState,
      flow: { kind: "BATTLE_RESPONSE", actor: nextState.activePlayer, priority },
      battle: { ...nextState.battle, priorityPlayer: priority, consecutivePasses: 0 },
    };
  }
  if (activationFlow === "turn_response" && nextState.turnResponse) {
    const priority = otherPlayerV2(actor);
    nextState = {
      ...nextState,
      flow: { kind: "TURN_RESPONSE", actor: nextState.activePlayer, priority },
      turnResponse: { ...nextState.turnResponse, priorityPlayer: priority, consecutivePasses: 0 },
    };
  }
  const events: GameEventV2[] = [];
  if (selected) events.push({
    type: "EFFECT_TARGETS_SELECTED", actor, sourceCardId, effectId, targetCardIds: [...selected],
  });
  return successV2(nextState, [...events, queued.event, ...resolved.events]);
}
