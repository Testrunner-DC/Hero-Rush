import { describe, expect, it } from "vitest";
import { referenceMatches } from "../features/catalog/ReferenceResults";
import { newBattleEvents } from "../features/battle/presentation/newBattleEvents";
import index from "../features/catalog/referenceIndex.json";
import { readFileSync } from "node:fs";

describe("catalog-only entries", () => {
  it("separates all reference rows from playable identities", () => {
    const { cards } = JSON.parse(readFileSync("public/cards.json", "utf8"));
    const active = new Set(cards.map((c: { card_no: string }) => c.card_no));
    expect(Object.keys(index).filter(id => active.has(id))).toEqual([]);
    expect(Object.keys(index)).toHaveLength(118);
    expect(referenceMatches(" cb01 ")).toHaveLength(0);
    expect(referenceMatches("ＢＰ０２－００１")[0][0]).toBe("BP02-001");
    expect(referenceMatches("SD05")).toEqual([]);
    expect(referenceMatches("SD06")).toEqual([]);
    expect(referenceMatches("SD06-019")).toEqual([]);
    expect(referenceMatches("BP01-001")).toHaveLength(0);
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
