import type { ReplaySummaryV2 } from "../../../transport/http/replayApi";

export interface HistoryFilter {
  opponent: string;
  order: "" | "first" | "second";
  mode: "" | ReplaySummaryV2["mode"];
  deck: string;
  days: 0 | 7 | 30;
}

export const allHistory: HistoryFilter = { opponent: "", order: "", mode: "", deck: "", days: 0 };

export function matchHistory(items: readonly ReplaySummaryV2[], filter: HistoryFilter, now = Date.now()) {
  const decks = new Map<string, number>();
  const rows: ReplaySummaryV2[] = [];
  const recent: boolean[] = [];
  const seen = new Set<string>();
  const opponent = filter.opponent.toLowerCase().trim();
  const cutoff = now - filter.days * 86_400_000;
  let hasRanked = false;
  let wins = 0;
  let losses = 0;
  for (const item of items) {
    if (seen.has(item.matchId)) continue;
    seen.add(item.matchId);
    const self = item.players.find(p => p.seat === item.viewerSeat);
    const other = self && item.players.find(p => p.seat !== self.seat);
    const deck = self && item.viewerDeckKey;
    if (deck && !decks.has(deck)) decks.set(deck, decks.size + 1);
    if (item.mode === "ranked") hasRanked = true;
    if (filter.mode && filter.mode !== item.mode) continue;
    if (filter.days && !(Date.parse(item.finishedAt) >= cutoff)) continue;
    if (opponent && !other?.displayName.toLowerCase().includes(opponent)) continue;
    if (filter.order && self?.firstPlayer !== (filter.order === "first")) continue;
    if (filter.deck && filter.deck !== deck) continue;
    rows.push(item);
    if (!self || item.winnerSeat == null) continue;
    const won = item.winnerSeat === self.seat;
    if (won) wins++;
    else losses++;
    if (recent.length < 10) recent.push(won);
  }
  const decided = wins + losses;
  return { rows, hasRanked, wins, losses, decided, decks, recent, rate: decided ? Math.round(100 * wins / decided) : null };
}
