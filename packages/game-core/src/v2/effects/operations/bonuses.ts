import type { OperationHandlers } from "./types";
import { getEffectForCardInstanceV2, implementedEffectIdsForCardInstanceV2 } from "../registry";
import { useKey } from "../selectors";
import type { GameStateV2 } from "../../model";

// An additional activation first reopens an already used slot. Otherwise
// the credit absorbs the next use of that effect, including a numbered slot.
export function recordUse(state: GameStateV2, key: string) {
  const { activationCredits = [], effectUseKeysThisTurn } = state.usage;
  const index = activationCredits.findIndex(k => key === k || key.startsWith(k + ":"));
  if (index === -1) return { effectUseKeysThisTurn: [...new Set([...effectUseKeysThisTurn, key])] };
  return { activationCredits: activationCredits.filter((_, i) => i !== index) };
}

export const bonusOperations = {
  GRANT_ACTIVATION({ state }, { cardId, effectId }) {
    const used = [...state.usage.effectUseKeysThisTurn];
    const credits = [...(state.usage.activationCredits ?? [])];
    const effects = implementedEffectIdsForCardInstanceV2(state, cardId).filter(id =>
      (!effectId || id === effectId) && getEffectForCardInstanceV2(state, cardId, id)?.activation === "action");
    if (!effects.length) return { state, operationSucceeded: false };
    for (const id of effects) {
      const key = useKey(cardId, id);
      const index = used.reduce((last, item, i) => item === key || item.startsWith(key + ":") ? i : last, -1);
      if (index < 0) credits.push(key);
      else used.splice(index, 1);
    }
    return { state: { ...state, usage: { ...state.usage, effectUseKeysThisTurn: used, activationCredits: credits } }, operationSucceeded: true };
  },
  GRANT_EXTRA_ATTACK({ state }, { cardId }) {
    const extraAttacks = [...(state.usage.extraAttacks ?? []), cardId];
    return { state: { ...state, usage: { ...state.usage, extraAttacks } }, operationSucceeded: true };
  },
  LOSE_KEYWORD({ state }, { cardId }) {
    const lostIntercept = [...new Set([...(state.usage.lostIntercept ?? []), cardId])];
    return { state: { ...state, usage: { ...state.usage, lostIntercept } }, operationSucceeded: true };
  },
  AMPLIFY_POWER_LOSS({ state }, { cardId, amount }) {
    const lossBonuses = [...(state.usage.lossBonuses ?? []), { targetCardId: cardId, amount }];
    return { state: { ...state, usage: { ...state.usage, lossBonuses } }, operationSucceeded: true };
  },
} satisfies Partial<OperationHandlers>;
