// Test driver only. Consume the same public seat projection as practice play.
// Give rarely used activations a chance before ordinary strategic priorities.
export function createChallengePolicy(fallback) {
  let turn = -1;
  const tried = new Set();
  return (view, level) => {
    if (view.turnNumber !== turn) {
      turn = view.turnNumber;
      tried.clear();
    }
    const decision = view.pendingDecision;
    if (decision?.kind === "OPTIONAL_EFFECT" && decision.actor === view.viewer) {
      return { type: "ANSWER_DECISION", decisionId: decision.id, cardIds: ["resolve"] };
    }
    if (!decision) {
      for (const action of view.legalActions) {
        if (action.type !== "ACTIVATE_EFFECT") continue;
        for (const effectId of action.effectIds) {
          const key = JSON.stringify([view.viewer, action.sourceCardId, effectId]);
          if (tried.has(key)) continue;
          tried.add(key);
          return { type: action.type, sourceCardId: action.sourceCardId, effectId };
        }
      }
    }
    return fallback(view, level);
  };
}

export function decisionLabel(view) {
  const d = view.pendingDecision;
  if (!d) return;
  return d.continuation?.effectId ?? d.continuation?.effect?.effectId ?? d.kind;
}
