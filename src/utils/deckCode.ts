import type { Deck, DeckEntry, CardDatabase } from "../types/card";
import type { DeckPrintEntry } from "../features/decks/deckPrints";
import { inspectMhrCompact } from "./mhrCompact";

const LOCAL_DECKS_KEY = "marvel-tcg-decks";
const STARTER_DECKS_MARKER_KEY = "hero-rush-starter-decks-v1";

export const STARTER_PRECON_PATHS = [
  "/precon_sd01.json",
  "/precon_sd02.json",
  "/precon_sd03.json",
  "/precon_sd04.json",
] as const;

/**
 * Encode a deck into a compact base64 string for URL sharing.
 * Format: name|card_no:count,card_no:count,...
 * Keep automatic Rush decks byte-compatible. Explicit lists use an optional suffix.
 */
export function encodeDeck(deck: Deck): string {
  const main = deck.main_deck.map((e) => `${e.card_no}:${e.count}`).join(",");
  const rush = deck.rush_deck ?? [];
  const explicit = rush.length > 0 && rush.every(e => Number.isInteger(e.count) && e.count > 0)
    && rush.reduce((sum, e) => sum + e.count, 0) === 9;
  const suffix = explicit ? "|rush=" + rush.map(e => e.card_no + ":" + e.count).join(",") : "";
  // Index by entry, not by expanded copy. No extra bytes for default artwork.
  const art = [...deck.main_deck, ...(explicit ? rush : [])].flatMap((entry: DeckPrintEntry, index) =>
    validPrintId(entry.printId) ? [index + ":" + entry.printId] : []);
  const raw = `${deck.name || "未命名卡组"}|${main}${suffix}${art.length ? "|art=" + art.join(",") : ""}`;
  return btoa(unescape(encodeURIComponent(raw)));
}

export function decodeDeck(code: string): Deck | null {
  return inspectDeckCode(code).deck;
}

export function inspectDeckCode(code: string): { deck: Deck | null; unsupported: string[] } {
  const compact = inspectMhrCompact(code);
  if (compact && "unsupported" in compact) return { deck: null, unsupported: compact.unsupported };
  return { deck: compact ?? decodeLegacyDeck(code), unsupported: [] };
}

function validPrintId(value: unknown): value is string {
  return typeof value === "string" && /^[\p{L}\p{N}_（）.()-]{1,96}$/u.test(value);
}

