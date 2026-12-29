import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import type { CardDatabase, Deck } from "@hero-rush/game-core/card";
import { analyzeDeck } from "../features/decks/deckAnalysis";
import { availableDeckName, externalDeckName } from "../features/decks/localDecks";
import { indexLibrary, libraryItem, publishedItem, searchLibrary, type PublishedDeck } from "../features/decks/deckLibrary";
import { DEFAULT_FILTERS, filterCardGroups } from "../features/cards/cardFilters";
import { cardTextFor } from "../i18n/cardText";
import { deckShareLink, decodeDeck, extractDeckCode, preconToDeck } from "../utils/deckCode";
import { groupCardVariants } from "../utils/cardVariants";
import { deckPublisher } from "../services/deckService";
import { executePlatformCommandV1 } from "../transport/supabase/platformCommand";

vi.mock("../transport/supabase/client", () => ({ supabase: {} }));
vi.mock("../transport/supabase/platformCommand", () => {
  let id = 0;
  return { createPlatformCommandId: () => String(++id), executePlatformCommandV1: vi.fn() };
});

const db: CardDatabase = JSON.parse(readFileSync(new URL("../../public/cards.json", import.meta.url), "utf8"));
const map = new Map(groupCardVariants(db.cards).map(g => [g.cardNo, g.lowest]));
import { latestVersions, versionDiff } from "../features/decks/versions";
const sample = map.get("SD01-001")!;
const row: PublishedDeck = {
  series_id:"cloud",revision:1,
  id: "cloud", user_id: "other", title: "Fusion", description: "Team", version: 1, is_published: true,
  created_at: "2026-02-02", updated_at: "", users: { nickname: "Pilot", avatar_url: null },
  cards_json: JSON.stringify([{ card_no: sample.card_no, count: 2 }]),
};
const publicDeck = publishedItem(row, map, "unknown")!;
const deck = publicDeck.deck;

describe("Deck sources, filters and sharing", () => {
  it("keeps one latest card per series and compares both sections including artwork",()=>{
    const newer={...row,id:"second",revision:2};
    const other={...row,id:"other",series_id:"other"};
    expect(latestVersions([newer,other,row])).toEqual([newer,other]);
    expect(versionDiff(deck,deck)).toEqual([]);
    const rush=[{card_no:"SD01-019",count:9,printId:"SD01-019-U"}];
    expect(versionDiff(deck,{...deck,main_deck:[],rush_deck:rush})).toEqual(["主 SD01-001 -2","冲击 SD01-019-U +9"]);
  });
  it.each(["{", "null", "{}", "[null]", '[{"card_no":"X","count":0}]', '[{"card_no":"X","count":1.5}]',
    '[{"card_no":"X","count":1e9}]', '[{"card_no":"X","count":50},{"card_no":"Y","count":1}]'])(
    "does not display partial or malformed lists %s", cards_json => {
      expect(publishedItem({ ...row, cards_json }, map, "unknown")).toBeNull();
    });
  it("does not display a private deck even if the response includes it", () => {
    expect(publishedItem({ ...row, is_published: false }, map, "unknown")).toBeNull();
  });
  it.each(["en", "zh", "th"] as const)("filters by author, translation, color and original number in %s", locale => {
    const starter = libraryItem({ ...deck, name: "Starter", created_at: "2026-01-01", author_nickname: "" }, "precon", map);
    const index = indexLibrary([publicDeck, starter], map, locale, c => cardTextFor(locale, c));
    expect(searchLibrary(index, " PiLot ", sample.attribute, "featured")).toEqual([publicDeck]);
    expect(searchLibrary(index, cardTextFor(locale, sample).name, "all", "featured")).toEqual([starter, publicDeck]);
    expect(searchLibrary(index, sample.card_no, "all", "newest")).toEqual([publicDeck, starter]);
    expect(searchLibrary(index, "Pilot", sample.attribute + 1, "name")).toEqual([]);
    expect(index.rows[0].item).toBe(publicDeck);
  });
  it("reserves a fresh name for imports even with gaps in the numbering", () => {
    const existing = ["Twin", "Twin 2", "Twin 4"].map(name => ({ ...deck, name }));
    expect(availableDeckName("Twin", existing)).toBe("Twin 3");
    expect(availableDeckName("Team", existing)).toBe("Team");
  });
  it("restores the original name only when main cards, Rush and artwork still match", () => {
    const art = { ...deck.main_deck[0], printId: "SD01-001-SEC" };
    expect(externalDeckName({ ...deck }, [deck], "New")).toBe("Fusion");
    expect(externalDeckName({ ...deck, main_deck: [art] }, [deck], "New")).toBe("Fusion 2");
    expect(externalDeckName({ ...deck, rush_deck: [{ card_no: "BP01-121", count: 9 }] }, [deck], "New")).toBe("Fusion 2");
  });
  it("round trips a mixed-language title, explicit Rush and both print choices", () => {
    const source = { ...deck, name: "泰 | ทดสอบ", main_deck: [{ card_no: "SD01-001", count: 1, printId: "SD01-001-SEC" }],
      rush_deck: [{ card_no: "BP01-121", count: 9, printId: "BP01-121-SEC" }] };
    const link = deckShareLink(source, "https://example.test");
    expect(new URL(link).pathname).toBe("/builder");
    expect(decodeDeck(extractDeckCode(link))).toMatchObject({
      name: source.name, main_deck: source.main_deck, rush_deck: source.rush_deck,
    });
  });
  it("filters prints before grouping and keeps real zeroes and translated effects searchable", () => {
    const zero = { ...sample, power: "0", r: 0, rarity: 9, id: "zero" };
    const cards = [zero, { ...zero, id: "low", rarity: 1 }, { ...zero, id: "empty", r: undefined, power: "" }];
    const original = [...cards];
    const found = filterCardGroups(cards, { ...DEFAULT_FILTERS, powerMax: 0, distanceMax: 0, selectedRarities: [9],
      selectedAttrs: [zero.attribute], selectedCosts: [zero.cost], search: "  Target " }, "th",
      () => ({ name: "", effect: "", englishEffect: "Select target" }));
    expect(found).toEqual([{ cardNo: zero.card_no, variants: [zero], lowest: zero }]);
    expect(cards).toEqual(original);
  });
});

