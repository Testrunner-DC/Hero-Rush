import type { BattleBaseLocationV2, BattleViewV2 } from "@hero-rush/game-core";
import { battleDistanceV2 } from "@hero-rush/game-core/client";
import type { BoardHit } from "./battleAim";
import { boardInteraction } from "./boardInteractionV2";
import { cardPlacement } from "./cardPlacementV2";
import { decisionDestinations } from "./decisionPresentationV2";
import { companionChoices } from "./selectionFeedbackV2";

export type DragHit = BoardHit & { breach?: boolean };
type Interaction = ReturnType<typeof boardInteraction>;

// Dragging proposes an intent only. All selection and submission paths are
// shared with the corresponding buttons (including payment and cancellation).
export function dragMode(view: BattleViewV2, board: Interaction, id: string) {
  const d = view.pendingDecision;
  if (view.status !== "playing") return;
  if (d) {
    if (d.actor !== view.viewer || !view.availableActions.includes("ANSWER_DECISION")) return;
    if (d.kind === "SUMMON_PAYMENT" && board.selectable.has(id)) return "pay";
    if (d.kind === "EFFECT_TARGETS") {
      const source = d.continuation.kind === "RESUME_EFFECT_TARGETS" ? d.continuation.sourceCardId : d.continuation.effect.sourceCardId;
      if (source === id) return "aim";
      if (board.selectable.has(id) && decisionDestinations(view, new Set([id])).length) return "place";
    }
    return;
  }
  if (view.flow.kind === "BATTLE_FLANK_CHOICE" && board.selectable.has(id)) return "flank";
  if (board.attackAction?.attackerId === id) return "attack";
  if (board.adjustingBattleLayout && board.selectable.has(id)) return "swap";
  if (board.legalSourceIds.has(id) && view.legalActions.some(a => "cardId" in a && a.cardId === id)) return "play";
}
export type DragMode = NonNullable<ReturnType<typeof dragMode>>;
export function dropIntent(view: BattleViewV2, board: Interaction, mode: DragMode, id: string,
  hit: DragHit | null, selected: ReadonlySet<string>, pay: boolean) {
  if (mode === "pay") return pay && !selected.has(id) ? { kind: "card" as const, id } : null;
  if (!hit) return null;
  const { zone, cardId } = hit;
  if (mode === "attack") {
    if (hit.seat === view.viewer) return null;
    if (cardId && board.attackTargetCardIds.has(cardId)) return { kind: "card" as const, id: cardId };
    if (hit.breach && zone && zone !== "base" && board.breach(zone)) return { kind: "breach" as const, zone };
    return null;
  }
  if (mode === "flank" && view.flow.kind === "BATTLE_FLANK_CHOICE" && zone && zone !== "base" && hit.seat !== view.viewer) {
    const flank = view.flow.choices.find(lane => view.players[view.viewer].field[lane].some(card => card.instanceId === id));
    const attacker = flank && view.players[view.viewer].field[flank].find(card => card.instanceId === id);
    if (!flank || !attacker || battleDistanceV2(view.viewer, flank, hit.seat, zone) > attacker.effectiveRange) return null;
    const defender = view.players[hit.seat].field[zone][0];
    if (defender && cardId === defender.instanceId) return { kind: "flank" as const, flank, target: { kind: "character" as const, cardId } };
    if (!cardId && (!defender || (hit.breach && attacker.keywords.includes("airRaid")))) {
      return { kind: "flank" as const, flank, target: { kind: "breach" as const, zone } };
    }
    return null;
  }
  if (mode === "aim" && cardId && board.selectable.has(cardId)) {
    const allowed = companionChoices(view, selected);
    if (cardId === id || selected.has(cardId) || (allowed && !allowed.has(cardId))) return null;
    return { kind: "card" as const, id: cardId };
  }
  if (!zone || hit.seat !== view.viewer) return null;
  if (mode === "swap") return zone !== "base" && cardId !== id ? { kind: "zone" as const, zone } : null;
  if (mode === "place" || mode === "aim") {
    return decisionDestinations(view, selected).includes(zone) ? { kind: "zone" as const, zone } : null;
  }
  const placement = cardPlacement(view, id, id);
  if (placement.summon?.requiresPayment && placement.summon.destinations.includes(zone)) {
    return { kind: "reserve" as const, zone, choose: zone === "base" && !!placement.deploy };
  }
  return placement.resolve(zone) ? { kind: "zone" as const, zone } : null;
}

export type DropIntent = NonNullable<ReturnType<typeof dropIntent>>;
export function paidBaseChoice(cardId: string, zone: BattleBaseLocationV2) {
  return { call: { type: "SUMMON_CHARACTER" as const, cardId, destination: zone },
    deploy: { type: "DEPLOY_BASE" as const, cardId } };
}
