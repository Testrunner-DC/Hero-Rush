import { ensureStarterDecks } from "../features/decks/localDecks";
import { loadStarters } from "../features/decks/starters";
import { localBattleDecksV2 } from "../battle-v2/decksV2";
import { validateDeckSelectionV2 } from "../../server/src/matchmaking/deckValidationV2";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CardDatabase } from "@hero-rush/game-core/card";
import { STARTER_PRECON_PATHS, type PreconDeckData } from "../utils/deckCode";

const publicFile = (name: string) => new URL(`../../public/${name}`, import.meta.url);
const database = JSON.parse(readFileSync(publicFile("cards.json"), "utf8")) as CardDatabase;
const knownIds = new Set(database.cards.map((card) => card.id));
const precons = [1, 2, 3, 4].map((number) => JSON.parse(readFileSync(publicFile(`precon_sd0${number}.json`), "utf8")) as PreconDeckData);
const cardMap = new Map(database.cards.slice().sort((a, b) => b.rarity - a.rarity).map(card => [card.card_no, card]));

function loadFixtureStarters() {
  vi.stubGlobal("fetch", async (path: string) => Response.json(precons[STARTER_PRECON_PATHS.findIndex(file => file === path)]));
  return loadStarters(database);
}

function memoryStorage(initial: Record<string, string> = {}): Storage {
  const values = new Map(Object.entries(initial));
  return {
    get length() { return values.size; },
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    key: (index) => [...values.keys()][index] ?? null,
    removeItem: (key) => { values.delete(key); },
    setItem: (key, value) => { values.set(key, value); },
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("official SD01-SD04 starter decks", () => {
  for (const number of [1, 2, 3, 4]) {
    const code = `SD0${number}`;
    it(`${code} matches the supplied 50-card construction`, () => {
      const precon = JSON.parse(readFileSync(publicFile(`precon_sd0${number}.json`), "utf8")) as PreconDeckData;
      const counts = new Map<string, number>();
      precon.cards.forEach((id) => counts.set(id, (counts.get(id) || 0) + 1));

      expect(precon.cards).toHaveLength(50);
      expect([...counts.keys()]).toHaveLength(18);
      expect(precon.cards.every((id) => knownIds.has(id))).toBe(true);
      expect(counts.get(`${code}-001-UR`)).toBe(1);
      expect(counts.get(`${code}-002-GR`)).toBe(2);
      expect(counts.get(`${code}-003-GR`)).toBe(2);
      for (const cardNumber of [4, 5, 6]) {
        expect(counts.get(`${code}-${String(cardNumber).padStart(3, "0")}-SR`)).toBe(3);
      }
      for (let cardNumber = 7; cardNumber <= 18; cardNumber += 1) {
        expect(counts.get(`${code}-${String(cardNumber).padStart(3, "0")}-R`)).toBe(3);
      }
    });
  }

});

describe("shared starter decks", () => {
  it("seeds six legal decks once and lists each only once in the lobby", async () => {
    vi.stubGlobal("localStorage", memoryStorage());
    const starters = await loadFixtureStarters();
    const local = ensureStarterDecks(starters, database);
    const lobby = localBattleDecksV2(database, cardMap, local);
    expect(starters.map(({ series }) => series)).toEqual(["SD01", "SD02", "SD03", "SD04", "SD05", "SD06"]);
    expect(local.map(({ name }) => name)).toEqual(lobby.map(({ name }) => name));
    expect(lobby).toHaveLength(starters.length);
    expect(localBattleDecksV2(database, cardMap, [])).toEqual([]);
    expect(lobby.map(d=>d.name)).toEqual(starters.map(s=>s.precon.name));
    for (const [index, { series }] of starters.entries()) {
      expect(local[index].rush_deck).toEqual([{ card_no: `${series}-019`, count: 9 }]);
      const { mainDeck: deck, rushDeck } = lobby[index];
      expect(validateDeckSelectionV2({ deck, rushDeck }, database, true)).toEqual({ deck, rushDeck });
    }
    expect(ensureStarterDecks(starters, database)).toEqual(local);

    localStorage.setItem("marvel-tcg-decks", "[]");
    expect(ensureStarterDecks(starters, database)).toEqual([]);
  });

  it("preserves an existing player's custom decks", async () => {
    const existing = [{ name: "我的测试卡组", main_deck: [], rush_deck: [], created_at: "2026-08-29" }];
    vi.stubGlobal("localStorage", memoryStorage({ "marvel-tcg-decks": JSON.stringify(existing) }));
    expect(ensureStarterDecks(await loadFixtureStarters(), database)).toEqual(existing);
  });
});
