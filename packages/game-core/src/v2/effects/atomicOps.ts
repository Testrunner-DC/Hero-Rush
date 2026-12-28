import { requestValueOrderV2 } from "./valueOrder";
import { settleValueTransitionV2 } from "./valueLifecycle";
import { uniqueConflict, conflictsWithUniqueV2 } from "./keywords";
import type { AtomicOperationV2, AtomicOperationKindV2, CardInstanceIdV2, GameEventV2, GameStateV2 } from "../model";

import { executeAtom } from "./operations/dispatch";
import { filterCharacterEffectImmuneTargetsV2, validateAtomicOperationV2 } from "./operations/validation";
import { applyStateBasedActionsV2, valueChangeEventsV2 } from "./operations/stateChecks";

export { validateAtomicOperationV2, validateAtomicOperationsV2 } from "./operations/validation";
export { retreatCardsV2 } from "./operations/zones";
export { applyStateBasedActionsV2, applyVictoryConditionsV2, expireTurnEffectsV2, detectValueChangeEventsV2 } from "./operations/stateChecks";
export { refreshValueSourcesV2 } from "./valueLifecycle";
export { ATOMIC_OPERATION_CATALOG_V2, type AtomicOperationDescriptorV2 } from "./operationCatalog";

export interface AtomicExecutionTraceV2 {
  index: number;
  kind: AtomicOperationKindV2;
  validationIssues: string[];
  emittedEvents: GameEventV2["type"][];
  gameFinished: boolean;
  succeeded: boolean;
  /** Some requested cards were immune. The remaining operation ran, but cannot pay a full cost. */
  partial?: boolean;
}

function operationSourceCardIdV2(operation: AtomicOperationV2): string | null {
  if (operation.kind === "ADD_MODIFIER") return operation.modifier.sourceCardId;
  if (operation.kind === "GRANT_KEYWORD") return operation.grant.sourceCardId;
  if ("sourceCardId" in operation && operation.sourceCardId) return operation.sourceCardId;
  if ("cardId" in operation) return operation.cardId;
  return null;
}

export function applyAtomicOperationsV2(
  input: GameStateV2,
  operations: readonly AtomicOperationV2[],
  effectSourceCardId?: CardInstanceIdV2,
  progress?: { previousSucceeded: boolean },
): { state: GameStateV2; events: GameEventV2[]; trace: AtomicExecutionTraceV2[] } {
  let state = input;
  const events: GameEventV2[] = [];
  const trace: AtomicExecutionTraceV2[] = [];
  let previousSucceeded = progress?.previousSucceeded ?? true;
  for (const [index, requestedOperation] of operations.entries()) {
    const eventOffset = events.length;
    if (requestedOperation.requiresPreviousSuccess && !previousSucceeded) {
      trace.push({ index, kind: requestedOperation.kind, validationIssues: ["前段未完整成功，依照『如此做后』不处理本原子"], emittedEvents: [], gameFinished: state.status === "finished", succeeded: false });
      previousSucceeded = false;
      continue;
    }
    const operation = filterCharacterEffectImmuneTargetsV2(state, requestedOperation, effectSourceCardId);
    if (!operation) {
      trace.push({ index, kind: requestedOperation.kind, validationIssues: ["目标免疫该角色卡效果"], emittedEvents: [], gameFinished: state.status === "finished", succeeded: false });
      previousSucceeded = false;
      continue;
    }
    const validationIssues = validateAtomicOperationV2(state, operation);
    // Check the board at this step. An earlier operation in the same batch
    // may have removed the conflicting card or introduced a new one.
    if (!validationIssues.length && (operation.kind === "PLACE_FIELD"
      || (operation.kind === "MOVE_TO_BASE" && operation.face === "up"))) {
      const controller = operation.controller ?? state.cards[operation.cardId].owner;
      if (conflictsWithUniqueV2(state, controller, operation.cardId)) validationIssues.push(uniqueConflict);
    }
    if (validationIssues.length > 0) {
      trace.push({ index, kind: operation.kind, validationIssues, emittedEvents: [], gameFinished: state.status === "finished", succeeded: false });
      previousSucceeded = false;
      continue;
    }
    const valuesBefore = state;
    // 301.40.b–d: keep the display delta, but only a new ± is a gain/loss trigger.
    const adjustmentOnly = operation.kind === "REMOVE_MODIFIER" || operation.kind === "SWAP_POSITIONS"
      || (operation.kind === "ADD_MODIFIER" && (operation.modifier.mode === "replace"
        || state.modifiers.some(m => m.id === operation.modifier.id)));
    const applied = executeAtom({ input, state, events, eventOffset, validationIssues, effectSourceCardId }, operation);
    const { operationSucceeded } = applied;
    state = applied.state;
    // Resolve every unprotected member of a group, but a partial payment
    // cannot unlock an "If you do" clause.
    const partial = "cardIds" in requestedOperation && "cardIds" in operation
      && requestedOperation.cardIds.length !== operation.cardIds.length;
    if (operationSucceeded) {
      // Swaps transfer the whole field state, including received modifiers.
      if (operation.kind !== "SWAP_POSITIONS") state = settleValueTransitionV2(valuesBefore, state);
      events.push(...valueChangeEventsV2(valuesBefore, state, operationSourceCardIdV2(operation), adjustmentOnly));
    }
    // Only the effect queue owns a continuation. Stop before the next atom
    // can observe a provisional replacement or move its target away.
    if (progress && operationSucceeded && valuesBefore.valueOrders !== state.valueOrders) {
      const request = requestValueOrderV2(valuesBefore, state, events.slice(eventOffset));
      if (request) {
        state = request.state;
        events.splice(eventOffset, events.length - eventOffset, ...request.events);
      }
    }
    // A provisional zero must not cause a retreat before the controller chooses.
    if (!state.valueOrdering) {
      const checked = applyStateBasedActionsV2(state, operationSourceCardIdV2(operation),
        operation.kind === "ADD_MODIFIER" && operation.modifier.type === "power" ? operation.modifier.targetCardId : undefined);
      state = checked.state;
      events.push(...checked.events);
    }
    trace.push({
      index,
      kind: operation.kind,
      validationIssues,
      emittedEvents: events.slice(eventOffset).map((event) => event.type),
      gameFinished: state.status === "finished",
      succeeded: operationSucceeded,
      ...(partial && operationSucceeded ? { partial: true } : {}),
    });
    previousSucceeded = operationSucceeded && !partial;
    if (state.status === "finished" || state.valueOrdering) break;
  }
  return { state, events, trace };
}
