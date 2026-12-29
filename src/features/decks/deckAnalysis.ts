import type { Card, CardDatabase, Deck } from "@hero-rush/game-core/card";
import { inspectMainDeck, validRushSelection } from "../../utils/deckBuilding";
import { stackDeckEntries } from "./deckStacks";
import {entryFace} from "../../utils/outfit";

type Counts = Map<number, number>;
type Groups<Key> = Map<Key, Counts>;
function add<Key>(groups: Groups<Key>, key: Key, color: number, copies: number) {
  const counts = groups.get(key) ?? new Map<number, number>();
  counts.set(color, (counts.get(color) ?? 0) + copies);
  groups.set(key, counts);
}

// All curves use the same card copies and color legend. Count each trait
// separately. A printed range of zero is different from a missing range.
export function analyzeDeck(deck: Deck, cardMap: ReadonlyMap<string, Card>, db: CardDatabase) {
  const info = inspectMainDeck(deck.main_deck, cardMap);
  const levels: Groups<number> = new Map(), ranges: Groups<number> = new Map(), powers: Groups<number> = new Map();
  const traits: Groups<string> = new Map(), colors: Counts = new Map();
  const cards: { card: Card; count: number }[] = [];
  for (const entry of stackDeckEntries(deck.main_deck)) {
    const card = entryFace(cardMap,entry);
    if (!card) continue;
    const { attribute, cost, power, r, feature_text } = card;
    const copies = entry.count;
    colors.set(attribute, (colors.get(attribute) ?? 0) + copies);
    add(levels, cost, attribute, copies);
    if (r != null) add(ranges, r, attribute, copies);
    if (power && Number.isFinite(Number(power))) add(powers, Number(power), attribute, copies);
    for (const trait of feature_text?.split("/") ?? []) {
      if (trait.trim()) add(traits, trait.trim(), attribute, copies);
    }
    cards.push({ card, count: copies });
  }
  function distribution(counts: Counts = new Map()) {
    return [...counts].map(([attribute, count]) => {
      const attr = db.attributes[String(attribute)];
      return { attribute, count, name: attr?.name ?? "未知", color: attr?.color ?? "#ccc" };
    }).sort((a,b) => b.count - a.count || a.attribute - b.attribute);
  }
  function bar(counts?: Counts) {
    const attrs = distribution(counts);
    return { attrs, total: attrs.reduce((sum, item) => sum + item.count, 0) };
  }
  return {
    cards, mainCount: info.mainCount, valid: info.allValid && validRushSelection(deck.rush_deck ?? [], cardMap),
    attrDistribution: distribution(colors),
    lvAttrDistribution: [1, 2, 3, 4, 5, 6].map(lv => ({ lv, ...bar(levels.get(lv)) })),
    distanceDistribution: [...ranges].map(([pp, counts]) => ({ pp, ...bar(counts) })).sort((a,b) => a.pp - b.pp),
    powerDistribution: [...powers].map(([pw, counts]) => ({ pw, ...bar(counts) })).sort((a,b) => a.pw - b.pw),
    featureDistribution: [...traits].map(([feature, counts]) => ({ feature, ...bar(counts) })).sort((a,b) => b.total - a.total),
  };
}
