import { battleTargetInvalidV2, finishBattleResponseV2 } from "./commands/combat";
import { cardHasEffectIdentityV2 } from "./effects/copying";
import { isCardEffectSuppressedV2 } from "./effects/suppression";
import { requestValueOrderV2 } from "./effects/valueOrder";
import type { CommandEnvelopeV2, CommandResultV2, GameEventV2, GameStateV2 } from "./model";
import { collectTriggeredEffectsV2, detectValueChangeEventsV2, prepareTriggerResolutionV2 } from "./effects/index";

import { rejectTriggerLoopV2, successV2 } from "./commands/commandResult";
import { advanceAutomaticFlowV2 } from "./commands/automaticFlow";
import { executeCommandV2 } from "./commands/dispatch";

export { battleDistanceV2 } from "./battleTargetRules";
export { advanceAutomaticFlowV2, executeCommandV2 };

/**
 * 权威入口：执行玩家命令，并在同一原子结果内完成无需玩家选择的流程。
 * 服务端持久化与 journal 重放必须共用此入口，避免停在仅供内核观察的 TURN_START。
 */
export function executeAuthoritativeCommandV2(
  state: GameStateV2,
  envelope: CommandEnvelopeV2,
): CommandResultV2 {
  const commandResult = executeCommandV2(state, envelope);
  return settleCommandV2(state, commandResult, envelope.command.type);
}

export function settleCommandV2(state: GameStateV2, commandResult: CommandResultV2, type: CommandEnvelopeV2["command"]["type"] | "GM"): CommandResultV2 {
  if (!commandResult.ok) return commandResult;

  let nextState = commandResult.state;
  const initialValueEvents = state.valueOrdering || nextState.valueOrdering || commandResult.events.some((event) => event.type === "CARD_VALUE_CHANGED")
    ? []
    : detectValueChangeEventsV2(state, nextState);
  const events: GameEventV2[] = [...commandResult.events, ...initialValueEvents];
  // A resumed trigger chain has already dispatched each effect's events.
  // Its first event records the player's answer, external to the chain.
  const resume = state.decision?.continuation.kind;
  const resumedTriggers = type === "ANSWER_DECISION" && (
    resume === "RESUME_TRIGGER_ORDER" || resume === "RESUME_TRIGGER_EFFECT_TARGETS" || resume === "RESUME_OPTIONAL_EFFECT"
  );
  let newEvents = resumedTriggers ? [...commandResult.events.slice(0, 1), ...initialValueEvents] : [...events];
  if (state.valueOrdering) {
    if (state.valueOrdering.resume?.trigger) newEvents = [];
    else if (!nextState.valueOrdering) newEvents = [...state.valueOrdering.events, ...events];
  } else if (!resumedTriggers && (type === "MOVE_BATTLE_BASE" ||
      type === "SUBMIT_BATTLE_LAYOUT" || type === "SUMMON_CHARACTER" ||
      state.decision?.kind === "SUMMON_PAYMENT" || state.decision?.kind === "SUMMON_DESTINATION")) {
    const requested = requestValueOrderV2(state, nextState, events);
    if (requested) return successV2(requested.state, requested.events);
  }
  const automaticFlows = new Set([
    "TURN_START",
    "BATTLE_START",
    "BATTLE_NEXT",
    "TURN_RESPONSE_START",
    "END_TRIGGER",
    "END_EXPIRE",
    "END_DISCARD",
    "TURN_SWITCH",
  ]);
  for (let step = 0; step < 128; step += 1) {
    if (nextState.status !== "playing" || nextState.decision) return successV2(nextState, events);

    const candidates = collectTriggeredEffectsV2(nextState, newEvents);
    if (candidates.length > 0) {
      const prepared = prepareTriggerResolutionV2(nextState, candidates);
      if (prepared.limitExceeded) return rejectTriggerLoopV2(state);
      nextState = prepared.state;
      newEvents = [];
      events.push(...prepared.events);
      continue;
    }

    // 303.2.a.4.3.1–2: wait for all pending triggers and choices, then
    // recheck the battle before offering either player a response.
    const attacker = nextState.battle?.attackerId;
    const closeResponse = nextState.flow.kind === "BATTLE_RESPONSE" && (battleTargetInvalidV2(nextState)
      || (attacker && cardHasEffectIdentityV2(nextState, attacker, "BP02-048") && !isCardEffectSuppressedV2(nextState, attacker)));
    if (closeResponse || automaticFlows.has(nextState.flow.kind)) {
      const beforeAutomatic = nextState;
      const automaticResult = closeResponse ? finishBattleResponseV2(nextState) : advanceAutomaticFlowV2(nextState);
      if (!automaticResult.ok) return automaticResult;
      nextState = automaticResult.state;
      const automaticValueEvents = beforeAutomatic.flow.kind === "END_EXPIRE" || beforeAutomatic.flow.kind === "END_DISCARD"
        || automaticResult.events.some((event) => event.type === "CARD_VALUE_CHANGED")
        ? []
        : detectValueChangeEventsV2(beforeAutomatic, nextState);
      newEvents = [...automaticResult.events, ...automaticValueEvents];
      events.push(...newEvents);
      continue;
    }
    return successV2(nextState, events);
  }
  return rejectTriggerLoopV2(state);
}
