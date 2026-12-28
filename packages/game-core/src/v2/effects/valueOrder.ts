import { newReplacementsV2, replacementOrderV2 } from "./valueLifecycle";
import type { GameEventV2, GameStateV2, PlayerIndex, ValueOrderGroupV2 } from "../model";
import { valueKey } from "./continuousValues";
import { traceValueV2, effectiveValueV2 } from "./effectiveValues";
import { fieldZones } from "./selectors";

// Only compare the two sides of a single rules action. A chain of effects
// may span several independent timings and must not be batched by command.
export function requestValueOrderV2(before: GameStateV2, state: GameStateV2, events: GameEventV2[]) {
  if (state.status !== "playing" || state.decision || before.valueOrders === state.valueOrders) return null;

  const groups: ValueOrderGroupV2[] = [];
  for (const actor of [state.activePlayer, 1 - state.activePlayer] as PlayerIndex[]) {
    const roles = [...state.players[actor].baseCards, ...fieldZones.flatMap(zone => state.players[actor].field[zone])];
    const old = before.players[actor];
    for (const { target: targetCardId, type: valueType } of Object.values(state.valueOrders ?? {})) {
      if (!roles.includes(targetCardId)) continue;
      const current = traceValueV2(state, targetCardId, valueType);
      if (current.replacements.length < 2) continue;
      const wasOnField = old.baseCards.includes(targetCardId) || fieldZones.some(z => old.field[z].includes(targetCardId));
      const { fresh } = newReplacementsV2(before, targetCardId, valueType, current);
      if (fresh.length < 2) continue;
      const currentEffects = fresh.map(({ sourceCardId, value }, i) => ({ id: "auto:" + i, sourceCardId, value }));
      groups.push({
        decision: {
          id: valueType + ":" + state.revision + ":" + groups.length,
          kind: "ORDER_CONTINUOUS", actor, choices: currentEffects.map(item => item.id),
          min: fresh.length, max: fresh.length, prompt: "常驻效果顺序",
          continuation: { kind: "RESUME_CONTINUOUS_ORDER", targetCardId, valueType, currentEffects },
        },
        sources: fresh.map(item => item.key), paused: current.additions,
        previousValue: wasOnField ? effectiveValueV2(before, targetCardId, valueType) : null,
      });
    }
  }
  if (!groups.length) return null;
  // Never publish a transient value or collect placement triggers twice.
  const visible = events.filter(e => e.type !== "CARD_VALUE_CHANGED"
    || !groups.some(g => g.decision.continuation.targetCardId === e.targetCardId && g.decision.continuation.valueType === e.valueType));
  return { state: { ...state, decision: groups[0].decision, valueOrdering: { groups, events: visible } }, events: visible };
}

export function applyValueOrderV2(state: GameStateV2, selected: string[]) {
  const { valueOrdering, ...rest } = state;
  const [group, ...groups] = valueOrdering!.groups;
  const { decision, sources, paused, previousValue } = group;
  const { targetCardId, valueType } = decision.continuation;
  const ordered = selected.map(id => sources[decision.choices.indexOf(id)]);
  const order = replacementOrderV2(state, targetCardId, valueType, traceValueV2(state, targetCardId, valueType), ordered);
  const next: GameStateV2 = {
    ...rest, revision: state.revision + 1, decision: groups[0]?.decision ?? null,
    valueOrders: { ...state.valueOrders, [valueKey(targetCardId, valueType)]: { type: valueType, target: targetCardId, order, paused } },
  };
  const events: GameEventV2[] = [];
  if (previousValue !== null) {
    const delta = effectiveValueV2(next, targetCardId, valueType) - previousValue;
    if (delta) events.push({ type: "CARD_VALUE_CHANGED", adjustmentOnly: true, sourceCardId: targetCardId,
      targetCardId, valueType, delta });
  }
  if (groups.length) {
    // A prior R choice can change the offered Lv of SP01-040.
    const current = groups[0];
    const c = current.decision.continuation;
    const live = traceValueV2(next, c.targetCardId, c.valueType).replacements;
    const currentEffects = c.currentEffects.map((effect, i) => ({
      ...effect, value: live.find(item => item.key === current.sources[i])?.value ?? effect.value,
    }));
    next.decision = { ...current.decision, continuation: { ...c, currentEffects } };
    groups[0] = { ...current, decision: next.decision };
    next.valueOrdering = { ...valueOrdering!, groups, events: [...valueOrdering!.events, ...events] };
  }
  return { state: next, events };
}
