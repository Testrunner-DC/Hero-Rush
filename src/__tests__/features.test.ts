import { ensureStarterDecks, saveDeckToLocal, getLocalDecks, deleteLocalDeck } from "../features/decks/localDecks";
import { DEFAULT_FILTERS, inRange, parseRangeValue } from "../features/cards/cardFilters";
import { afterEach, describe, it, expect, vi } from "vitest";
import {
  encodeDeck,
  decodeDeck,
  extractDeckCode,
  preconToDeck,
} from "../utils/deckCode";
import type { Deck, CardDatabase } from "@hero-rush/game-core/card";

describe("Feature 3: Power/Distance Multi-dimensional Filters (FilterSidebar)", () => {
  const applyPowerFilter = (card: { power?: string }, min: number | "all", max: number | "all") =>
    inRange(card.power, min, max);
  const applyDistanceFilter = (card: { r?: number }, min: number | "all", max: number | "all") =>
    inRange(card.r, min, max);

  it("FilterState type includes powerMin/powerMax/distanceMin/distanceMax fields", () => {
    // Verify FilterState interface (imported from FilterSidebar) has the fields
    // We check this by testing DEFAULT_FILTERS
    expect(DEFAULT_FILTERS).toHaveProperty("powerMin");
    expect(DEFAULT_FILTERS).toHaveProperty("powerMax");
    expect(DEFAULT_FILTERS).toHaveProperty("distanceMin");
    expect(DEFAULT_FILTERS).toHaveProperty("distanceMax");
    expect(DEFAULT_FILTERS.powerMin).toBe("all");
    expect(DEFAULT_FILTERS.powerMax).toBe("all");
    expect(DEFAULT_FILTERS.distanceMin).toBe("all");
    expect(DEFAULT_FILTERS.distanceMax).toBe("all");
  });

  it("战力筛选: passes when powerMin/powerMax are 'all'", () => {
    const card = { power: "500" };
    expect(applyPowerFilter(card, "all", "all")).toBe(true);
  });

  it("战力筛选: passes when power is within range", () => {
    const card = { power: "500" };
    expect(applyPowerFilter(card, 300, 700)).toBe(true);
  });

  it("战力筛选: fails when power is below powerMin", () => {
    const card = { power: "200" };
    expect(applyPowerFilter(card, 300, "all")).toBe(false);
  });

  it("战力筛选: fails when power is above powerMax", () => {
    const card = { power: "800" };
    expect(applyPowerFilter(card, "all", 700)).toBe(false);
  });

  it("战力筛选: excludes cards with no power", () => {
    const card = { power: undefined };
    expect(applyPowerFilter(card, 100, "all")).toBe(false);
    expect(applyPowerFilter(card, "all", 500)).toBe(false);
  });

  it("距离筛选: excludes cards with null R", () => {
    const card = {};
    expect(applyDistanceFilter(card, 0, "all")).toBe(false);
    expect(applyDistanceFilter(card, "all", 3)).toBe(false);
  });

  it("距离筛选: passes when R is within range", () => {
    const card = { r: 2 };
    expect(applyDistanceFilter(card, 0, 4)).toBe(true);
  });

  it("距离筛选: boundary values are inclusive", () => {
    const card = { r: 4 };
    expect(applyDistanceFilter(card, "all", 4)).toBe(true); // r <= distanceMax → passes
    expect(applyDistanceFilter(card, 4, "all")).toBe(true); // r >= distanceMin → passes
  });

  it("parseRangeValue: empty string → 'all'", () => {
    expect(parseRangeValue("")).toBe("all");
    expect(parseRangeValue("   ")).toBe("all");
  });

  it("parseRangeValue: valid number string → number", () => {
    expect(parseRangeValue("500")).toBe(500);
    expect(parseRangeValue("0")).toBe(0);
  });

  it("parseRangeValue: non-numeric string → 'all'", () => {
    expect(parseRangeValue("abc")).toBe("all");
  });

  it("DEFAULT_FILTERS reset clears powerMin/powerMax/distanceMin/distanceMax to 'all'", () => {
    expect(DEFAULT_FILTERS.powerMin).toBe("all");
    expect(DEFAULT_FILTERS.powerMax).toBe("all");
    expect(DEFAULT_FILTERS.distanceMin).toBe("all");
    expect(DEFAULT_FILTERS.distanceMax).toBe("all");
  });
});

