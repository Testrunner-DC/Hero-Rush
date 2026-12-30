import type { Card } from "@hero-rush/game-core/card";
import LocalizedCardFace from "./LocalizedCardFace";
import CardImage from "./CardImage";
import "./CompactCard.css";

interface CompactCardProps {
  card: Card;
  alt?: string;
  intent: "board";
  className?: string;
  effectivePower?: number;
  effectiveRange?: number;
  level?: number;
}

function statColor(value: number, printed: number) {
  return value > printed ? "#8bffc7" : value < printed ? "#ff928b" : "#fff";
}

// Leave the name a 3% inset on either side of the artwork.
function shortNameSize(name: string) {
  const units = Array.from(name).reduce((total, c) => total + (c.charCodeAt(0) < 128 ? 0.56 : 1), 0);
  return `${Math.min(12, 94 / Math.max(1, units))}cqw`;
}

/** Crop the existing card twice. Both slices use the same resolver, intent and cache entry. */
export default function CompactCard({
  card, alt = card.name, intent, className = "", effectivePower, effectiveRange, level,
}: CompactCardProps) {
  const image = { cardId: card.id, legacyUrl: card.image_url, intent, draggable: false };
  if (card.card_type !== 1) {
    return <LocalizedCardFace card={card} intent={intent} className={`hr-rush-art ${className}`} />;
  }

  const printedPower = Number(card.power ?? (card.dp_value ?? 0) * 500);
  const printedRange = card.r ?? 1;
  const power = effectivePower ?? printedPower;
  const range = effectiveRange ?? printedRange;
  const currentLevel = level ?? card.cost;
  const label = `${alt} · Lv${currentLevel} · R-${range} / ${power}`;

  return (
    <span className={`hr-compact-card ${className}`} role="img" aria-label={label} data-card-no={card.card_no} data-rarity={card.rarity_code}>
      <CardImage {...image} alt="" className="hr-compact-card__footer" />
      <CardImage {...image} alt="" className="hr-compact-card__art" />
      <span aria-hidden="true" className="hr-compact-card__name" title={alt}
        style={{ fontSize: shortNameSize(alt) }}>{alt}</span>
      <svg aria-hidden="true" className="hr-compact-card__stats" viewBox="0 0 746 759" preserveAspectRatio="none">
        <g className="hr-compact-card__battle">
          <g className="hr-compact-card__level" data-printed={currentLevel === card.cost}>
            <circle cx="72" cy="71" r="34" fill="#222327" />
            <text x="72" y="92" fontSize={currentLevel >= 10 ? 44 : 62} fill={statColor(currentLevel, card.cost)}>{currentLevel}</text>
          </g>
          <g className="hr-compact-card__numbers">
            <rect x="391" y="656" width="306" height="49" rx="24.5" fill="#262729" stroke="#262729" strokeWidth="6" />
            <rect x="396" y="659" width="297" height="42" rx="21" fill="none" stroke="white" strokeWidth="3.5" />
            <circle cx="416" cy="680" r="20.5" fill="#27282b" stroke="white" strokeWidth="3.5" />
            <path d="m404 668 4 1 17 17 -3 3 -17-17z M428 668l-4 1-17 17 3 3 17-17z" fill="white" />
            <path d="m405 684 7 7m8 0 7-7m-18 4-4 4m18-4 4 4" fill="none" stroke="white" strokeWidth="3" />
            <path d="m549 659-17 42" stroke="white" strokeWidth="4" />
            <text x="485" y="694" fill={statColor(range, printedRange)} fontSize={String(range).length > 1 ? 32 : 40}>R-{range}</text>
            <text x="616" y="694" fill={statColor(power, printedPower)} fontSize={String(power).length > 4 ? 34 : 40}>{power}</text>
          </g>
        </g>
      </svg>
    </span>
  );
}
