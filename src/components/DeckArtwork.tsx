import "../design/cards.css";
import type { Deck, Card } from "@hero-rush/game-core";
import { deckCover } from "../features/decks/deckCover";
import { useLocale } from "../i18n/locale";
import { useCardText } from "../i18n/cardText";
import CoverArt from "./CoverArt";

export default function DeckArtwork({deck,cardMap}:{deck:Pick<Deck,"main_deck">;cardMap:Map<string,Card>}) {
  const { t } = useLocale();
  const cardText = useCardText();
  const bannerCards = deckCover(deck,cardMap);
  return <div className="absolute inset-0 overflow-hidden" style={{zIndex:-2}}><div className="hra-deck-art">
        {bannerCards.length ? bannerCards.map(card => <div key={card.card_no} data-print={card.id}>
          <CoverArt cardId={card.id} legacyUrl={card.image_url} alt={cardText(card).name} lazy />
        </div>) : <span>{t("No artwork", "暂无卡图", "ไม่มีภาพการ์ด")}</span>}
      </div></div>;
}
