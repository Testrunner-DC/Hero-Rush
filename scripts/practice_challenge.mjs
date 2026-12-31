// Test driver only. Consume the same public seat projection as practice play.
// Give rarely used activations a chance before ordinary strategic priorities.
export function createChallengePolicy(fallback, onRepeat) {
  let turn = -1;
  const positions = new Set();
  const tried = new Set();
  return (view, level) => {
    if (view.turnNumber !== turn) {
      turn = view.turnNumber;
      tried.clear();
      positions.clear();
    }
    const decision = view.pendingDecision;
    if (decision?.kind === "OPTIONAL_EFFECT" && decision.actor === view.viewer) {
      // A voluntary exchange can recreate exactly the same public position
      // (two Silks in particular). Exercise the loop, then choose the legal exit.
      const { sourceCardId, effectId } = decision.continuation.effect;
      const key = JSON.stringify([view.viewer,sourceCardId,effectId,view.flow,view.players,view.attachments]);
      if (positions.has(key)) {
        onRepeat?.(effectId);
        return {type:"ANSWER_DECISION",decisionId:decision.id,cardIds:["skip"]};
      }
      positions.add(key);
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
  const mine = view.players[seat], enemy = view.players[1-seat];
  if (enemy.hand.length || enemy.baseCovered.length || enemy.handCount !== state.players[1-seat].hand.length)
    throw Error("301.21 / 302.13 hidden zones");
  if (state.decision && state.decision.actor !== seat && (view.pendingDecision || view.decisionCards.length))
    throw Error("304 leaked foreign choice");
  if (occupied > 6 || Object.values(own.field).some(row => row.length > 1)) throw Error("302.3–6 capacity");
  if (actionPhase && seat !== state.activePlayer && view.legalActions.length) throw Error("303.2.a.3 action ownership");
  const limit = state.turnNumber === 1 && state.firstPlayer === seat ? 1 : 3;
  if (usage.summonsThisTurn[seat] > limit) throw Error("303.2.a.3.1.2 excess action calls");
  for (const option of view.legalActions) {
    if (option.type === "SUMMON_CHARACTER") {
      const card = mine.hand.find(c => c.instanceId === option.cardId);
      if (!card || Boolean(option.requiresPayment) !== (card.effectiveLevel >= 4)) throw Error("301.19 call payment");
      if (!actionPhase) {
        const window = state.flow.kind === "BATTLE_RESPONSE" ? state.battle : state.turnResponse;
        if (!window || window.responseSummoned[seat] || state.flow.priority !== seat)
          throw Error("303.2.a.4–5 response seat or count");
      }
    }
    if (option.type === "DECLARE_ATTACK") {
      const attacker = Object.values(mine.field).flat().find(c => c.instanceId === option.attackerId);
      if (state.turnNumber === 1 || !attacker?.effectiveRange || !option.targets.length)
        throw Error("303.2.a.4 first turn or missing attack target");
      for (const target of option.targets) {
        if (target.kind === "character" && !Object.values(enemy.field).flat().some(c => c.instanceId === target.cardId))
          throw Error("303.2.a.4.3.1 attack outside opposing battle zone");
      }
    }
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
    const reachable = new Set([0]);
    for (const card of view.decisionCards) {
      if (![...own.baseCards,...own.baseCovered,...Object.values(own.field).flat()].includes(card.instanceId))
        throw Error("301.19 non-field payment");
      if (own.baseCovered.includes(card.instanceId) && card.paymentValue !== 1)
        throw Error("301.21.g face-down payment must count as one");
      for (const sum of [...reachable]) reachable.add(sum + card.paymentValue);
    }
    if (!reachable.has(view.pendingDecision.requiredLevel)) throw Error("301.19 exact payment impossible");
  }
}