// ============================================================
// Feature 4: Import/Export Deck Codes
// ============================================================

describe("Feature 4: Import/Export — deckCode utilities", () => {
  const sampleDeck: Deck = {
    name: "测试卡组",
    main_deck: [
      { card_no: "BP01-001", count: 3 },
      { card_no: "BP01-002", count: 2 },
    ],
    rush_deck: [
      { card_no: "BP01-R01", count: 1 },
    ],
    created_at: "2025-01-01T00:00:00.000Z",
  };

  it("encodeDeck produces a valid base64 string", () => {
    const code = encodeDeck(sampleDeck);
    expect(typeof code).toBe("string");
    expect(code.length).toBeGreaterThan(0);
    // Should not contain raw "|" (it's base64 encoded)
    expect(code).not.toContain("测试卡组");
  });

  it("encodeDeck → decodeDeck is a round-trip", () => {
    const code = encodeDeck(sampleDeck);
    const decoded = decodeDeck(code);
    expect(decoded).not.toBeNull();
    expect(decoded!.name).toBe("测试卡组");
    expect(decoded!.main_deck).toEqual(sampleDeck.main_deck);
    // Incomplete Rush selections use automatic resolution.
    expect(decoded!.rush_deck).toEqual([]);
  });

  it("decodeDeck creates valid created_at", () => {
    const code = encodeDeck(sampleDeck);
    const decoded = decodeDeck(code);
    expect(decoded!.created_at).toBeTruthy();
    expect(() => new Date(decoded!.created_at)).not.toThrow();
  });

  it("decodeDeck handles empty rush_deck", () => {
    const deck: Deck = {
      name: "无冲击卡组",
      main_deck: [{ card_no: "BP01-001", count: 1 }],
      rush_deck: [],
      created_at: "",
    };
    const code = encodeDeck(deck);
    const decoded = decodeDeck(code);
    expect(decoded!.rush_deck).toEqual([]);
  });

  it("decodeDeck handles empty main_deck", () => {
    const deck: Deck = {
      name: "空卡组",
      main_deck: [],
      rush_deck: [],
      created_at: "",
    };
    const code = encodeDeck(deck);
    const decoded = decodeDeck(code);
    expect(decoded!.main_deck).toEqual([]);
    expect(decoded!.rush_deck).toEqual([]);
  });

  it("decodeDeck returns null for invalid base64", () => {
    expect(decodeDeck("!!!invalid!!!")).toBeNull();
  });

  it("decodeDeck returns null for garbage input", () => {
    expect(decodeDeck("not-a-valid-code")).toBeNull();
  });

  it("encodeDeck preserves deck counts exactly", () => {
    const deck: Deck = {
      name: "计数测试",
      main_deck: [{ card_no: "SD01-001", count: 3 }],
      rush_deck: [],
      created_at: "",
    };
    const code = encodeDeck(deck);
    const decoded = decodeDeck(code);
    expect(decoded!.main_deck[0].count).toBe(3);
    // No explicit Rush selection.
    expect(decoded!.rush_deck).toEqual([]);
  });

  it("extractDeckCode: extracts code from URL with #deck= prefix", () => {
    const url = "https://example.com/marvel-tcg/#deck=BASE64CODE123";
    expect(extractDeckCode(url)).toBe("BASE64CODE123");
  });

  it("extractDeckCode: returns raw code unchanged when no #deck= prefix", () => {
    const raw = "RAW_BASE64_CODE";
    expect(extractDeckCode(raw)).toBe("RAW_BASE64_CODE");
  });

  it("extractDeckCode: handles trimmed input", () => {
    const input = "  #deck=MYCODE  ";
    expect(extractDeckCode(input)).toBe("MYCODE");
  });

  it("encodeDeck with special characters in name handles correctly", () => {
    const deck: Deck = {
      name: "钢铁侠·Mark 3",
      main_deck: [{ card_no: "BP01-001", count: 1 }],
      rush_deck: [],
      created_at: "",
    };
    const code = encodeDeck(deck);
    const decoded = decodeDeck(code);
    expect(decoded!.name).toBe("钢铁侠·Mark 3");
  });
});

