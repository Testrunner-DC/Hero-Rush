import type { Deck, DeckEntry, CardDatabase } from "@hero-rush/game-core/card";
import type { DeckPrintEntry } from "../features/decks/deckPrints";
import { inspectMhrCompact } from "./mhrCompact";

export const STARTER_PRECON_PATHS = [
  "/precon_sd01.json",
  "/precon_sd02.json",
  "/precon_sd03.json",
  "/precon_sd04.json",
] as const;

/**
 * Encode a deck into a compact base64 string for URL sharing.
 * Format: name|card_no:count,card_no:count,...
 * Only explicit Rush lists need a suffix.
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
  const title = (deck.name || "未命名卡组").replace(/%/g, "%25").replace(/\|/g, "%7C");
  const raw = `${title}|${main}${suffix}${art.length ? "|art=" + art.join(",") : ""}`;
  return btoa(unescape(encodeURIComponent(raw)));
}

export function deckShareLink(deck: Deck, origin: string): string {
  return origin + "/builder#deck=" + encodeDeck(deck);
}

export async function copyDeckText(text: string, fallback: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    window.prompt(fallback, text);
    return false;
  }
}

export function decodeDeck(code: string): Deck | null {
  return inspectDeckCode(code).deck;
}

export function inspectDeckCode(code: string): { deck: Deck | null; unsupported: string[] } {
  const compact = inspectMhrCompact(code);
  if (compact && "unsupported" in compact) return { deck: null, unsupported: compact.unsupported };
  return { deck: compact ?? decodeHraDeck(code), unsupported: [] };
}

function validPrintId(value: unknown): value is string {
  return typeof value === "string" && /^[\p{L}\p{N}_（）.()-]{1,96}$/u.test(value);
}

function decodeHraDeck(code: string): Deck | null {
  try {
    const raw = decodeURIComponent(escape(atob(code)));
    // A compact token with a typo can still be valid base64. Never treat
    // arbitrary decoded bytes as a named empty deck.
    if (!raw.includes("|")) return null;
    const parts = raw.split("|");
    const art = parts.length >= 3 && parts[parts.length - 1].startsWith("art=") ? parts.pop()!.slice(4) : "";
    const rush = parts.length >= 3 && parts[parts.length - 1].startsWith("rush=") ? parts.pop()!.slice(5) : "";
    if (parts.length !== 2) return null;
    const [title, main] = parts;
    const name = decodeURIComponent(title) || "未命名卡组";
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

// Check shape before expanding copies or rendering the library. Construction
// legality stays in deckBuilding so incomplete drafts can still be edited.
export function isDeckEntries(value: unknown): value is DeckEntry[] {
  return Array.isArray(value) && value.every(entry => entry && typeof entry.card_no === "string"
    && entry.card_no.length > 0 && Number.isSafeInteger(entry.count) && entry.count > 0 && entry.count <= 50);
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
 * Groups cards by card_no and counts duplicates in each deck.
 */
export function preconToDeck(precon: PreconDeckData, db: CardDatabase, rushCards: readonly string[] = []): Deck {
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
  const rushCounts = new Map<string, number>();
  for (const id of rushCards) {
    const cardNo = idToCardNo.get(id);
    if (!cardNo) throw new Error(`Unknown starter Rush print: ${id}`);
    rushCounts.set(cardNo, (rushCounts.get(cardNo) ?? 0) + 1);
  }

  return {
    name: precon.name,
    main_deck,
    rush_deck: Array.from(rushCounts, ([card_no, count]) => ({ card_no, count })),
    created_at: new Date().toISOString(),
  };
}

/**
 * Extract a deck code from user input.
 * Keep literal + in HRA base64. For MHR links unwrap the URL parameter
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
