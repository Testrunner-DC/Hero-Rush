import type { BattleViewV2 } from "@hero-rush/game-core";
import type { GameCommandV2Message } from "@hero-rush/protocol";

type Decision = NonNullable<BattleViewV2["pendingDecision"]>;
type DecisionView = Pick<BattleViewV2, "matchId" | "revision" | "viewer" | "stateHash" | "pendingDecision" | "decisionCards">;

// Only the recipient's projected data belongs here. A draft is local to one
// decision, not to the surrounding clock, translated prompt or card artwork.
export function decisionDraftKey(view: DecisionView): string {
  const { matchId, revision, viewer, stateHash, pendingDecision: d } = view;
  const board = [matchId, viewer, revision, stateHash];
  if (!d) return JSON.stringify(board);
  const step = d.kind === "EFFECT_TARGETS" ? d.choiceKind
    : d.kind === "SUMMON_PAYMENT" ? d.requiredLevel : null;
  // Deck order is meaningful. Re-delivering a set of targets in a different
  // order must not reorder a player's existing selection.
  const choices = step === "deck_reorder" ? d.choices : [...d.choices].sort();
  const pairs = view.decisionCards.map(card => [
    card.instanceId, card.paymentValue, card.destinationChoices, card.placementOptions, card.partnerChoices, card.costGroup, card.requiredDiscards,
    card.selectableAlone, card.selectionGroup?.id, card.selectionGroup?.required,
  ] as const).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  return JSON.stringify([board, d.actor, d.kind, d.id, step, d.min, d.max, d.continuation, choices, pairs]);
}

// All answer paths preserve the projection's decision id and the player's order.
// Validation of costs, targets and outcomes remains in the authoritative engine.
export function decisionAnswer(decision: Exclude<Decision, { kind: "MULLIGAN" }>, choices: Iterable<string>) {
  return { type: "ANSWER_DECISION" as const, decisionId: decision.id, cardIds: [...choices] };
}

export function canSendDecision(
  view: Pick<BattleViewV2, "viewer" | "pendingDecision" | "availableActions">,
  command: GameCommandV2Message, submitting: boolean,
): boolean {
  const d = view.pendingDecision;
  if (!d || submitting || d.actor !== view.viewer || !view.availableActions.includes(command.type)) return false;
  if (command.type === "SUBMIT_MULLIGAN") return d.kind === "MULLIGAN" && validChoices(d, command.cardIds);
  if (!("decisionId" in command) || command.decisionId !== d.id) return false;
  if (command.type === "CANCEL_EFFECT_TARGETS") return d.kind === "EFFECT_TARGETS";
  if (command.type === "CANCEL_SUMMON_PAYMENT") return d.kind === "SUMMON_PAYMENT";
  if (d.kind === "MULLIGAN") return false;
  const skipped = command.skippedTriggerIds;
  if (skipped && (d.kind !== "ORDER_TRIGGERS" || !skipped.length || new Set(skipped).size !== skipped.length
    || skipped.some(id => !d.continuation.currentEffects.some(e => e.id === id && e.optional)))) return false;
  return validChoices(d, command.cardIds);
}

function validChoices(d: Decision, selected: string[]) {
  return selected.length >= d.min && selected.length <= d.max && new Set(selected).size === selected.length
    && selected.every(id => (d.choices as readonly string[]).includes(id));
}
