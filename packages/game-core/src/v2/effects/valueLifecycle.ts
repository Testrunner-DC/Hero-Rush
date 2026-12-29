import type { GameStateV2, ModifierStateV2 } from "../model";
import { type Stat, type ValueTrace, valueKey } from "./continuousValues";
import { traceValueV2 } from "./effectiveValues";
import { faceUpRoles } from "./selectors";
import { cardHasEffectIdentityV2 } from "./copying";

function activeSources(state: GameStateV2, id: string, type: Stat, paused?: string[]) {
  const live = traceValueV2(state, id, type);
  return {
    sources: new Set([...live.additions, ...live.replacements.map(r => r.key)]),
    hasReplacement: live.replacements.some(r => !paused?.includes(r.key)),
  };
}

// 301.41.e/j. Pause only sources already applying when a limited change resolves.
// Recompute once per transition while paused. When a condition stops applying,
// even a later reactivation of that same physical card counts as a new effect.
export function refreshValueSourcesV2(state: GameStateV2): GameStateV2 {
  if (state.valueOrders) {
    const kept = { ...state.valueOrders };
    let dirty = false;
    for (const [id, entry] of Object.entries(state.valueOrders)) {
      const live = activeSources(state, entry.target, entry.type).sources;
      const order = entry.order.filter(key => live.has(key));
      const paused = entry.paused.filter(key => live.has(key));
      if (order.length === entry.order.length && paused.length === entry.paused.length) continue;
      dirty = true;
      if (order.length) kept[id] = { ...entry, order, paused };
      else delete kept[id];
    }
    if (dirty) {
      const { valueOrders, ...rest } = state;
      state = Object.keys(kept).length ? { ...rest, valueOrders: kept } : rest;
    }
  }
  if (!state.modifiers.some(isLimitedChange)) return state;
  let changed = false;
  const ended = new Set<string>();
  const modifiers = state.modifiers.map(item => {
    if (!isLimitedChange(item)) return item;
    const live = activeSources(state, item.targetCardId, item.type, item.pausedValueSources);
    // 301.41.b/c: a newly active AUTO replacement ends the limited change
    // and its intervening non-continuous adjustments, even if the AUTO leaves.
    if (live.hasReplacement) ended.add(valueKey(item.targetCardId, item.type));
    if (!item.pausedValueSources || live.hasReplacement) return item;
    const remaining = item.pausedValueSources.filter(key => live.sources.has(key));
    if (remaining.length === item.pausedValueSources.length) return item;
    changed = true;
    const { pausedValueSources, ...rest } = item;
    return remaining.length ? { ...rest, pausedValueSources: remaining } : rest;
  });
  if (ended.size) return { ...state, modifiers: modifiers.filter(item =>
    item.duration === "while_source_present" || !ended.has(valueKey(item.targetCardId, item.type))) };
  return changed ? { ...state, modifiers } : state;
}

function isLimitedChange(item: ModifierStateV2) {
  return item.mode === "replace" && item.duration !== "while_source_present";
}

export function addModifierV2(state: GameStateV2, input: ModifierStateV2): GameStateV2 {
  const modifier: ModifierStateV2 = { ...input };
  delete modifier.pausedValueSources;
  if (isLimitedChange(modifier)) {
    const { sources } = activeSources(state, modifier.targetCardId, modifier.type);
    if (sources.size) modifier.pausedValueSources = [...sources].sort();
  }
  return {
    ...state,
    // 301.41.a/k: a replacement ends earlier non-continuous adjustments to this stat only.
    modifiers: [...state.modifiers.filter(item => item.id !== modifier.id
      && !(isLimitedChange(modifier) && item.targetCardId === modifier.targetCardId
        && item.type === modifier.type && item.duration !== "while_source_present")), modifier],
  };
}

