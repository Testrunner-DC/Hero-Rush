import { allowedCommandTypesV2, type GameStateV2, type PlayerIndex } from "@hero-rush/game-core";
import { ORDER_CHOICE_MS, ORDER_FLIP_MS, type ThinkingClockV2 as ClockReading } from "@hero-rush/protocol";

/** Server policy only. Private and casual tables retain the elapsed clock. */
export function rankedActionLimitMs(value = process.env.BATTLE_V2_RANKED_ACTION_MS): number {
  const ms = Number(value);
  return value?.trim() && Number.isSafeInteger(ms) && (ms === 0 || (ms >= 10_000 && ms <= 3_600_000))
    ? ms : 120_000;
}

// No per-second job, wall clock dependency, rules mutation or journal writes.
export class ThinkingClockV2 {
  private readonly elapsed: [number, number] = [0, 0];
  private running: PlayerIndex | null = null;
  private anchor = 0;

  private windowSeat: PlayerIndex | null = null;
  private windowTurn = -1;
  private windowStart = 0;
  private choosing = false;

  constructor(private readonly recovered: boolean, private readonly limitMs = 0) {}

  sync(state: GameStateV2, enabled: boolean) {
    let next: PlayerIndex | null = null;
    if (enabled && state.status !== "finished") {
      const first = allowedCommandTypesV2(state, 0).length > 0;
      const second = allowedCommandTypesV2(state, 1).length > 0;
      if (first !== second) next = first ? 0 : 1;
    }
    const choosing = state.flow.kind === "SETUP_ORDER";
    const changed = choosing !== this.choosing;
    this.choosing = choosing;
    if (!changed && next === this.running && (next === null || this.windowTurn === state.turnNumber)) return;
    const now = performance.now();
    if (this.running !== null) this.elapsed[this.running] += Math.max(0, now - this.anchor);
    this.anchor = now;
    this.running = next;
    // A pause or a new revision alone never replenishes the allowance. This
    // includes reconnects, takeovers and repeatedly opening/cancelling a prompt.
    if (next !== null && (changed || next !== this.windowSeat || this.windowTurn !== state.turnNumber)) {
      this.windowSeat = next;
      this.windowTurn = state.turnNumber;
      this.windowStart = this.elapsed[next];
    }
  }

  read(): ClockReading {
    // The flip has its own lead-in and does not spend ranked time.
    const limit = this.choosing ? ORDER_FLIP_MS + ORDER_CHOICE_MS : this.limitMs;
    const elapsedMs: [number, number] = [...this.elapsed];
    if (this.running !== null) elapsedMs[this.running] += Math.max(0, performance.now() - this.anchor);
    return {
      elapsedMs: [Math.floor(elapsedMs[0]), Math.floor(elapsedMs[1])],
      running: this.running,
      ...(this.running !== null && limit > 0 ? {
        actionRemainingMs: Math.max(0, Math.ceil(limit - (elapsedMs[this.running] - this.windowStart))),
      } : {}),
      ...(this.recovered ? { sinceRecovery: true } : {}),
    };
  }
}
