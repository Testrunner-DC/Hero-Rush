import { describe, expect, it } from "vitest";
import { newBattleEvents } from "../features/battle/presentation/newBattleEvents";
import { readFileSync } from "node:fs";

describe("playable catalog", () => {
  it("includes every official card number in the shared database", () => {
    const { cards } = JSON.parse(readFileSync("public/cards.json", "utf8"));
    const active = new Set(cards.map((c: { card_no: string }) => c.card_no.replace(/（[金银]）$/, "")));
    expect(active.size).toBe(643);
    for (const id of ["BP02-001", "PB02-014", "EB01-014", "LP01-056", "SD06-019"]) expect(active.has(id)).toBe(true);
  });
});

describe("rolling effect notifications", () => {
  it("still displays new effects at the 80-event limit without replaying old ones", () => {
    const events = Array.from({ length: 80 }, () => ({ type: "EFFECT_PRESENTED" }));
    const fresh = { type: "EFFECT_PRESENTED" };
    expect(newBattleEvents(events, [...events])).toEqual([]);
    expect(newBattleEvents(events, [...events.slice(1), fresh])).toEqual([fresh]);
    expect(newBattleEvents(events, [fresh])).toEqual([fresh]);
    expect(newBattleEvents(events, [])).toEqual([]);
  });
});
