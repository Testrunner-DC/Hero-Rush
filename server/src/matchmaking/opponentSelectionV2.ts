export interface MatchCriteriaV2 {
  readonly mode: "casual" | "ranked";
  rating?: number;
  since?: number;
}

// The coordinator owns live session checks. Selection only needs the original
// queue order and timing, so no copies of deck lists or sessions are needed.
export function nearestOpponentV2<T extends MatchCriteriaV2>(
  queue: readonly T[], entry: T, now: number, available: (candidate: T) => boolean,
): number {
  let opponentIndex = -1;
  let nearest = Infinity;
  for (const [index, other] of queue.entries()) {
    if (other.mode !== entry.mode || !available(other)) continue;
    const distance = Math.abs((other.rating ?? 0) - (entry.rating ?? 0));
    const waited = now - Math.min(other.since ?? now, entry.since ?? now);
    if (entry.mode === "ranked" && waited < 60_000 && distance > 150 + 100 * Math.floor(waited / 10_000)) continue;
    if (distance < nearest) {
      opponentIndex = index;
      nearest = distance;
      if (distance === 0) break;
    }
  }
  return opponentIndex;
}