describe("Deck details and construction", () => {
  it.each([1, 2, 3, 4])("counts each SD0%i main copy once and validates the independent Rush list", n => {
    const starter = preconToDeck(JSON.parse(readFileSync(new URL(`../../public/precon_sd0${n}.json`, import.meta.url), "utf8")), db);
    const stats = analyzeDeck(starter, map, db);
    expect(stats.valid).toBe(true);
    expect(stats.cards).toHaveLength(18);
    expect(stats.cards.reduce((sum, stack) => sum + stack.count, 0)).toBe(50);
    expect(stats.lvAttrDistribution.reduce((sum, b) => sum + b.total, 0)).toBe(50);
    expect(stats.attrDistribution.reduce((sum, b) => sum + b.count, 0)).toBe(50);
    const invalid = analyzeDeck({ ...starter, rush_deck: [{ card_no: sample.card_no, count: 9 }] }, map, db);
    expect(invalid.valid).toBe(false);
    expect(invalid.cards).toEqual(stats.cards);
  });
  it("distinguishes missing stats from zero, counts split traits, and rejects fifty identical cards", () => {
    const cards = new Map([[sample.card_no, { ...sample, r: 0, power: "0", feature_text: "A / B" }],
      ["C", { ...sample, card_no: "C", r: undefined, power: "", feature_text: "A" }]]);
    const mixed: Deck = { ...deck, main_deck: [...deck.main_deck, { card_no: "C", count: 1 }] };
    const stats = analyzeDeck(mixed, cards, db);
    expect(stats.distanceDistribution).toMatchObject([{ pp: 0, total: 2 }]);
    expect(stats.powerDistribution).toMatchObject([{ pw: 0, total: 2 }]);
    expect(stats.featureDistribution).toMatchObject([{ feature: "A", total: 3 }, { feature: "B", total: 2 }]);
    expect(analyzeDeck({ ...deck, main_deck: [{ card_no: sample.card_no, count: 50 }] }, map, db).valid).toBe(false);
  });
  it("leaves empty and unknown card lists invalid and safe to view", () => {
    for (const main_deck of [[], [{ card_no: "unknown", count: 2 }]]) {
      const stats = analyzeDeck({ ...deck, main_deck }, map, db);
      expect(stats.valid).toBe(false);
      expect(stats.cards).toEqual([]);
      expect(stats.attrDistribution).toEqual([]);
      expect(stats.lvAttrDistribution.every(bar => bar.total === 0)).toBe(true);
    }
  });
});

it("coalesces pending submissions and reuses the command only on unchanged retry", async () => {
  const send = vi.mocked(executePlatformCommandV1);
  send.mockRejectedValueOnce(new Error("network")).mockResolvedValue({ data: { id: "ok" }, error: null });
  const publish = deckPublisher("owner", deck.main_deck);
  const request = publish("Title", "");
  expect(publish("Title", "")).toBe(request);
  await expect(request).rejects.toThrow("network");
  await expect(publish("Title", "")).resolves.toBe(true);
  await publish("Title", "changed");
  expect(send).toHaveBeenCalledTimes(3);
  const [first, retry, changed] = send.mock.calls.map(([command]) => command);
  expect(first.scope).toBe("decks:owner");
  expect(retry).toEqual(first);
  expect(changed.commandId).not.toBe(first.commandId);
});
