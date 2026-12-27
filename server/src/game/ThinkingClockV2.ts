import { allowedCommandTypesV2, type GameStateV2, type PlayerIndex } from "@hero-rush/game-core";
import type { ThinkingClockV2 as ClockReading } from "@hero-rush/protocol";

// Display only. No ticking job, wall clock dependency, rules mutation or journal writes.
export class ThinkingClockV2 {
  private readonly elapsed: [number, number] = [0, 0];
  private running: PlayerIndex | null = null;
  private anchor = 0;

  constructor(private readonly recovered: boolean) {}

  sync(state: GameStateV2, enabled: boolean) {
    let next: PlayerIndex | null = null;
    if (enabled && state.status !== "finished") {
      const first = allowedCommandTypesV2(state, 0).length > 0;
      const second = allowedCommandTypesV2(state, 1).length > 0;
      if (first !== second) next = first ? 0 : 1;
    }
    if (next === this.running) return;
    const now = performance.now();
    if (this.running !== null) this.elapsed[this.running] += Math.max(0, now - this.anchor);
    this.anchor = now;
    this.running = next;
  }

  read(): ClockReading {
    const elapsedMs: [number, number] = [...this.elapsed];
    if (this.running !== null) elapsedMs[this.running] += Math.max(0, performance.now() - this.anchor);
    return {
      elapsedMs: [Math.floor(elapsedMs[0]), Math.floor(elapsedMs[1])],
      running: this.running,
      ...(this.recovered ? { sinceRecovery: true } : {}),
    };
  }
}
