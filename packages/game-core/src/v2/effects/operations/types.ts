import type { AtomicOperationKindV2, AtomicOperationV2, GameEventV2, GameStateV2 } from "../../model";

// An atom receives the current state and the start-of-effect state separately.
// Only swap may have to retract its own events after a UNIQUE conflict.
export interface OperationContext {
  input: GameStateV2;
  state: GameStateV2;
  effectSourceCardId?: string;
  events: GameEventV2[];
  eventOffset: number;
  validationIssues: string[];
}

export type OperationsByKind = { [O in AtomicOperationV2 as O["kind"]]: O };
export type OperationHandler<K extends AtomicOperationKindV2> = (
  context: OperationContext, operation: OperationsByKind[K],
) => { state: GameStateV2; operationSucceeded: boolean };

export type OperationHandlers = { [K in AtomicOperationKindV2]: OperationHandler<K> };
