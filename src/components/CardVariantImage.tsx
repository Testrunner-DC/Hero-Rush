import { useLocale } from "../i18n/locale";
import { useState } from "react";
import type { Card } from "@hero-rush/game-core/card";
import LocalizedCardFace from "./LocalizedCardFace";

interface Props {
  variants: readonly Card[];
  selectedId?: string;
  intent?: "thumb" | "detail";
  className?: string;
  onVariantChange?: (card: Card) => void;
  lockedToLowest?: boolean;
  lowestId?: string;
}

export default function CardVariantImage({ variants, selectedId, intent = "thumb", className = "h-full w-full object-cover", onVariantChange, lockedToLowest = false, lowestId }: Props) {
  const { t } = useLocale();
  const [preview, setPreview] = useState<string>();
  const index = Math.max(0, variants.findIndex(card => card.id === (selectedId ?? preview)));
  const card = variants[index];
  if (!card) return null;
  const previewOnly = lockedToLowest && card.id !== (lowestId ?? variants[0].id);
  const change = (next: number) => {
    const normalized = (next + variants.length) % variants.length;
    if (selectedId === undefined) setPreview(variants[normalized].id);
    onVariantChange?.(variants[normalized]);
  };
  return (
    <div className="relative h-full w-full" data-ui-contract="hero-rush-card-variant-switcher" data-variant-index={index}>
      <LocalizedCardFace card={card} intent={intent} className={className} />
      {variants.length > 1 && <>
        <button type="button" aria-label={t("Previous artwork", "上一种罕贵卡图", "ภาพการ์ดก่อนหน้า")} onClick={(event) => { event.stopPropagation(); change(index - 1); }} className="absolute left-0 top-1/2 z-20 grid h-12 w-8 -translate-y-1/2 place-items-center bg-black/20 text-xl text-white/75 transition hover:bg-black/40 hover:text-white" style={{ clipPath: "polygon(0 50%,100% 0,100% 100%)" }}>‹</button>
        <button type="button" aria-label={t("Next artwork", "下一种罕贵卡图", "ภาพการ์ดถัดไป")} onClick={(event) => { event.stopPropagation(); change(index + 1); }} className="absolute right-0 top-1/2 z-20 grid h-12 w-8 -translate-y-1/2 place-items-center bg-black/20 text-xl text-white/75 transition hover:bg-black/40 hover:text-white" style={{ clipPath: "polygon(100% 50%,0 0,0 100%)" }}>›</button>
      </>}
      {(variants.length > 1 || previewOnly) && <span className="hra-print-badge pointer-events-none absolute bottom-1 left-1/2 z-20 w-max max-w-full -translate-x-1/2 rounded bg-black/70 px-1.5 py-0.5 text-center text-[8px] font-bold text-white">{card.rarity_code}{variants.length > 1 && ` · ${index + 1}/${variants.length}`}{previewOnly ? t(" · Preview only", " · 仅预览", " · ดูตัวอย่างเท่านั้น") : ""}</span>}
    </div>
  );
}
