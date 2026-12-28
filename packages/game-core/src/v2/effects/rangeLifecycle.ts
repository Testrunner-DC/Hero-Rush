import type { GameStateV2, ModifierStateV2 } from "../model";
import { continuousRangeV2, type RangeTraceV2 } from "../cards/continuousRange";
import { activeRangeSources, effectiveValueV2 } from "./effectiveValues";
import { faceUpRoles } from "./selectors";

export function traceRangeV2(state: GameStateV2, target: string) {
  const sources: RangeTraceV2 = { replacements: [], additions: [] };
  continuousRangeV2(state, target, (id, stat) => effectiveValueV2(state, id, stat), undefined, undefined, sources);
  for (const item of state.modifiers) {
    if (item.targetCardId === target && item.type === "range" && item.duration === "while_source_present" && item.mode !== "replace") {
      sources.additions.push("modifier/" + item.id);
    }
  }
  return sources;
}

// 301.41.e/j. Pause only sources already applying when a limited change resolves.
// Recompute once per transition while paused. When a condition stops applying,
// even a later reactivation of that same physical card counts as a new effect.
export function refreshRangeSourcesV2(state: GameStateV2): GameStateV2 {
  if (state.rangeOrders) {
    const kept = { ...state.rangeOrders };
    let dirty = false;
    for (const [id, entry] of Object.entries(state.rangeOrders)) {
      const live = activeRangeSources(state, id).sources;
      const order = entry.order.filter(key => live.has(key));
      const paused = entry.paused.filter(key => live.has(key));
      if (order.length === entry.order.length && paused.length === entry.paused.length) continue;
      dirty = true;
      if (order.length) kept[id] = { order, paused };
      else delete kept[id];
    }
    if (dirty) {
      const { rangeOrders, ...rest } = state;
      state = Object.keys(kept).length ? { ...rest, rangeOrders: kept } : rest;
    }
  }
  if (!state.modifiers.some(isLimitedRangeChange)) return state;
  let changed = false;
  const ended = new Set<string>();
  const modifiers = state.modifiers.map(item => {
    if (!isLimitedRangeChange(item)) return item;
    const live = activeRangeSources(state, item.targetCardId);
    // 301.41.b/c: a newly active AUTO replacement ends the limited change
    // and its intervening non-continuous adjustments, even if the AUTO leaves.
    if (live.hasReplacement) ended.add(item.targetCardId);
    if (!item.pausedRangeSources || live.hasReplacement) return item;
    const remaining = item.pausedRangeSources.filter(key => live.sources.has(key));
    if (remaining.length === item.pausedRangeSources.length) return item;
    changed = true;
    const { pausedRangeSources, ...rest } = item;
    return remaining.length ? { ...rest, pausedRangeSources: remaining } : rest;
  });
  if (ended.size) return { ...state, modifiers: modifiers.filter(item =>
    item.type !== "range" || item.duration === "while_source_present" || !ended.has(item.targetCardId)) };
  return changed ? { ...state, modifiers } : state;
}

function isLimitedRangeChange(item: ModifierStateV2) {
  return item.type === "range" && item.mode === "replace" && item.duration !== "while_source_present";
}

export function addModifierV2(state: GameStateV2, input: ModifierStateV2): GameStateV2 {
  const modifier: ModifierStateV2 = { ...input };
  delete modifier.pausedRangeSources;
  if (isLimitedRangeChange(modifier)) {
    const { sources } = activeRangeSources(state, modifier.targetCardId);
    if (sources.size) modifier.pausedRangeSources = [...sources].sort();
  }
  return {
    ...state,
    // 301.41.a/k: a replacement ends earlier non-continuous adjustments to this stat only.
    modifiers: [...state.modifiers.filter(item => item.id !== modifier.id
      && !(modifier.mode === "replace" && item.targetCardId === modifier.targetCardId
        && item.type === modifier.type && item.duration !== "while_source_present")), modifier],
  };
}

// 301.41.b/d/g. Only a NEW replacement ends one-shot deltas and pauses
// older continuous bonuses. A change to the amount of a live source, or a
// second pass over the same board, must not consume a later bonus.
export function settleRangeTransitionV2(before: GameStateV2, state: GameStateV2): GameStateV2 {
  // Draws and discards can change bonuses, but not replacement eligibility.
  if (before.players.every((old, i) => old.field === state.players[i].field && old.baseCards === state.players[i].baseCards)
    && before.attachments === state.attachments
    && before.effectCopies === state.effectCopies && before.usage.suppressedCardIds === state.usage.suppressedCardIds) return state;

  let orders = state.rangeOrders;
  const ended = new Set<string>();
  for (const actor of [0, 1] as const) {
    for (const id of faceUpRoles(state, actor)) {
      const live = traceRangeV2(state, id);
      if (!live.replacements.length) continue;
      const { old, fresh } = newRangeReplacementsV2(before, id, live);
      if (!fresh.length) continue;
      ended.add(id);
      const paused = live.additions.filter(key => old.additions.includes(key) || fresh.length > 1);
      if (live.replacements.length === 1 && !paused.length) continue;
      orders = { ...orders, [id]: {
        order: replacementOrderV2(state, id, live, fresh.map(item => item.key).reverse()), paused,
      } };
    }
  }
  if (!ended.size) return state;
  const modifiers = state.modifiers.filter(item =>
    item.type !== "range" || item.duration === "while_source_present" || !ended.has(item.targetCardId));
  return { ...state, modifiers, ...(orders ? { rangeOrders: orders } : {}) };
}

export function newRangeReplacementsV2(before: GameStateV2, id: string, live: RangeTraceV2) {
  const old = traceRangeV2(before, id);
  const fresh = live.replacements.filter(item => !old.replacements.some(prev => prev.key === item.key));
  return { old, fresh };
}

// The last entry wins. Preserve a controller's previous choices when a
// subsequent effect covers them, including after restoring from a checkpoint.
export function replacementOrderV2(state: GameStateV2, id: string, live: RangeTraceV2, ordered: string[]) {
  const earlier = live.replacements.map(e => e.key).filter(key => !ordered.includes(key));
  const previous = state.rangeOrders?.[id]?.order ?? [];
  return [...previous.filter(key => earlier.includes(key)),
    ...earlier.filter(key => !previous.includes(key)).reverse(), ...ordered];
}

// A replacement becoming active or ceasing to apply is not a new R +/-
// (301.40). A genuine addition on top of the same replacement still is.
export function rangeReplacementChangedV2(before: GameStateV2, after: GameStateV2, id: string) {
  const old = traceRangeV2(before, id).replacements;
  const live = traceRangeV2(after, id).replacements;
  return old.length !== live.length || live.some(item => !old.some(prev => prev.key === item.key && prev.value === item.value));
}
