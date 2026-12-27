import { describe, expect, it } from "vitest";
import { allHistory, matchHistory } from "../features/battle/presentation/matchHistory";
import type { ReplaySummaryV2 } from "../transport/http/replayApi";

const now = Date.parse("2026-12-15T00:00:00.000Z");
const sample: ReplaySummaryV2 = {
  players: [{ seat: 1, displayName: "Beta", firstPlayer: false }, { seat: 0, displayName: "Alpha", firstPlayer: true }],
  matchId: "one", rulesetVersion: "v", cardDataVersion: "v", engineVersion: "v", mode: "casual",
  winnerSeat: 1, turnCount: 2, finalRevision: 7, finishReason: "game_rule", finishedAt: "2026-12-14T00:00:00Z", viewerSeat: 0, viewerDeckKey: "a",
};
const matches: ReplaySummaryV2[] = [
  sample,
  { ...sample, matchId: "two", mode: "private", viewerSeat: 1, viewerDeckKey: "b", finishedAt: "2026-11-25T00:00:00Z" },
  { ...sample, matchId: "three", winnerSeat: null },
  { ...sample, matchId: "four", viewerSeat: null },
];

describe("personal history", () => {
  it("counts only decided games with a viewer, independent of seat array order", () => {
    const history = matchHistory([...matches, sample], allHistory, now);
    expect(history).toMatchObject({ rate: 50, wins: 1, losses: 1, decided: 2, recent: [false, true] });
    expect(history.rows).toHaveLength(4);
    expect(matchHistory(matches.slice(2), allHistory).rate).toBeNull();
  });
  it("combines filters and keeps the original deck numbers", () => {
    const filter = { ...allHistory, opponent: "  ALph ", days: 30, mode: "private", order: "second", deck: "b" } as const;
    const h = matchHistory(matches, filter, now);
    expect(h.rows).toEqual([matches[1]]);
    expect(h.decks.get("b")).toBe(2);
    expect(h.rate).toBe(100);
    for (const change of [{ days: 7 }, { opponent: "beta" }, { order: "first" }, { mode: "casual" }, { deck: "a" }] as const) {
      expect(matchHistory(matches, { ...filter, ...change }, now).rows).toEqual([]);
    }
  });
  it("keeps the newest ten results without limiting the sample", () => {
    const rows = Array.from({ length: 25 }, (_, i) => ({ ...sample, matchId: String(i), winnerSeat: i < 10 ? 0 as const : 1 as const }));
    expect(matchHistory(rows, allHistory)).toMatchObject({ decided: 25, rate: 40, recent: Array(10).fill(true) });
  });
});