function decodeLegacyDeck(code: string): Deck | null {
  try {
    const raw = decodeURIComponent(escape(atob(code)));
    // A compact token with a typo can still be valid base64. Never treat
    // arbitrary decoded bytes as a named empty deck.
    if (!raw.includes("|")) return null;
    const parts = raw.split("|");
    const art = parts.length >= 3 && parts[parts.length - 1].startsWith("art=") ? parts.pop()!.slice(4) : "";
    const rush = parts.length >= 3 && parts[parts.length - 1].startsWith("rush=") ? parts.pop()!.slice(5) : "";
    // Legacy links can end in |rush entries. Keep that layout when the
    // preceding field is a deck, otherwise a literal | belongs to the title.
    const previous = parts[parts.length - 2];
    const last = parts[parts.length - 1];
    if (parts.length > 2 && (/^[A-Z]+\d+-[^:|,]+:\d+/.test(previous)
        || (!previous && /^[A-Z]+\d+-R\d+:/.test(last)))) parts.pop();
    const main = parts.pop() ?? "";
    const name = parts.join("|") || "未命名卡组";
    const parseEntries = (str: string): DeckEntry[] => {
      if (!str) return [];
      return str
        .split(",")
        .filter(Boolean)
        .map((pair) => {
          const [card_no, count, extra] = pair.split(":");
          if (!card_no || extra !== undefined || !/^[1-9]\d*$/.test(count) || Number(count) > 50) {
            throw new Error("Invalid deck entry");
          }
          return { card_no, count: Number(count) };
        });
    };
    const main_deck = parseEntries(main);
    const rush_deck = parseEntries(rush);
    const combined: DeckPrintEntry[] = [...main_deck, ...rush_deck];
    if (art) for (const token of art.split(",")) {
      const [index, printId, extra] = token.split(":");
      const entry = combined[Number(index)];
      if (entry && /^\d+$/.test(index) && extra === undefined && validPrintId(printId)) entry.printId = printId;
    }
    return {
      name,
      main_deck,
      rush_deck,
      created_at: new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function saveDeckToLocal(deck: Deck): void {
  const decks = getLocalDecks();
  const idx = decks.findIndex((d) => d.name === deck.name);
  if (idx >= 0) {
    decks[idx] = deck;
  } else {
    decks.push(deck);
  }
  localStorage.setItem(LOCAL_DECKS_KEY, JSON.stringify(decks));
}

export function getLocalDecks(): Deck[] {
  try {
    const raw = localStorage.getItem(LOCAL_DECKS_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function deleteLocalDeck(name: string): void {
  const decks = getLocalDecks().filter((d) => d.name !== name);
  localStorage.setItem(LOCAL_DECKS_KEY, JSON.stringify(decks));
}

/** Precon deck data format as stored in public/precon_sdXX.json files. */
export interface PreconDeckData {
  name: string;
  card_type: number;   // 1=character, 2=impact
  format: string;
  cards: string[];     // Array of card IDs (e.g., "SD01-001-SEC")
  source: string;
}

/**
 * Convert a precon deck (ID list format) into a standard Deck (DeckEntry format).
 * Groups cards by card_no and counts duplicates.
 * rush_deck is always empty (impact cards are display-only).
 */
export function preconToDeck(precon: PreconDeckData, db: CardDatabase): Deck {
  // Build id -> card_no lookup for efficient resolution
  const idToCardNo = new Map<string, string>();
  for (const card of db.cards) {
    idToCardNo.set(card.id, card.card_no);
  }

  const counts: Record<string, number> = {}; // card_no -> count
  let unresolved = 0;

  for (const id of precon.cards) {
    let cardNo = idToCardNo.get(id);
    if (!cardNo) {
      // Fallback: extract card_no from id pattern (e.g., "SD01-001-SEC" -> "SD01-001")
      const parts = id.split("-");
      if (parts.length >= 3) {
        cardNo = parts.slice(0, 2).join("-");
      } else {
        cardNo = id;
      }
      unresolved++;
    }
    counts[cardNo] = (counts[cardNo] || 0) + 1;
  }

  if (unresolved > 0) {
    console.warn(
      `preconToDeck: ${unresolved} card(s) not found in database for "${precon.name}", using fallback card_no extraction`
    );
  }

  const main_deck: DeckEntry[] = Object.entries(counts).map(([card_no, count]) => ({
    card_no,
    count,
  }));

  return {
    name: precon.name,
    main_deck,
    rush_deck: [],
    created_at: new Date().toISOString(),
  };
}

/**
 * Give a new local player the four official starter decks exactly once.
 * Existing players keep their own deck list untouched, and deleted starters
 * stay deleted because the marker is retained after first initialization.
 */
export function ensureStarterDecks(precons: PreconDeckData[], db: CardDatabase): Deck[] {
  let decks = getLocalDecks();
  try {
    if (localStorage.getItem(STARTER_DECKS_MARKER_KEY) === "1") return decks;
    if (decks.length === 0) {
      decks = precons.map((precon) => preconToDeck(precon, db));
      localStorage.setItem(LOCAL_DECKS_KEY, JSON.stringify(decks));
    }
    localStorage.setItem(STARTER_DECKS_MARKER_KEY, "1");
  } catch {
    // Browsers with blocked localStorage can still use the in-memory editor.
  }
  return decks;
}

/**
 * Extract a deck code from user input.
 * Keep literal + in legacy base64. For MHR links unwrap the URL parameter
 * once, leaving the separately encoded title for the compact decoder.
 */
export function extractDeckCode(input: string): string {
  const trimmed = input.trim();
  const match = trimmed.match(/#deck=([^&#]*)/) ?? trimmed.match(/[?&](?:deck|code)=([^&#]*)/);
  if (!match) return trimmed;
  const value = match[1];
  if (value.startsWith("1|")) return value;
  try {
    return decodeURIComponent(value);
  } catch {
    return "";
  }
}
