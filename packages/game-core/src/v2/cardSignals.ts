import type { GameEventV2, PlayerIndex } from "./model";

// Private, ephemeral annotations. They never enter game state, event JSON or hashes.
type EffectRef = { sourceCardId: string; effectId: string; controller: PlayerIndex };
type Signal = { drawn: string[]; retained?: string[]; returned?: string[] }
  | { effect: EffectRef; result: "complete" | "partial" | "failed" | "unknown" | "skip" | "accept"; quantity?: number };

const signals = new WeakMap<GameEventV2, Signal>();
export function signalCardV2<T extends GameEventV2>(event: T, data: Signal): T {
  signals.set(event, data);
  return event;
}
export function cardSignalV2(event: GameEventV2) { return signals.get(event); }
