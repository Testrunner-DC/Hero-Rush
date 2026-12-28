import type { Card, CardDatabase, Deck } from "@hero-rush/game-core/card";
import type { Locale } from "../../i18n/locale";
import { eligibleDeckMap } from "./deckPrints";

export async function previewDeckImage(deck: Deck, db: CardDatabase, cardMap: Map<string, Card>, locale: Locale, publicUrl?: string) {
  const { createDeckImageBlob } = await import("../../utils/deckImage");
  return createDeckImageBlob(deck, eligibleDeckMap(db, cardMap, deck.main_deck), locale, publicUrl);
}
