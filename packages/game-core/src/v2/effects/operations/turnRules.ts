import type { OperationHandlers } from "./types";

export const turnRulesOperations = {
  MARK_EFFECT_USED({ state, events }, operation) {
    const suppression = operation.suppressSelf
      ? { suppressedCardIds: [...new Set([...(state.usage.suppressedCardIds ?? []), operation.suppressSelf])] }
      : {};
    state = { ...state, usage: { ...state.usage, ...suppression,
      effectUseKeysThisTurn: [...new Set([...state.usage.effectUseKeysThisTurn, operation.key])] } };
    events.push({ type: "EFFECT_USE_MARKED", key: operation.key });
    return { state, operationSucceeded: true };
  },
  FORBID_SUMMON_PAYMENT({ state, events }, operation) {
    state = { ...state, usage: { ...state.usage, summonPaymentBlockedCardIds: [...new Set([...(state.usage.summonPaymentBlockedCardIds ?? []), operation.cardId])] } };
    events.push({ type: "SUMMON_PAYMENT_FORBIDDEN", cardId: operation.cardId });
    return { state, operationSucceeded: true };
  },
  FORBID_HIGH_LEVEL_SUMMON_PAYMENT({ state, events }, operation) {
    const blocked: [number | null, number | null] = [...state.usage.minimumSummonPaymentLevelBlockedThisTurn];
    blocked[operation.actor] = blocked[operation.actor] === null ? operation.minimumLevel : Math.min(blocked[operation.actor]!, operation.minimumLevel);
    state = { ...state, usage: { ...state.usage, minimumSummonPaymentLevelBlockedThisTurn: blocked } };
    events.push({ type: "HIGH_LEVEL_SUMMON_PAYMENT_FORBIDDEN", actor: operation.actor, minimumLevel: operation.minimumLevel });
    return { state, operationSucceeded: true };
  },
  FORBID_MOVE({ state, events }, operation) {
    state = { ...state, usage: { ...state.usage, movementBlockedCardIds: [...new Set([...(state.usage.movementBlockedCardIds ?? []), operation.cardId])] } };
    events.push({ type: "CARD_MOVE_FORBIDDEN", cardId: operation.cardId, ...(operation.sourceCardId ? { sourceCardId: operation.sourceCardId } : {}) });
    return { state, operationSucceeded: true };
  },
  GRANT_ADDITIONAL_CHARACTER_ATTACK({ state, events }, operation) {
    state = { ...state, usage: { ...state.usage, characterOnlyAdditionalAttackCardIds: [...new Set([...(state.usage.characterOnlyAdditionalAttackCardIds ?? []), operation.cardId])] } };
    events.push({ type: "ADDITIONAL_CHARACTER_ATTACK_GRANTED", cardId: operation.cardId });
    return { state, operationSucceeded: true };
  },
  REDIRECT_ATTACK_TARGET({ state, events }, operation) {
    let operationSucceeded = true;
    const attackerId = state.battle?.attackerId;
    const previousTarget = state.battle?.target;
    if (!attackerId || !previousTarget) operationSucceeded = false;
    else {
      state = {
        ...state,
        battle: { ...state.battle!, target: operation.target, consecutivePasses: 0 },
        usage: operation.target.kind === "character"
          ? { ...state.usage, attackedTargetCardIdsThisTurn: [...(state.usage.attackedTargetCardIdsThisTurn ?? []), operation.target.cardId] }
          : state.usage,
      };
      events.push({ type: "ATTACK_TARGET_REDIRECTED", sourceCardId: operation.sourceCardId, attackerId, previousTarget, target: operation.target });
    }
    return { state, operationSucceeded };
  },
  SKIP_BATTLE_PHASE({ state, events }, operation) {
    state = { ...state, usage: { ...state.usage, battlePhaseSkippedThisTurn: true } };
    events.push({ type: "BATTLE_PHASE_SKIP_MARKED", actor: operation.actor, sourceCardId: operation.sourceCardId });
    return { state, operationSucceeded: true };
  },
  FORBID_ATTACK({ state, events }, operation) {
    state = { ...state, usage: { ...state.usage, attackBlockedCardIds: [...new Set([...(state.usage.attackBlockedCardIds ?? []), operation.cardId])] } };
    events.push({ type: "CARD_ATTACK_FORBIDDEN", cardId: operation.cardId, ...(operation.sourceCardId ? { sourceCardId: operation.sourceCardId } : {}) });
    return { state, operationSucceeded: true };
  },
} satisfies Partial<OperationHandlers>;
