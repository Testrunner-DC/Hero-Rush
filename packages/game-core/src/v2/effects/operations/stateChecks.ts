import { requestValueOrderV2 } from "../valueOrder";
import { otherPlayerV2 } from "../../invariants";
import { replacementChangedV2, refreshValueSourcesV2, settleValueTransitionV2 } from "../valueLifecycle";
import { effectiveValueV2 } from "../effectiveValues";
import { retreatClosureCardIdsV2 } from "../attachmentClosure";
import type { GameEventV2, GameStateV2 } from "../../model";

import { followedAttachmentCardIdsV2, retreatControllers, retreatCardsV2 } from "./zones";

function faceUpCardIdsV2(state: GameStateV2): string[] {
  const cards = state.players.flatMap(player => [...player.baseCards, ...Object.values(player.field).flat()]);
  return [...new Set([...cards, ...Object.values(state.attachments).flat()])];
}

function valueSnapshotV2(state: GameStateV2): Map<string, { power: number; range: number }> {
  return new Map(faceUpCardIdsV2(state).map((id) => [id, {
    power: effectiveValueV2(state, id, "power"),
    range: effectiveValueV2(state, id, "range"),
  }]));
}

export function valueChangeEventsV2(previousState: GameStateV2, state: GameStateV2, sourceCardId: string | null, adjustmentOnly = false): GameEventV2[] {
  const before = valueSnapshotV2(previousState);
  const after = valueSnapshotV2(state);
  const events: GameEventV2[] = [];
  for (const [targetCardId, previous] of before) {
    const current = after.get(targetCardId);
    if (!current) continue;
    const source = sourceCardId ?? targetCardId;
    if (current.power !== previous.power) {
      const only = adjustmentOnly || (previousState.modifiers !== state.modifiers
        && replacementChangedV2(previousState, state, targetCardId, "power"));
      events.push({ type: "CARD_VALUE_CHANGED", ...(only ? { adjustmentOnly: true as const } : {}),
        sourceCardId: source, targetCardId, valueType: "power", delta: current.power - previous.power });
    }
    if (current.range !== previous.range) {
      const only = adjustmentOnly || replacementChangedV2(previousState, state, targetCardId, "range");
      events.push({ type: "CARD_VALUE_CHANGED", ...(only ? { adjustmentOnly: true as const } : {}),
        sourceCardId: source, targetCardId, valueType: "range", delta: current.range - previous.range });
    }
  }
  return events;
}

/** Detects continuous/replacement value changes caused by non-atomic rules transitions. */
export function detectValueChangeEventsV2(before: GameStateV2, after: GameStateV2, sourceCardId: string | null = null): GameEventV2[] {
  return valueChangeEventsV2(before, after, sourceCardId);
}

/** 303.2.a.6.1.2.1 also applies to new turn effects created during expiry. */
export function expireTurnEffectsV2(input: GameStateV2, allowOrdering = false): { state: GameStateV2; events: GameEventV2[] } {
  const modifiers = input.modifiers.filter(modifier => modifier.duration !== "turn");
  const keywordGrants = (input.keywordGrants ?? []).filter(grant => grant.duration !== "turn");
  const effectCopies = (input.effectCopies ?? []).filter(copy => copy.duration !== "turn");
  if (modifiers.length === input.modifiers.length && keywordGrants.length === input.keywordGrants?.length
    && effectCopies.length === input.effectCopies?.length && !input.usage.suppressedCardIds?.length
    && !input.usage.lossBonuses && !input.usage.lostIntercept && !input.usage.extraAttacks && !input.usage.activationCredits) return applyStateBasedActionsV2(input);
  const { suppressedCardIds: _expiredSuppression, lossBonuses: _loss, lostIntercept: _lost, extraAttacks: _attacks, activationCredits: _credits, ...usage } = input.usage;
  const expired = settleValueTransitionV2(input, { ...input, modifiers, keywordGrants, effectCopies, usage });
  const changes = valueChangeEventsV2(input, expired, null, true);
  if (allowOrdering) {
    const pending = requestValueOrderV2(input, expired, changes);
    if (pending) return pending;
  }
  const checked = applyStateBasedActionsV2(expired);
  return { state: checked.state, events: [...changes, ...checked.events] };
}

