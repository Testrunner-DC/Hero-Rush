import type { Card, CardDatabase, Deck } from "@hero-rush/game-core";
import { getRushCardIds } from "@hero-rush/game-core/client";
import { inspectMainDeck, validRushSelection } from "../utils/deckBuilding";
import {dressedMap,deckArtIds,entryFace} from "../utils/outfit";
import { eligibleDeckMap } from "../features/decks/deckPrints";
import type { loadStarters } from "../features/decks/starters";
import { preconToDeck } from "../utils/deckCode";
import type { CardVariantAccess } from "../utils/cardVariants";

export interface BattleDeckOptionV2 {
  id: string;
  name: string;
  artwork?: Pick<Deck, "main_deck" | "rush_deck">;
  deckArt?:string[];
  artworkMap?:Map<string,Card>;
  source: "official" | "mine" | "practice";
  mainDeck: string[];
  rushDeck: string[];
  color: string;
  problem?: "entry" | "size" | "colors" | "copies" | "rush";
}

export function practiceBattleDecksV2(db: CardDatabase, saved: BattleDeckOptionV2[], starters: Awaited<ReturnType<typeof loadStarters>>): BattleDeckOptionV2[] {
  const cardById = new Map(db.cards.map(card => [card.id, card]));
  const presets = starters.map(({ series, precon, rushCards }): BattleDeckOptionV2 => ({
    id: `practice:${series}`, color: cardById.get(precon.cards[0])?.attribute_color ?? "#b91c1c",
    name: precon.name, source: "practice", mainDeck: precon.cards, rushDeck: rushCards,
    artwork: preconToDeck(precon, db, rushCards),
  }));
  const otherDecks = saved.filter(deck => !presets.some(preset => preset.name === deck.name
    && !deck.problem && !deck.deckArt?.length
    && deck.artwork && ![...deck.artwork.main_deck, ...(deck.artwork.rush_deck ?? [])].some(entry => "printId" in entry)
    && preset.mainDeck.map(id => cardById.get(id)?.card_no).sort().join() === deck.mainDeck.map(id => cardById.get(id)?.card_no).sort().join()
    && preset.rushDeck.map(id => cardById.get(id)?.card_no).sort().join() === deck.rushDeck.map(id => cardById.get(id)?.card_no).sort().join()));
  return [...presets, ...otherDecks];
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

function expand(entries:Deck["main_deck"],map:Map<string,Card>){
  return entries.flatMap(entry=>{
    const card=entryFace(map,entry);
    return card?Array<string>(entry.count).fill(card.id):[];
  });
}

function resolveRush(db: CardDatabase, deck: Deck, cardMap: Map<string, Card>) {
  const entries = deck.rush_deck;
  if (entries == null || (Array.isArray(entries) && !entries.length)) return automaticRush(db, deck);
  if (!validRushSelection(entries, cardMap)) return [];
  return expand(entries, cardMap);
}

export function localBattleDecksV2(db: CardDatabase, cardMap: Map<string, Card>, decks: readonly Deck[], access?: CardVariantAccess): BattleDeckOptionV2[] {
  return decks.map((deck): BattleDeckOptionV2 => {
    const info = inspectMainDeck(deck.main_deck, cardMap);
    const map = info.allValid && access?.canUsePremiumVariants
      ? eligibleDeckMap(db, cardMap, [...deck.main_deck, ...(Array.isArray(deck.rush_deck) ? deck.rush_deck : [])], access)
      : cardMap;
    const mainDeck = info.allValid ? expand(deck.main_deck, map) : [];
    const rushDeck = info.allValid ? resolveRush(db, deck, map) : [];
    const problem = info.invalidEntry ? "entry" : !info.mainValid ? "size" : !info.colorValid ? "colors"
      : !info.nameValid ? "copies" : rushDeck.length !== 9 ? "rush" : undefined;
    return {
      id: "mine:" + deck.name,
      name: deck.name,
      source: "mine", artwork: deck,
      ...(access?.shop?.owned.length?{artworkMap:dressedMap(db,map,access.shop,deck.main_deck),deckArt:deckArtIds(access.shop,deck.main_deck)}:{}),
      mainDeck, rushDeck, problem,
      color: db.attributes[String(Math.min(...info.colors))]?.color ?? "#b91c1c",
    };
  });
}
