import { addModifierV2 } from "../rangeLifecycle";

import type { OperationHandlers } from "./types";

export const modifiersOperations = {
  ADD_MODIFIER({ state }, operation) {
    state = addModifierV2(state, operation.modifier);
    return { state, operationSucceeded: true };
  },
  REMOVE_MODIFIER({ state }, operation) {
    state = { ...state, modifiers: state.modifiers.filter((item) => item.id !== operation.modifierId) };
    return { state, operationSucceeded: true };
  },
  GRANT_KEYWORD({ state, events }, operation) {
    state = {
      ...state,
      keywordGrants: [...(state.keywordGrants ?? []).filter((item) => item.id !== operation.grant.id), operation.grant],
    };
    events.push({ type: "KEYWORD_GRANTED", sourceCardId: operation.grant.sourceCardId, targetCardId: operation.grant.targetCardId, keyword: operation.grant.keyword, grantId: operation.grant.id });
    return { state, operationSucceeded: true };
  },
  REMOVE_KEYWORD({ state, events }, operation) {
    let operationSucceeded = true;
    const grant = (state.keywordGrants ?? []).find((item) => item.id === operation.grantId);
    if (grant && grant.keyword !== "unique") {
      state = { ...state, keywordGrants: (state.keywordGrants ?? []).filter((item) => item.id !== operation.grantId) };
      events.push({ type: "KEYWORD_REMOVED", grantId: operation.grantId, keyword: grant.keyword });
    } else operationSucceeded = false;
    return { state, operationSucceeded };
  },
  GRANT_COPIED_EFFECTS({ state, events }, operation) {
    state = { ...state, effectCopies: [...(state.effectCopies ?? []).filter((item) => item.id !== operation.grant.id), operation.grant] };
    events.push({ type: "CARD_EFFECTS_COPIED", sourceCardId: operation.grant.sourceCardId, targetCardId: operation.grant.targetCardId, copiedFromCardId: operation.grant.copiedFromCardId, copiedCardNo: operation.grant.copiedCardNo, grantId: operation.grant.id });
    return { state, operationSucceeded: true };
  },
} satisfies Partial<OperationHandlers>;
