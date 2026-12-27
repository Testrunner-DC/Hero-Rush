import { describe, expect, it } from "vitest";
import { RankedSeasonV2, seasonBounds, Standings } from "../src/matchmaking/RankedSeasonV2.js";
import type { MatchFactV2 } from "../src/facts/matchFactsV2.js";
import { InMemoryMatchStoreV2 } from "../src/store/matchStoreV2.js";

const bounds = seasonBounds(new Date());
const fact = (id: number, overrides: Partial<MatchFactV2> = {}) => ({
  mode: "ranked", matchId: String(id).padStart(6, "0"), winnerSeat: 0, finishedAt: bounds.start, finishReason: "game_rule",
  players: [{ seat: 0, userId: "a", displayName: "A" }, { seat: 1, userId: "b", displayName: "B" }],
  ...overrides,
} as MatchFactV2);

describe("monthly ranked standings", () => {
  it("resets at UTC month boundaries including year change", () => {
    expect(seasonBounds(new Date("2026-12-31T23:59:59Z"))).toEqual({
      season: "2026-12", start: "2026-12-01T00:00:00.000Z", end: "2027-01-01T00:00:00.000Z",
    });
  });
  it("ignores duplicate, casual, private, recovery and past results", () => {
    const scores = new Standings(bounds.season);
    scores.record(fact(1));
    scores.record(fact(1));
    scores.record(fact(2, { mode: "casual" }));
    scores.record(fact(3, { mode: "private" }));
    scores.record(fact(4, { finishReason: "recovery_timeout" }));
    scores.record(fact(5, { finishedAt: bounds.end }));
    expect(scores.rating("a")).toBe(1516);
    scores.record(fact(6, { winnerSeat: null }));
    expect(scores.rating("a") + scores.rating("b")).toBe(3000);
    expect(scores.board("b").me.draws).toBe(1);
    expect(scores.board("c").me.rank).toBe(0);
  });
  it("rebuilds across pages, late receipts and simultaneous requests", async () => {
    const store = new InMemoryMatchStoreV2();
    for (let i = 1; i <= 205; i++) {
      const result = fact(i, { winnerSeat: i % 2 ? 1 : 0 });
      store.facts.set(result.matchId, result);
    }
    const service = new RankedSeasonV2(store);
    const [first, second] = await Promise.all([service.standings(), service.standings()]);
    expect(first).toBe(second);
    expect(first.board("a").me).toMatchObject({ wins: 102, losses: 103 });
    const late = fact(0);
    store.facts.set(late.matchId, late);
    service.finished(late);
    expect((await service.standings()).board("a").me.wins).toBe(103);
  });
});
