import type { Card, CardDatabase, Deck } from "@hero-rush/game-core/card";
import type { Locale } from "../../i18n/locale";
import {dressedMap} from "../../utils/outfit";
import type {CardVariantAccess} from "../../utils/cardVariants";
import { eligibleDeckMap } from "./deckPrints";

export async function previewDeckImage(deck: Deck, db: CardDatabase, cardMap: Map<string, Card>, locale: Locale, publicUrl?: string,access?:CardVariantAccess) {
  const { createDeckImageBlob } = await import("../../utils/deckImage");
  return createDeckImageBlob(deck, dressedMap(db,eligibleDeckMap(db, cardMap, deck.main_deck,access),access?.shop,deck.main_deck), locale, publicUrl);
}
