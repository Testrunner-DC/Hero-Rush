import type { Card, CardDatabase, Deck } from "@hero-rush/game-core";
import { deckEntriesToCardIds, getRushCardIds } from "@hero-rush/game-core/client";
import { inspectMainDeck, validRushSelection } from "../utils/deckBuilding";
import { loadStarters } from "../features/decks/starters";
import { eligibleDeckMap } from "../features/decks/deckPrints";
import type { CardVariantAccess } from "../utils/cardVariants";

export interface BattleDeckOptionV2 {
  id: string;
  name: string;
  source: "official" | "mine" | "practice";
  mainDeck: string[];
  rushDeck: string[];
  color: string;
  problem?: "entry" | "size" | "colors" | "copies" | "rush";
}

// Rush is independent of main-deck composition (101.2). Existing decks with
// no explicit Rush selection keep a stable cosmetic choice across reorders.
function automaticRush(db: CardDatabase, deck: Deck) {
  const counts = new Map<string, number>();
  for (const entry of deck.main_deck) {
    const prefix = entry.card_no.split("-")[0];
    counts.set(prefix, (counts.get(prefix) ?? 0) + entry.count);
  }
  const prefixes = [...counts.keys()].sort((a, b) => counts.get(b)! - counts.get(a)! || a.localeCompare(b, "en"));
  for (const prefix of [...prefixes, "SD01"]) {
    const ids = getRushCardIds(db, prefix);
    if (ids.length === 9) return ids;
  }
  const fallback = db.cards.find(card => card.card_type === 2);
  return fallback ? Array<string>(9).fill(fallback.id) : [];
}

function resolveRush(db: CardDatabase, deck: Deck, cardMap: Map<string, Card>) {
  const entries = deck.rush_deck;
  if (entries == null || (Array.isArray(entries) && !entries.length)) return automaticRush(db, deck);
  if (!validRushSelection(entries, cardMap)) return [];
  return deckEntriesToCardIds(entries, cardMap);
}

export async function loadOfficialBattleDecksV2(db: CardDatabase): Promise<BattleDeckOptionV2[]> {
  const knownIds = new Set(db.cards.map((card) => card.id));
  const precons = await loadStarters();
  return precons.map((precon, index) => {
    const mainDeck = precon.cards.filter((id) => knownIds.has(id));
    const prefix = `SD0${index + 1}`;
    return {
      id: `official:${prefix}`,
      name: precon.name,
      source: "official" as const,
      mainDeck,
      rushDeck: getRushCardIds(db, prefix),
      color: db.attributes[String(index + 1)]?.color ?? "#b91c1c",
    };
  });
}

export function localBattleDecksV2(db: CardDatabase, cardMap: Map<string, Card>, decks: readonly Deck[], access?: CardVariantAccess): BattleDeckOptionV2[] {
  return decks.map((deck): BattleDeckOptionV2 => {
    const info = inspectMainDeck(deck.main_deck, cardMap);
    const map = info.allValid && access?.canUsePremiumVariants
      ? eligibleDeckMap(db, cardMap, [...deck.main_deck, ...(Array.isArray(deck.rush_deck) ? deck.rush_deck : [])], access)
      : cardMap;
    const mainDeck = info.allValid ? deckEntriesToCardIds(deck.main_deck, map) : [];
    const rushDeck = info.allValid ? resolveRush(db, deck, map) : [];
    const problem = info.invalidEntry ? "entry" : !info.mainValid ? "size" : !info.colorValid ? "colors"
      : !info.nameValid ? "copies" : rushDeck.length !== 9 ? "rush" : undefined;
    return {
      id: "mine:" + deck.name,
      name: deck.name,
      source: "mine",
      mainDeck, rushDeck, problem,
      color: db.attributes[String(Math.min(...info.colors))]?.color ?? "#b91c1c",
    };
  });
}

// First-time users also have local copies of all starters. Collapse only
// identical copies, preserving edited decks even if their title is unchanged.
export function lobbyDeckOptions(starters: BattleDeckOptionV2[], mine: BattleDeckOptionV2[]) {
  const key = (cards: string[]) => cards.slice().sort().join("|");
  return [...starters, ...mine.filter(deck => !starters.some(starter =>
    !deck.problem && deck.name === starter.name && key(deck.mainDeck) === key(starter.mainDeck)
    && key(deck.rushDeck) === key(starter.rushDeck)))];
}
