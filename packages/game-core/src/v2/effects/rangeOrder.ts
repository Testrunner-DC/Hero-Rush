import { newRangeReplacementsV2, replacementOrderV2, traceRangeV2 } from "./rangeLifecycle";
import type { GameEventV2, GameStateV2, PlayerIndex, RangeOrderGroupV2 } from "../model";
import { effectiveValueV2 } from "./effectiveValues";
import { fieldZones } from "./selectors";

// Only compare the two sides of a single rules action. A chain of effects
// may span several independent timings and must not be batched by command.
export function requestRangeOrderV2(before: GameStateV2, state: GameStateV2, events: GameEventV2[]) {
  if (state.status !== "playing" || state.decision || before.rangeOrders === state.rangeOrders) return null;

  const groups: RangeOrderGroupV2[] = [];
  for (const actor of [state.activePlayer, 1 - state.activePlayer] as PlayerIndex[]) {
    const roles = fieldZones.flatMap(zone => state.players[actor].field[zone]);
    const old = before.players[actor];
    for (const targetCardId of roles) {
      const current = traceRangeV2(state, targetCardId);
      if (current.replacements.length < 2) continue;
      const wasOnField = old.baseCards.includes(targetCardId) || fieldZones.some(z => old.field[z].includes(targetCardId));
      const { fresh } = newRangeReplacementsV2(before, targetCardId, current);
      if (fresh.length < 2) continue;
      const currentEffects = fresh.map(({ sourceCardId, value }, i) => ({ id: "auto:" + i, sourceCardId, value }));
      groups.push({
        decision: {
          id: "range:" + state.revision + ":" + groups.length,
          kind: "ORDER_CONTINUOUS", actor, choices: currentEffects.map(item => item.id),
          min: fresh.length, max: fresh.length, prompt: "常驻效果顺序",
          continuation: { kind: "RESUME_CONTINUOUS_ORDER", targetCardId, currentEffects },
        },
        sources: fresh.map(item => item.key), paused: current.additions,
        previousRange: wasOnField ? effectiveValueV2(before, targetCardId, "range") : null,
      });
    }
  }
  if (!groups.length) return null;
  // Never publish a transient R or collect placement triggers twice.
  const visible = events.filter(e => e.type !== "CARD_VALUE_CHANGED" || e.valueType !== "range"
    || !groups.some(g => g.decision.continuation.targetCardId === e.targetCardId));
  return { state: { ...state, decision: groups[0].decision, rangeOrdering: { groups, events: visible } }, events: visible };
}

export function applyRangeOrderV2(state: GameStateV2, selected: string[]) {
  const { rangeOrdering, ...rest } = state;
  const [group, ...groups] = rangeOrdering!.groups;
  const { decision, sources, paused, previousRange } = group;
  const { targetCardId } = decision.continuation;
  const ordered = selected.map(id => sources[decision.choices.indexOf(id)]);
  const order = replacementOrderV2(state, targetCardId, traceRangeV2(state, targetCardId), ordered);
  const next: GameStateV2 = {
    ...rest, revision: state.revision + 1, decision: groups[0]?.decision ?? null,
    rangeOrders: { ...state.rangeOrders, [targetCardId]: { order, paused } },
  };
  const events: GameEventV2[] = [];
  if (previousRange !== null) {
    const delta = effectiveValueV2(next, targetCardId, "range") - previousRange;
    if (delta) events.push({ type: "CARD_VALUE_CHANGED", adjustmentOnly: true, sourceCardId: targetCardId,
      targetCardId, valueType: "range", delta });
  }
  if (groups.length) next.rangeOrdering = {
    ...rangeOrdering!, groups, events: [...rangeOrdering!.events, ...events],
  };
  return { state: next, events };
}