describe("Feature 4: local storage operations", () => {
  const deck: Deck = { name: "Twin", main_deck: [{ card_no: "BP01-002", count: 1 }], rush_deck: [], created_at: "" };
  afterEach(() => vi.unstubAllGlobals());

  it("saves, replaces and deletes only the specified local deck", () => {
    const storage = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: storage.get.bind(storage), setItem: storage.set.bind(storage) });
    expect(getLocalDecks()).toEqual([]);
    expect(saveDeckToLocal(deck)).toEqual([deck]);
    const other = { ...deck, name: "Other" };
    saveDeckToLocal(other);
    const changed = { ...deck, description: "new" };
    expect(saveDeckToLocal(changed)).toEqual([changed, other]);
    expect(getLocalDecks()).toEqual([changed, other]);
    expect(deleteLocalDeck("Twin")).toEqual([other]);
    expect(getLocalDecks()).toEqual([other]);
  });

  it.each(["{", "null", "{}", "[null]", JSON.stringify([deck, { ...deck, main_deck: [null] }]),
    JSON.stringify([{ ...deck, rush_deck: "invalid" }])])("protects damaged local data %s", raw => {
    const setItem = vi.fn();
    vi.stubGlobal("localStorage", { getItem: () => raw, setItem });
    expect(getLocalDecks()).toEqual([]);
    expect(() => saveDeckToLocal(deck)).toThrow();
    expect(() => deleteLocalDeck(deck.name)).toThrow();
    expect(ensureStarterDecks([], {} as CardDatabase)).toEqual([]);
    expect(setItem).not.toHaveBeenCalled();
  });

  it("preconToDeck converts ID-list format to DeckEntry format", () => {
    const mockDb: CardDatabase = {
      total_cards: 2,
      total_variants: 2,
      packages: ["SD01"],
      attributes: { "1": { name: "科技", color: "#ff0000", en: "Tech" } },
      rarities: { "1": { code: "C", cn: "普通", color: "gray" } },
      cards: [
        {
          id: "SD01-001-C",
          card_no: "SD01-001",
          name: "测试卡A",
          card_type: 1,
          card_type_name: "角色",
          cost: 1,
          cost_name: "Lv1",
          attribute: 1,
          attribute_name: "科技",
          attribute_color: "#ff0000",
          pp_value: null,
          r: undefined,
          dp_value: null,
          power: "1000",
          signal_color: null,
          signal_color_text: null,
          feature: null,
          feature_text: null,
          effect: "",
          package: "SD01",
          package_short: "SD01",
          rarity: 1,
          rarity_code: "C",
          rarity_cn: "普通",
          rarity_color: "gray",
          image_url: "",
        },
        {
          id: "SD01-002-C",
          card_no: "SD01-002",
          name: "测试卡B",
          card_type: 1,
          card_type_name: "角色",
          cost: 2,
          cost_name: "Lv2",
          attribute: 1,
          attribute_name: "科技",
          attribute_color: "#ff0000",
          pp_value: null,
          r: undefined,
          dp_value: null,
          power: "2000",
          signal_color: null,
          signal_color_text: null,
          feature: null,
          feature_text: null,
          effect: "",
          package: "SD01",
          package_short: "SD01",
          rarity: 1,
          rarity_code: "C",
          rarity_cn: "普通",
          rarity_color: "gray",
          image_url: "",
        },
      ],
      card_groups: {},
    };

    const result = preconToDeck(
      {
        name: "预组SD01",
        card_type: 1,
        format: "standard",
        cards: ["SD01-001-C", "SD01-001-C", "SD01-002-C"],
        source: "SD01",
      },
      mockDb
    );

    expect(result.name).toBe("预组SD01");
    expect(result.main_deck.length).toBe(2); // two unique card_nos
    expect(result.rush_deck).toEqual([]);
    // SD01-001 appears twice → count 2
    const card1 = result.main_deck.find(e => e.card_no === "SD01-001");
    expect(card1!.count).toBe(2);
    // SD01-002 appears once → count 1
    const card2 = result.main_deck.find(e => e.card_no === "SD01-002");
    expect(card2!.count).toBe(1);
  });
});
