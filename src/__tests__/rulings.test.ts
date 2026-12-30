import { expect, it } from "vitest";
import { readFileSync } from "node:fs";
import type { CardDatabase } from "@hero-rush/game-core/card";
import { findRulings, indexRulings, rulingsFor, rulings, statuses } from "../features/rulings";

const db: CardDatabase = JSON.parse(readFileSync(new URL("../../public/cards.json", import.meta.url), "utf8"));
const names = new Map(db.cards.map(c => [c.card_no, c.name]));
const index = indexRulings(no => names.get(no) ?? "");
const search = (query: string) => findRulings(index, new URLSearchParams(query));

it("uses a single record for direct links, card search and equivalent reprints", () => {
  expect(new Set(rulings.map(row => row.id)).size).toBe(rulings.length);
  for (const row of rulings) {
    expect(Object.values(statuses)).toContain(row.status);
    expect(search("case=" + row.id)).toEqual([row]);
    for (const key of ["zh", "th", "en", "source"] as const) expect(row[key].trim()).toBeTruthy();
    for (const no of row.numbers) {
      expect(names.has(no), no).toBe(true);
      expect(search("q=" + no)).toEqual(rulingsFor(no));
      expect(rulingsFor(no)).toContain(row);
    }
  }
  expect(search("q=lp01006")).toEqual(rulingsFor("SD01-006"));
  expect(search("q=lp01006")).toHaveLength(1);
});

it("combines name, text, clause and status without publishing unsupported candidates", () => {
  expect(search("q=蜘蛛战衣 304.2.c").map(r => r.id)).toEqual(["suit"]);
  expect(search("q=bp02031 onslaught&type=provisional").map(r => r.id)).toEqual(["timeline"]);
  expect(search("q=bp02031&type=confirmed")).toEqual([]);
  expect(search("q=TB02-004")).toEqual([]);
  expect(search("case=missing")).toEqual([]);
});
