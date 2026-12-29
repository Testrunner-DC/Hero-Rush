import type { GameStateV2, ModifierStateV2 } from "../model";

export type Stat = ModifierStateV2["type"];
export type ContinuousGrant = (source: string, effect: string, value: number) => void;
export interface ContinuousSink { add: ContinuousGrant; replace: ContinuousGrant }
export interface ValueTrace {
  replacements: { sourceCardId: string; key: string; value: number }[];
  additions: string[];
  onActiveAddition?: (key: string, amount: number) => void;
}

export function valueKey(id: string, type: Stat) {
  return type + "/" + id;
}

// 301.41. Track a source by identity, never by its changing amount.
// Only allocate source keys during a scan or when a previous choice matters.
export function continuousValues(state: GameStateV2, target: string, type: Stat, paused?: string[], trace?: ValueTrace) {
  const ordered = state.valueOrders?.[valueKey(target, type)];
  const track = ordered || paused?.length || trace;
  let priority = -1;
  let delta = 0;
  let held = 0;
  let replacement: number | null = null;
  function add(source: string, effect: string, value: number) {
    if (!value) return;
    if (track) {
      const key = source + "/" + effect;
      trace?.additions.push(key);
      if (paused?.includes(key)) return;
      if (ordered?.paused.includes(key)) {
        held += value;
        return;
      }
      trace?.onActiveAddition?.(key, value);
    }
    delta += value;
  }
  function replace(source: string, effect: string, value: number) {
    if (!track) {
      replacement ??= value;
      return;
    }
    const key = source + "/" + effect;
    trace?.replacements.push({ sourceCardId: source, key, value });
    if (paused?.includes(key)) return;
    const rank = ordered?.order.indexOf(key) ?? -1;
    const current = rank < 0 ? (ordered?.order.length ?? 0) : rank;
    if (current > priority) {
      priority = current;
      replacement = value;
    }
  }
  function total(base: number) {
    return (replacement ?? base + held) + delta;
  }
  return { add, replace, total };
}
