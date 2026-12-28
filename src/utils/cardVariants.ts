import type { Card, CardDatabase } from "@hero-rush/game-core/card";

export interface CardVariantGroup {
  cardNo: string;
  variants: Card[];
  lowest: Card;
}

/** Canonical display/deck order: lowest rarity first, then stable definition id. */
export function sortCardVariantsLowestFirst(cards: readonly Card[]): Card[] {
  return [...cards].sort((left, right) => left.rarity - right.rarity || left.id.localeCompare(right.id));
}

const printIndexes = new WeakMap<readonly Card[], Map<string, Card>>();

export function cardPrintIndex(db: CardDatabase): ReadonlyMap<string, Card> {
  let index = printIndexes.get(db.cards);
  if (!index) {
    index = new Map(db.cards.map(print => [print.id, print]));
    printIndexes.set(db.cards, index);
  }
  return index;
}

export function detailVariants(db: CardDatabase, card: Card): Card[] {
  const ids = db.card_groups[card.card_no];
  if (!ids?.length) return [card];
  const index = cardPrintIndex(db);
  const variants = new Map([[card.id, card]]);
  for (const id of ids) {
    const variant = index.get(id);
    if (variant?.card_no === card.card_no && id !== card.id) variants.set(id, variant);
  }
  return sortCardVariantsLowestFirst([...variants.values()]);
}

export function displayedVariant(group: CardVariantGroup, selected: Card | null): Card {
  return (selected?.card_no === group.cardNo && group.variants.find(print => print.id === selected.id)) || group.lowest;
}

export function groupCardVariants(cards: readonly Card[]): CardVariantGroup[] {
  const grouped = new Map<string, Card[]>();
  for (const card of cards) grouped.set(card.card_no, [...(grouped.get(card.card_no) ?? []), card]);
  return [...grouped.entries()].map(([cardNo, values]) => {
    const variants = sortCardVariantsLowestFirst(values);
    return { cardNo, variants, lowest: variants[0] };
  });
}

export interface CardVariantAccess {
  /** Reserved for future account entitlements; ordinary players remain false. */
  canUsePremiumVariants: boolean;
}

export const ORDINARY_CARD_VARIANT_ACCESS: CardVariantAccess = { canUsePremiumVariants: false };

export function deckEligibleVariant(group: CardVariantGroup, access: CardVariantAccess, requested?: Card): Card {
  if (access.canUsePremiumVariants && requested && group.variants.some((card) => card.id === requested.id)) return requested;
  return group.lowest;
}
