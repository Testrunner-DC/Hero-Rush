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

// Independent checks on *every offered action*, even when the bot would not
// choose it. Read the pre-command board here, never pass it to the policy.
export function assertActionRules(state, view) {
  const seat = view.viewer;
  const own = state.players[seat];
  const { usage } = state;
  const occupied = own.baseCards.length + own.baseCovered.length;
  const actionPhase = state.flow.kind === "ACTION";
  const limit = state.turnNumber === 1 && state.firstPlayer === seat ? 1 : 3;
  if (usage.summonsThisTurn[seat] > limit) throw Error("303.2.a.3.1.2 excess action calls");
  for (const option of view.legalActions) {
    if (option.type === "DEPLOY_BASE" && (!actionPhase || usage.baseDeployedThisTurn
        || occupied >= 6 || !own.hand.includes(option.cardId))) throw Error("303.2.a.3.1.1 illegal deployment");
    if (option.type === "SUMMON_CHARACTER" && actionPhase && usage.summonsThisTurn[seat] >= limit)
      throw Error("303.2.a.3.1.2 excess action call offered");
    if (option.type === "ACTIVATE_EFFECT" && own.baseCovered.includes(option.sourceCardId))
      throw Error("301.21.c face-down effect");
    if (option.type !== "MOVE_BATTLE_BASE") continue;
    const { from, cardId, destinations } = option;
    const roles = from === "base" ? own.baseCards : own.field[from];
    if (!actionPhase || !roles.includes(cardId) || usage.enteredThisTurn.includes(cardId)
        || usage.movedCardIds.includes(cardId) || usage.movementBlockedCardIds.includes(cardId))
      throw Error("303.2.a.3.1.3 illegal move source");
    if (!destinations.length || destinations.some(to => from === "base"
      ? to === "base" || own.field[to].length > 0 : to !== "base" || occupied >= 6))
      throw Error("301.24 / 302.3–6 illegal move destination");
  }
  if (view.pendingDecision?.kind === "SUMMON_PAYMENT") {
    for (const card of view.decisionCards) {
      if (own.baseCovered.includes(card.instanceId) && card.paymentValue !== 1)
        throw Error("301.21.g face-down payment must count as one");
    }
  }
}
