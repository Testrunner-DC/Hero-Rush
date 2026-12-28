import type { Card, CardDatabase, Deck } from "@hero-rush/game-core/card";
import { translator, type Locale } from "../../i18n/locale";
import { eligibleDeckMap } from "./deckPrints";

// The library and builder both resolve current artwork access at export time.
export async function exportDeckImage(deck: Deck, db: CardDatabase, cardMap: Map<string, Card>, locale: Locale) {
  try {
    const { downloadDeckImage } = await import("../../utils/deckImage");
    await downloadDeckImage(deck, eligibleDeckMap(db, cardMap, deck.main_deck), locale);
  } catch {
    window.alert(translator(locale)("Could not export the deck image.", "未能生成卡组图。", "ไม่สามารถสร้างภาพเด็คได้"));
  }
}
