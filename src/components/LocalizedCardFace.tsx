import { cardTextFor } from "../i18n/cardText";
import { useLocale } from "../i18n/locale";
import { traitLabel } from "../i18n/deck";
import { faceLanguageFor, type CardImageIntent } from "../lib/cardAssets";
import type { Card } from "@hero-rush/game-core/card";
import CardImage from "./CardImage";
import "./LocalizedCardFace.css";

interface Props {
  card: Card;
  intent: CardImageIntent;
  className?: string;
  loading?: "lazy" | "eager";
}

// Full faces never consult the battle layout preference. Thai shares the English face.
export default function LocalizedCardFace({ card, intent, className = "h-full w-full", loading }: Props) {
  const { locale } = useLocale();
  const { name, effect, language } = cardTextFor(faceLanguageFor(locale), card);
  const art = <CardImage cardId={card.id} legacyUrl={card.image_url} intent={intent} alt={name}
    draggable={false} loading={loading} className="block h-full w-full object-fill" />;
  if (card.card_type !== 1) return <span className={"hr-full-face " + className} lang={language}>{art}
    <span className="hr-full-face__panel hr-rush-label">{name}</span>
  </span>;

  const traits = card.feature_text?.split("/").map(part => traitLabel(part, language)).join(" / ");
  const units = effect.length * (language === "zh" ? 1.85 : 1);
  const fontSize = Math.min(3.15, Math.sqrt(1960 / (units + 18)));
  const nameSize = Math.min(4, (language === "zh" ? 86 : 146) / name.length);
  return <span className={"hr-full-face " + className} data-full-card={card.id} data-rarity={card.rarity_code}
    lang={language} role="img" aria-label={`${name} · Lv${card.cost} · R-${card.r} / ${card.power} · ${effect}`}>
    {art}
    <span className="hr-full-face__panel" aria-hidden>
      <strong style={{ fontSize: nameSize + "cqw" }}>{name}</strong>
      <span className="hr-full-face__paper">
        <span className="hr-full-face__traits"><b style={{ backgroundColor: card.attribute_color }} />{traits}</span>
        <span className="hr-full-face__effect" style={{ fontSize: fontSize + "cqw" }}>{effect}</span>
      </span>
      <b className="hr-full-face__power">R-{card.r}　/　{card.power}</b>
    </span>
  </span>;
}