// 301.41.b/d/g. Only a NEW replacement ends one-shot deltas and pauses
// older continuous bonuses. A change to the amount of a live source, or a
// second pass over the same board, must not consume a later bonus.
export function settleValueTransitionV2(before: GameStateV2, state: GameStateV2): GameStateV2 {
  // Draws and discards can change bonuses, but not replacement eligibility.
  const modifiersChanged = before.modifiers !== state.modifiers && state.modifiers.some(m => m.duration === "while_source_present" && m.mode === "replace");
  if (!modifiersChanged && before.players.every((old, i) => old.field === state.players[i].field && old.baseCards === state.players[i].baseCards)
    && before.attachments === state.attachments
    && before.effectCopies === state.effectCopies && before.usage.suppressedCardIds === state.usage.suppressedCardIds) return state;

  let orders = state.valueOrders;
  const ended = new Set<string>();
  for (const actor of [0, 1] as const) {
    for (const id of faceUpRoles(state, actor)) {
      const types: Stat[] = ["range"];
      if (state.attachments[id]?.length || cardHasEffectIdentityV2(state, id, "SP01-040")
        || cardHasEffectIdentityV2(state, id, "BP01-110")) types.push("level");
      for (const m of state.modifiers) {
        if (m.duration === "while_source_present" && m.mode === "replace" && m.targetCardId === id && !types.includes(m.type)) types.push(m.type);
      }
      for (const type of types) {
        const live = traceValueV2(state, id, type);
        if (!live.replacements.length) continue;
        const { old, fresh } = newReplacementsV2(before, id, type, live);
        if (!fresh.length) continue;
        const key = valueKey(id, type);
        ended.add(key);
        const paused = live.additions.filter(key => old.additions.includes(key) || fresh.length > 1);
        if (live.replacements.length === 1 && !paused.length) continue;
        orders = { ...orders, [key]: {
          target: id, type, order: replacementOrderV2(state, id, type, live, fresh.map(item => item.key).reverse()), paused,
        } };
      }
    }
  }
  if (!ended.size) return state;
  const modifiers = state.modifiers.filter(item =>
    item.duration === "while_source_present" || !ended.has(valueKey(item.targetCardId, item.type)));
  return { ...state, modifiers, ...(orders ? { valueOrders: orders } : {}) };
}

export function newReplacementsV2(before: GameStateV2, id: string, type: Stat, live: ValueTrace) {
  const old = traceValueV2(before, id, type);
  const fresh = live.replacements.filter(item => !old.replacements.some(prev => prev.key === item.key));
  return { old, fresh };
}

// The last entry wins. Preserve a controller's previous choices when a
// subsequent effect covers them, including after restoring from a checkpoint.
export function replacementOrderV2(state: GameStateV2, id: string, type: Stat, live: ValueTrace, ordered: string[]) {
  const earlier = live.replacements.map(e => e.key).filter(key => !ordered.includes(key));
  const previous = state.valueOrders?.[valueKey(id, type)]?.order ?? [];
  return [...previous.filter(key => earlier.includes(key)),
    ...earlier.filter(key => !previous.includes(key)).reverse(), ...ordered];
}

// 301.40.b–d. A displayed number also changes when a source disappears, an
// existing bonus scales, or a replacement changes. Only a new +/- of the
// matching sign can open the trigger window. Scan only stats that changed.
export function gainedAdjustmentV2(before: GameStateV2, after: GameStateV2, id: string, type: Stat, delta: number) {
  if (before.modifiers !== after.modifiers && after.modifiers.some(m =>
    m.targetCardId === id && m.type === type && m.mode !== "replace" && m.duration !== "while_source_present"
    && m.value * delta > 0 && !before.modifiers.some(old => old.id === m.id))) return true;
  const old = traceValueV2(before, id, type);
  let fresh = false;
  const live = traceValueV2(after, id, type, (key, value) => {
    if (value * delta > 0 && !old.additions.includes(key)) fresh = true;
  });
  return fresh && old.replacements.length === live.replacements.length
    && live.replacements.every(item => old.replacements.some(prev => prev.key === item.key && prev.value === item.value));
}
