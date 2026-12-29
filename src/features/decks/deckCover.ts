import type { Card, Deck } from "@hero-rush/game-core/card";
import {entryFace} from "../../utils/outfit";

// Start with a high-level signature card, then prefer a second color and
// different characters. Resolve print and language only when rendering.
export function deckCover(deck: Pick<Deck, "main_deck">, catalog: ReadonlyMap<string, Card>) {
  const seen = new Set<string>();
  const pool = deck.main_deck.flatMap(entry => {
    const card = entryFace(catalog,entry);
    if (!card || seen.has(card.card_no) || entry.count < 1) return [];
    seen.add(card.card_no);
    return [{ card, count: entry.count, hero: card.name.replace(/^「[^」]+」/, "") }];
  }).sort((a,b) => Number(b.card.cost) - Number(a.card.cost) || b.count - a.count);
  const chosen: typeof pool = [];
  while (pool.length && chosen.length < 3) {
    const score = (item: typeof pool[number]) =>
      Number(!chosen.some(c => c.hero === item.hero)) * 2 +
      Number(!chosen.some(c => c.card.attribute === item.card.attribute));
    const best = pool.reduce((a,b) => score(a) >= score(b) ? a : b);
    chosen.push(...pool.splice(pool.indexOf(best), 1));
  }
  if (chosen.length === 3) [chosen[0], chosen[1]] = [chosen[1], chosen[0]];
  return chosen.map(item => item.card);
}
