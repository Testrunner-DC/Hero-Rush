import type { AtomicOperationKindV2 } from "../../model";
import type { OperationHandlers, OperationContext, OperationsByKind } from "./types";
import { resourcesOperations } from "./resources";
import { departuresOperations } from "./departures";
import { movementOperations } from "./movement";
import { swapOperations } from "./swap";
import { attachmentsOperations } from "./attachments";
import { modifiersOperations } from "./modifiers";
import { bonusOperations } from "./bonuses";
import { turnRulesOperations } from "./turnRules";

const handlers: OperationHandlers = {
  ...resourcesOperations,
  ...departuresOperations,
  ...movementOperations,
  ...swapOperations,
  ...attachmentsOperations,
  ...modifiersOperations,
  ...turnRulesOperations,
  ...bonusOperations,
};

export function executeAtom<K extends AtomicOperationKindV2>(
  context: OperationContext,
  operation: OperationsByKind[K] & { kind: K },
) {
  return handlers[operation.kind](context, operation);
}
