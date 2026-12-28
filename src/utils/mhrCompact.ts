import { reprintNumbers as equivalents } from "@hero-rush/game-core/client";
import expansionNumbers from "./expansionNumbers.json";
import type { Deck } from "@hero-rush/game-core/card";

// Compatible with aaronht88/marvel-hero-rush-deck (MIT, see /THIRD_PARTY_NOTICES.txt).
// Keep the wire order stable even for series not yet in our catalog.
const series = [
  "BP01", "SD01", "SD02", "SD03", "SD04", "EB01", "PB01", "TB01", "SP01",
  "SD05", "SD06", "LP01", "PB02", "CB01", "TR02", "BP02", "TB02",
];

// A small synchronous index avoids fetching the catalog again for pasted links.
// mhrCompact.test.ts checks both the ranges and shared names against cards.json.
const characters: Record<string, [number, number]> = {
  BP01: [1, 120], SD01: [1, 18], SD02: [1, 18], SD03: [1, 18], SD04: [1, 18],
  EB01: [6, 9], PB01: [1, 11], TB01: [1, 1], SP01: [1, 80],
};

// Starter cards 014–018 share names with these BP01 cards, in order.
const reprints: Record<string, number[]> = {
  SD01: [18, 20, 23, 25, 26],
  SD02: [53, 57, 59, 60, 56],
  SD03: [83, 80, 81, 87, 85],
  SD04: [119, 111, 115, 114, 118],
};

// 201.7: same full name limits copies even when the printed effects differ.
const sharedNames: Record<string, string> = { "EB01-014": "SP01-065", "LP01-056": "SD04-002" };

export function decodeMhrCompact(input: string): Deck | null {
  const result = inspectMhrCompact(input);
  return result && "main_deck" in result ? result : null;
}

export function inspectMhrCompact(input: string): Deck | { unsupported: string[] } | null {
  // A compact code may have a URI-encoded title. The card list is mandatory.
  let body = input;
  let name = "MHR Deck";
  if (input.startsWith("1|")) {
    const end = input.indexOf("|", 2);
    if (end === -1) return null;
    try {
      name = decodeURIComponent(input.slice(2, end)).trim();
    } catch {
      return null;
    }
    if (!name || name.length > 60 || /[\r\n\0]/.test(name)) return null;
    body = input.slice(end + 1);
  }
  if (!body) return null;

  const unsupported = new Set<string>();
  const counts = new Map<string, number>();
  const names = new Map<string, number>();
  // The last digit before the next set letter is the count, even after a
  // multi-digit variant. Art variants share a rule ID and a three-copy limit.
  const token = /([A-Q])(\d{3})(?:v\d+)?([1-3])(?=[A-Q]|$)/y;
  let total = 0;
  while (token.lastIndex < body.length) {
    const part = token.exec(body);
    if (!part) return null;
    const set = series[part[1].charCodeAt(0) - 65];
    const number = Number(part[2]);
    const range = characters[set];
    const cardNo = `${set}-${part[2]}`;
    const equivalent = (equivalents as Record<string, string>)[cardNo];
    if (!equivalent && !expansionNumbers.includes(cardNo) && (!range || number < range[0] || number > range[1])) unsupported.add(cardNo);
    const identity = sharedNames[cardNo] ?? equivalent ?? cardNo;
    const shared = reprints[identity.slice(0, 4)]?.[Number(identity.slice(5)) - 14];
    const nameId = shared ? `BP01-${String(shared).padStart(3, "0")}` : identity;
    const count = Number(part[3]);
    const copies = (names.get(nameId) ?? 0) + count;
    total += count;
    if (copies > 3 || total > 50) return null;
    names.set(nameId, copies);
    counts.set(cardNo, (counts.get(cardNo) ?? 0) + count);
  }

  if (unsupported.size) return { unsupported: [...unsupported] };
  return {
    name,
    main_deck: Array.from(counts, ([card_no, count]) => ({ card_no, count })),
    rush_deck: [],
    created_at: new Date().toISOString(),
  };
}
