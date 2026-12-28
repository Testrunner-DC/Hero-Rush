import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { CardDatabase } from "@hero-rush/game-core/card";
import { decodeDeck, encodeDeck, extractDeckCode, inspectDeckCode } from "../utils/deckCode";
import { decodeMhrCompact } from "../utils/mhrCompact";

const catalog = JSON.parse(readFileSync(new URL("../../public/cards.json", import.meta.url), "utf8")) as CardDatabase;
const read = (input: string) => decodeDeck(extractDeckCode(input));

describe("MHR compact imports", () => {
  it("lists every unsupported main card once without importing the valid prefix", () => {
    const input = "/builder?code=" + encodeURIComponent("1|Test|A0011M9991M999v121P9992B0191");
    const code = extractDeckCode(input);
    expect(inspectDeckCode(code)).toEqual({ deck: null, unsupported: ["PB02-999", "BP02-999", "SD01-019"] });
    expect(decodeDeck(code)).toBeNull();
  });

  it("does not diagnose malformed or over-limit codes from a partial parse", () => {
    for (const code of ["J0011A00", "J0011A0012A0012", "J0011J0013", "1|%xx|J0011"]) {
      expect(inspectDeckCode(code)).toEqual({ deck: null, unsupported: [] });
    }
  });

  it("accepts newly playable compact IDs with a variant", () => {
    expect(read("M0011M001v121P0032")?.main_deck).toEqual([
      { card_no: "PB02-001", count: 2 }, { card_no: "BP02-003", count: 2 },
    ]);
  });

  it("merges art variants without treating variant digits as the quantity", () => {
    expect(read("A001v121B0012A0012")?.main_deck).toEqual([
      { card_no: "BP01-001", count: 3 },
      { card_no: "SD01-001", count: 2 },
    ]);
  });

  it("unwraps the share URL and encoded title once each", () => {
    const title = "ไทย + 中文 / Test | 100%";
    const code = `1|${encodeURIComponent(title)}|A0012I0801`;
    const imported = read(code)!;
    expect(read(encodeDeck(imported))).toMatchObject({ name: title, main_deck: imported.main_deck });
    for (const link of [
      code,
      `#deck=${code}`,
      `https://example.com/?deck=${encodeURIComponent(code)}#builder`,
      `https://example.com/?lang=en&deck=${encodeURIComponent(code)}&next=1`,
      `/builder?code=${encodeURIComponent(code)}`,
    ]) {
      expect(read(link)).toMatchObject({
        name: title,
        main_deck: [{ card_no: "BP01-001", count: 2 }, { card_no: "SP01-080", count: 1 }],
        rush_deck: [],
      });
    }
  });

  it("accepts exactly 50 main cards and rejects the whole import above 50", () => {
    const full = Array.from({ length: 16 }, (_, i) => `A${String(i + 1).padStart(3, "0")}3`).join("") + "A0172";
    expect(read(full)?.main_deck.reduce((sum, e) => sum + e.count, 0)).toBe(50);
    expect(read(full + "A0181")).toBeNull();
  });

  it("rejects malformed, partial, unsupported and over-limit codes without importing a prefix", () => {
    for (const code of [
      "", "1|a|", "1|%xx|A0012", "1||A0011", "2|a|A0011", "A001", "A001v2", "A0010",
      "A0014", "A001a", "A0011.", "A0012,A0021", "A0011A002", "A0011?deck=bad",
      "A0001", "A0011A9992", "B0191", "A1211", "I0811", "M9991", "P9993", "Z0011",
      "A0012A0012", "A001v23A0011", "A0182B0142", "1|Test|B0143A0181",
    ]) expect(decodeDeck(code), code).toBeNull();
  });

  it("matches local main-deck identities and their exact-name limits", () => {
    const prefixes = ["BP01", "SD01", "SD02", "SD03", "SD04", "EB01", "PB01", "TB01", "SP01", "SD05", "SD06", "LP01", "PB02", "CB01", "TR02", "BP02"];
    const entries = new Map(catalog.cards.map(card => [card.card_no, card]));
    const byName = new Map<string, string[]>();
    for (const [index, prefix] of prefixes.entries()) {
      for (let n = 1; n <= 999; n++) {
        const digits = String(n).padStart(3, "0");
        const no = `${prefix}-${digits}`;
        const card = entries.get(no);
        const key = String.fromCharCode(65 + index) + digits;
        const result = decodeMhrCompact(key + "1");
        if (card?.card_type !== 1) {
          if (result) throw new Error(`Unsupported card accepted: ${no}`);
          continue;
        }
        expect(result?.main_deck).toEqual([{ card_no: no, count: 1 }]);
        byName.set(card.name, [...(byName.get(card.name) ?? []), key]);
      }
    }
    for (const group of byName.values()) {
      if (group.length < 2) continue;
      expect(read(group[0] + "2" + group[1] + "1")?.main_deck).toHaveLength(2);
      expect(read(group[0] + "2" + group[1] + "2")).toBeNull();
    }
  });

  it("accepts HRA base64 and raw or percent-encoded #deck links usable", () => {
    const deck = { name: "🥳 中文|100%|BP01-001:2", main_deck: [{ card_no: "BP01-001", count: 2 }], rush_deck: [], created_at: "" };
    const code = encodeDeck(deck);
    for (const input of [code, `https://example.com/#deck=${code}`, `#deck=${encodeURIComponent(code)}`]) {
      expect(read(input)).toMatchObject({ name: deck.name, main_deck: deck.main_deck });
    }
    expect(extractDeckCode("#deck=a+b/==")).toBe("a+b/==");
    expect(read(btoa("Old|BP01-001:2|BP01-R01:1"))).toBeNull();
    expect(extractDeckCode("?deck=%ZZ")).toBe("");
  });
});
