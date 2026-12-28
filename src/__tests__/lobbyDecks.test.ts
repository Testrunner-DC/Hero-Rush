import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { practiceLineups } from "../features/decks/practiceLineups";
import { localBattleDecksV2, lobbyDeckOptions } from "../battle-v2/decksV2";
import { decodeDeck, encodeDeck, preconToDeck } from "../utils/deckCode";
import type { CardDatabase, Deck } from "@hero-rush/game-core/card";
import { validateDeckSelectionV2 } from "../../server/src/matchmaking/deckValidationV2";

const db: CardDatabase = JSON.parse(readFileSync(new URL("../../public/cards.json", import.meta.url), "utf8"));
const starter = preconToDeck(JSON.parse(readFileSync(new URL("../../public/precon_sd01.json", import.meta.url), "utf8")), db);
const byNumber = new Map(db.cards.slice().sort((a, b) => b.rarity - a.rarity).map(card => [card.card_no, card]));
const convert = (deck: Deck) => localBattleDecksV2(db, byNumber, [deck])[0];

describe("lobby deck selection", () => {
  it("offers two legal HRA training lists separately from official starters and saved decks", () => {
    const lists = practiceLineups(db.cards);
    expect(lists.map(d => d.id)).toEqual(["practice:SD05", "practice:SD06"]);
    for (const d of lists) {
      const series = d.id.slice(9);
      const list = { deck: d.mainDeck, rushDeck: d.rushDeck };
      expect(validateDeckSelectionV2(list, db, true)).toEqual(list);
      expect(d.source).toBe("practice");
      expect(new Set(d.mainDeck)).toHaveLength(18);
      expect(d.mainDeck.every(id => id.startsWith(series + "-"))).toBe(true);
      expect(d.rushDeck).toEqual(Array(9).fill(series + "-019-C"));
      expect(d.color).toBe(db.attributes[series === "SD05" ? "6" : "5"].color);
    }
    expect(practiceLineups(db.cards.filter(c => c.card_no !== "SD05-004"))).toEqual([lists[1]]);
  });

  it.each(["PB01-001", "TB01-001"])("keeps %s playable first or last, including edited starters with the original name", card_no => {
    const replacement = { card_no, count: 1 };
    const rest = starter.main_deck.slice(1);
    const first = convert({ ...starter, main_deck: [replacement, ...rest] });
    const last = convert(decodeDeck(encodeDeck({ ...starter, main_deck: [...rest, replacement] }))!);
    const original = convert(starter);
    const official = { ...original, id: "official:SD01", source: "official" as const };
    expect(first.id).toBe(last.id);
    expect(first.rushDeck).toEqual(Array(9).fill("SD01-019-U"));
    expect(first.rushDeck).toEqual(last.rushDeck);
    expect(lobbyDeckOptions([official], [original])).toEqual([official]);
    expect(lobbyDeckOptions([official], [first])).toEqual([official, first]);
    for (const option of [first, last]) {
      const snapshot = { deck: option.mainDeck, rushDeck: option.rushDeck };
      expect(validateDeckSelectionV2(snapshot, db, true)).toEqual(snapshot);
    }
  });

  it("retains nine explicitly selected Rush cards through a code and rejects incomplete lists", () => {
    const rush_deck = [{ card_no: "SD02-019", count: 6 }, { card_no: "SD03-019", count: 3 }];
    const decoded = decodeDeck(encodeDeck({ ...starter, name: "A|B", rush_deck }))!;
    expect(decoded.name).toBe("A|B");
    expect(decoded.rush_deck).toEqual(rush_deck);
    expect(convert(decoded).rushDeck).toEqual([...Array(6).fill("SD02-019-U"), ...Array(3).fill("SD03-019-U")]);
    expect(convert({ ...starter, rush_deck: rush_deck.slice(0, 1) }).problem).toBe("rush");
    const wrongType = { ...starter, rush_deck: [{ card_no: "SD01-001", count: 9 }] };
    expect(convert(wrongType).problem).toBe("rush");
    expect(convert({ ...wrongType, rush_deck: [] }).rushDeck).toEqual(Array(9).fill("SD01-019-U"));
  });

  it("shows the issue before expanding unknown, invalid, missing or excessive entries", () => {
    const incomplete = starter.main_deck.slice(1);
    for (const [card_no, count, problem] of [
      ["ABSENT", 1, "entry"], ["SD01-019", 1, "entry"], ["SD01-001", -1, "entry"],
      ["SD01-001", 1e12, "size"], ["SD01-004", 1, "copies"],
    ] as const) {
      const option = convert({ ...starter, main_deck: [...incomplete, { card_no, count }] });
      expect(option.problem).toBe(problem);
      expect(option.mainDeck).toEqual([]);
    }
    expect(convert({ ...starter, main_deck: incomplete }).problem).toBe("size");
    expect(decodeDeck(btoa("test|SD01-001:0"))).toBeNull();
    expect(decodeDeck(btoa("test|SD01-001:1x"))).toBeNull();
  });
});
