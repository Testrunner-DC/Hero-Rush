import type { Card, CardDatabase, DeckEntry } from "@hero-rush/game-core/card";
import {artKey} from "../../utils/outfit";
import { detailVariants, deckEligibleVariant, ORDINARY_CARD_VARIANT_ACCESS, type CardVariantAccess } from "../../utils/cardVariants";

// Artwork is a preference attached to a card number. No image data or rule
// attributes are stored in the deck. Older entries omit printId entirely.
export type DeckPrintEntry = DeckEntry & { printId?: string };

export function withDeckPrint(entry: DeckEntry, requested: Card, canonical?: Card): DeckPrintEntry {
  if (!canonical || requested.card_no !== entry.card_no || requested.card_type !== canonical.card_type ||
      requested.card_no !== canonical.card_no) return entry;
  return { card_no: entry.card_no, count: entry.count, ...(requested.id === canonical.id ? {} : { printId: requested.id }) };
}

export function previewPrint(db: CardDatabase, canonical: Card, entry?: DeckPrintEntry): Card {
  if (!entry?.printId || entry.card_no !== canonical.card_no) return canonical;
  return detailVariants(db, canonical).find(card => card.id === entry.printId && card.card_type === canonical.card_type) ?? canonical;
}

// Battle and exports must never treat a saved preference as an entitlement.
// Resolve against the current catalog, even for locally edited or shared codes.
export function eligibleDeckMap(db: CardDatabase, cardMap: Map<string, Card>, entries: readonly DeckPrintEntry[],
  access: CardVariantAccess = ORDINARY_CARD_VARIANT_ACCESS): Map<string, Card> {
  if (!access.canUsePremiumVariants) return cardMap;
  let result = cardMap;
  for (const entry of entries) {
    if (!entry?.printId) continue;
    const canonical = cardMap.get(entry.card_no);
    if (!canonical) continue;
    const variants = detailVariants(db, canonical);
    const requested = variants.find(card => card.id === entry.printId && card.card_type === canonical.card_type);
    if (!requested) continue;
    if (result === cardMap) result = new Map(cardMap);
    result.set(artKey(entry.card_no,entry.printId), deckEligibleVariant({ variants, cardNo: entry.card_no, lowest: canonical }, access, requested));
  }
  return result;
}
