import { LocalizedEffect } from "./CardDetailSidebar";
import { useLocale } from "../i18n/locale";
import { useCardText } from "../i18n/cardText";
import { attributeLabel, traitLabel } from "../i18n/deck";
import { type CSSProperties, useEffect, useMemo, useRef, useState } from "react";
import type { Card, CardDatabase } from "../types/card";
import { detailVariants } from "../utils/cardVariants";
import LocalizedCardFace from "./LocalizedCardFace";

interface Props {
  card: Card;
  db: CardDatabase;
  onClose: () => void;
}

export default function CardDetailModal(props: Props) {
  return <PrintModal key={props.card.id} {...props} />;
}

function PrintModal({ card, db, onClose }: Props) {
  const { locale, t } = useLocale();
  const cardText = useCardText();
  const variants = useMemo(() => detailVariants(db, card), [db, card]);
  const [selectedId, setSelectedId] = useState(card.id);
  const currentCard = variants.find(print => print.id === selectedId) ?? card;
  const localized = cardText(currentCard);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  return (
    <dialog ref={dialog} aria-label={localized.name} className="hra-card-dialog"
      onCancel={onClose} onClick={onClose}
    >
      <div
        className="hra-card-scroll scrollbar-thin"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex flex-col md:flex-row gap-4 p-4">
          {/* Card image */}
          <div className="flex-shrink-0 mx-auto md:mx-0">
            <div className="hra-modal-art relative aspect-[746/1041]">
              <LocalizedCardFace card={currentCard} intent="detail" />
            </div>
            {/* Variant selector */}
            {variants.length > 1 && (
              <div className="hra-art-switch flex gap-1.5 mt-2 justify-center flex-wrap">
                {variants.map(v => (
                  <button
                    key={v.id}
                    type="button"
                    aria-pressed={v.id === currentCard.id}
                    onClick={() => setSelectedId(v.id)}
                    className={`px-2 py-1 rounded text-xs font-medium transition ${
                      v.id === currentCard.id
                        ? "text-white shadow"
                        : "bg-stone-100 text-stone-600 hover:bg-stone-200"
                    }`}
                    style={v.id === currentCard.id ? { backgroundColor: v.rarity_color } : {}}
                    title={locale === "zh" ? v.rarity_cn : v.rarity_code}
                  >
                    {v.rarity_code}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Card info */}
          <div className="flex-1 min-w-0">
            <div className="flex items-start justify-between gap-2 mb-3">
              <div>
                <h2 className="text-lg font-bold text-stone-900">{localized.name}</h2>
                <p className="text-sm text-stone-500">{currentCard.card_no}</p>
              </div>
              <button
                onClick={onClose}
                aria-label={t("Close", "关闭", "ปิด")}
                className="hra-card-close flex items-center justify-center"
              >
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            {/* Stat badges */}
            <div className="hra-modal-stats flex flex-wrap gap-2 mb-4">
              <span
                className="px-2.5 py-1 rounded-lg text-xs font-medium text-white"
                style={{ "--badge": currentCard.attribute_color } as CSSProperties}
              >
                {attributeLabel(currentCard.attribute_name, locale)}
              </span>
              <span className="px-2.5 py-1 rounded-lg text-xs font-medium bg-stone-100 text-stone-700">
                {currentCard.card_type === 1 ? t("Character", "角色卡", "การ์ดตัวละคร") : t("Rush Point", "冲击卡", "การ์ดรัชพอยต์")}
              </span>
              {currentCard.card_type === 1 && (
                <>
                  <span className="px-2.5 py-1 rounded-lg text-xs font-medium bg-blue-50 text-blue-700">
                    Lv {currentCard.cost}
                  </span>
                  {currentCard.pp_value != null && (
                    <span className="px-2.5 py-1 rounded-lg text-xs font-medium bg-purple-50 text-purple-700">
                      R {currentCard.r ?? 1}
                    </span>
                  )}
                  {currentCard.power && (
                    <span className="hra-power px-2.5 py-1 rounded-lg text-xs font-medium bg-red-50 text-red-700">
                      {t("Power", "战力", "พลัง")} {currentCard.power}
                    </span>
                  )}
                </>
              )}
              <span
                className="px-2.5 py-1 rounded-lg text-xs font-medium text-white"
                style={{ "--badge": currentCard.rarity_color } as CSSProperties}
              >
                {currentCard.rarity_code}{locale === "zh" && ` · ${currentCard.rarity_cn}`}
              </span>
              <span className="px-2.5 py-1 rounded-lg text-xs font-medium bg-stone-100 text-stone-600">
                {locale === "zh" ? currentCard.package : currentCard.package_short}
              </span>
            </div>

            {/* Feature (resolved text) */}
            {currentCard.feature_text && (
              <div className="mb-3">
                <h3 className="text-xs font-medium text-stone-400 mb-1">{t("Traits", "特性", "คุณลักษณะ")}</h3>
                <div className="flex flex-wrap gap-1.5">
                  {currentCard.feature_text.split("/").map((f) => (
                    <span
                      key={f}
                      className="px-2 py-0.5 rounded-full text-xs font-medium bg-indigo-50 text-indigo-700 border border-indigo-200"
                    >
                      {traitLabel(f, locale)}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* Effect */}
            {localized.effect && (
              <div className="mb-4">
                <h3 className="text-xs font-medium text-stone-400 mb-1">{t("Effect", "效果", "เอฟเฟกต์")}</h3>
                <div className="text-sm text-stone-700 bg-stone-50 rounded-lg p-3 leading-relaxed whitespace-pre-wrap">
                  <LocalizedEffect card={currentCard} />
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </dialog>
  );
}
