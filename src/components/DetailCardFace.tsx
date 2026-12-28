import { useEffect, useState } from "react";
import { useLocale } from "../i18n/locale";
import { cachedCardAssets, faceLanguageFor, resolveCardAssetsForDisplay, type CardAssetCandidate } from "../lib/cardAssets";
import type { Card } from "@hero-rush/game-core/card";
import LocalizedCardFace from "./LocalizedCardFace";

function hasBoth(sources: readonly CardAssetCandidate[] | undefined) {
  return sources?.some(s => s.faceLanguage === "zh") && sources.some(s => s.faceLanguage === "en");
}

type Props = { card: Card; frame: string; loading?: "lazy" };

export default function DetailCardFace(props: Props) {
  const { locale } = useLocale();
  return <PrintFace key={props.card.id + locale} {...props} />;
}

function PrintFace({ card, frame, loading }: Props) {
  const { locale, t } = useLocale();
  const initial = faceLanguageFor(locale);
  const [language, setLanguage] = useState(initial);
  const [both, setBoth] = useState(() => hasBoth(cachedCardAssets(card.id, card.image_url, "detail", initial)));
  useEffect(() => {
    if (both !== undefined) return;
    return resolveCardAssetsForDisplay(card.id, card.image_url, "detail", initial, sources => { if (hasBoth(sources)) setBoth(true); });
  }, [both, card.id, card.image_url, initial]);
  return <>
    <div className={frame}>
      <LocalizedCardFace card={card} intent="detail" loading={loading} faceLanguage={language} />
    </div>
    {both && <div className="hra-art-switch mt-1 flex justify-center gap-1" role="group"
      aria-label={t("Card image language", "卡面语言", "ภาษาหน้าการ์ด")} data-print-language={card.id}>
      {(["zh", "en"] as const).map(lang => <button type="button" key={lang} lang={lang}
        aria-pressed={lang === language} onClick={() => setLanguage(lang)}>
        {lang === "zh" ? "中文" : "EN"}
      </button>)}
    </div>}
  </>;
}
