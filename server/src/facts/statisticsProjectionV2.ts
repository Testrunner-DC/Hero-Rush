import type { MatchFactV2 } from "./matchFactsV2.js";

export interface PlayerStatisticsProjectionV2 {
  userId: string;
  games: number;
  wins: number;
  losses: number;
  draws: number;
  cardUsage: Record<string, number>;
  lastFinishedAt: string;
}

export function rebuildStatisticsProjectionV2(
  facts: readonly MatchFactV2[],
): Map<string, PlayerStatisticsProjectionV2> {
  const projection = new Map<string, PlayerStatisticsProjectionV2>();
  for (const fact of [...facts].sort((left, right) => left.finishedAt.localeCompare(right.finishedAt))) {
    for (const player of fact.players) {
      const current = projection.get(player.userId) ?? {
        userId: player.userId,
        games: 0,
        wins: 0,
        losses: 0,
        draws: 0,
        cardUsage: {},
        lastFinishedAt: fact.finishedAt,
      };
      current.games += 1;
      if (fact.winnerSeat === null) current.draws += 1;
      else if (fact.winnerSeat === player.seat) current.wins += 1;
      else current.losses += 1;
      current.lastFinishedAt = fact.finishedAt;
      for (const usage of fact.cardUsage.filter((item) => item.seat === player.seat)) {
        current.cardUsage[usage.cardNo] = (current.cardUsage[usage.cardNo] ?? 0) + usage.count;
      }
      projection.set(player.userId, current);
    }
  }
  return projection;
}
