import type { CardDatabase, Deck } from "@hero-rush/game-core/card";
import type { DeckPrintEntry } from "./deckPrints";
import { isDeckEntries, preconToDeck } from "../../utils/deckCode";
import type { loadStarters } from "./starters";

const LOCAL_DECKS_KEY = "marvel-tcg-decks";
const STARTER_DECKS_MARKER_KEY = "hero-rush-starter-decks-v1";

export function availableDeckName(base: string, decks: readonly Deck[]): string {
  const existing = new Set(decks.map(deck => deck.name));
  let name = base;
  for (let suffix = 2; existing.has(name); suffix++) name = base + " " + suffix;
  return name;
}

function sameEntries(left: DeckPrintEntry[] = [], right: DeckPrintEntry[] = []) {
  return left.length === right.length && left.every((entry, i) => entry.card_no === right[i].card_no
    && entry.count === right[i].count && entry.printId === right[i].printId);
}

// Opening an unchanged share restores the original. Explicitly importing it
// as another saved deck always uses availableDeckName, even for identical lists.
export function externalDeckName(deck: Deck, decks: readonly Deck[], untitled: string): string {
  const base = deck.name.trim() || untitled;
  const saved = decks.find(item => item.name === base);
  if (!saved || (sameEntries(saved.main_deck, deck.main_deck)
    && sameEntries(saved.rush_deck ?? [], deck.rush_deck ?? []))) return base;
  return availableDeckName(base, decks);
}

function hasDeckShape(deck: Deck) {
  return deck && typeof deck.name === "string" && isDeckEntries(deck.main_deck)
    && (deck.rush_deck == null || isDeckEntries(deck.rush_deck));
}

function readLocalDecks(): Deck[] {
  const raw = localStorage.getItem(LOCAL_DECKS_KEY);
  if (raw == null) return [];
  const decks: unknown = JSON.parse(raw);
  if (!Array.isArray(decks) || !decks.every(hasDeckShape)) {
    throw new Error("Unreadable saved decks");
  }
  return decks;
}

export function saveDeckToLocal(deck: Deck): Deck[] {
  const decks = readLocalDecks();
  if (!hasDeckShape(deck)) throw new Error("Invalid deck");
  const idx = decks.findIndex((d) => d.name === deck.name);
  if (idx >= 0) {
    decks[idx] = { ...deck, created_at: decks[idx].created_at || deck.created_at };
  } else {
    decks.push(deck);
  }
  localStorage.setItem(LOCAL_DECKS_KEY, JSON.stringify(decks));
  return decks;
}

export function getLocalDecks(): Deck[] {
  try {
    return readLocalDecks();
  } catch {
    return [];
  }
}

export function deleteLocalDeck(name: string): Deck[] {
  const decks = readLocalDecks().filter((d) => d.name !== name);
  localStorage.setItem(LOCAL_DECKS_KEY, JSON.stringify(decks));
  return decks;
}

/**
 * Give a new local player the starter decks exactly once.
 * Existing players keep their own deck list untouched, and deleted starters
 * stay deleted because the marker is retained after first initialization.
 */
export function ensureStarterDecks(starters: Awaited<ReturnType<typeof loadStarters>>, db: CardDatabase): Deck[] {
  let decks: Deck[] = [];
  try {
    decks = readLocalDecks();
    if (localStorage.getItem(STARTER_DECKS_MARKER_KEY) === "1") return decks;
    if (decks.length === 0) {
      decks = starters.map(({ precon, rushCards }) => preconToDeck(precon, db, rushCards));
      localStorage.setItem(LOCAL_DECKS_KEY, JSON.stringify(decks));
    }
    localStorage.setItem(STARTER_DECKS_MARKER_KEY, "1");
  } catch {
    // Browsers with blocked localStorage can still use the in-memory editor.
  }
  return decks;
}