function dropAbsentSources(state: GameStateV2): GameStateV2 {
  const grants = state.keywordGrants ?? [];
  if (!state.modifiers.some(m => m.duration === "while_source_present")
    && !grants.some(g => g.duration === "while_source_present")) return state;
  const present = new Set(faceUpCardIdsV2(state));
  const modifiers = state.modifiers.filter(m => m.duration !== "while_source_present" || present.has(m.sourceCardId));
  const keywordGrants = grants.filter(g => g.duration !== "while_source_present" || present.has(g.sourceCardId));
  return modifiers.length === state.modifiers.length && keywordGrants.length === grants.length
    ? state : { ...state, modifiers, keywordGrants };
}

export function applyStateBasedActionsV2(
  input: GameStateV2,
  sourceCardId: string | null = null,
  powerTargetId?: string,
): { state: GameStateV2; events: GameEventV2[] } {
  if (input.status === "finished") return { state: input, events: [] };
  let state = refreshValueSourcesV2(dropAbsentSources(input));
  const events: GameEventV2[] = [];
  if (state !== input) events.push(...detectValueChangeEventsV2(input, state, sourceCardId));
  // Each pass removes a nonempty group simultaneously. Losing its continuous
  // support can cause another group to reach zero before anyone can act.
  while (state.status === "playing") {
    const zeroPower = state.players.flatMap(player => [...player.baseCards, ...Object.values(player.field).flat()])
      .filter(id => effectiveValueV2(state, id, "power") === 0);
    if (!zeroPower.length) break;
    const before = state;
    const retreated = retreatClosureCardIdsV2(state, zeroPower);
    const followedAttachmentCardIds = followedAttachmentCardIdsV2(state, zeroPower);
    state = refreshValueSourcesV2(settleValueTransitionV2(before, dropAbsentSources(retreatCardsV2(state, zeroPower))));
    const directTargetId = powerTargetId && zeroPower.includes(powerTargetId) ? powerTargetId : undefined;
    events.push({ type: "CARDS_RETREATED", cardIds: retreated, reason: "state", fromFieldCardIds: zeroPower, fromFieldLevels: Object.fromEntries(zeroPower.map(id => [id, effectiveValueV2(before, id, "level")])), ...retreatControllers(before, zeroPower),
      ...(directTargetId ? { directTargetId } : {}), ...(followedAttachmentCardIds.length ? { followedAttachmentCardIds } : {}), ...(sourceCardId ? { sourceCardId } : {}) });
    events.push({ type: "STATE_BASED_RETREAT", cardIds: retreated });
    events.push(...detectValueChangeEventsV2(before, state, sourceCardId));
  }
  return applyVictoryConditionsV2(state, events);
}

/** Draws can finish a game without needing a full scan of battlefield modifiers. */
export function applyVictoryConditionsV2(
  state: GameStateV2,
  events: GameEventV2[],
): { state: GameStateV2; events: GameEventV2[] } {
  if (state.status !== "playing") return { state, events };
  for (const seat of [0, 1] as const) {
    const player = state.players[seat];
    const reason = player.timeline.length >= 9 ? "timeline" : player.deck.length === 0 ? "deck_empty" : null;
    if (!reason) continue;
    const winner = reason === "timeline" ? seat : otherPlayerV2(seat);
    return {
      state: {
        ...state,
        status: "finished",
        flow: { kind: "FINISHED", actor: winner },
        battle: null,
        turnResponse: null,
        decision: null,
        winner,
      },
      events: [...events, { type: "GAME_WON", winner, reason }],
    };
  }
  return { state, events };
}
