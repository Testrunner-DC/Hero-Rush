import { useLocale } from "../i18n/locale";
import { useCardText } from "../i18n/cardText";
import { attributeLabel, traitLabel } from "../i18n/deck";
import { useMemo, useState } from "react";
import type { Card, CardDatabase } from "../types/card";
import { detailVariants } from "../utils/cardVariants";
import LocalizedCardFace from "./LocalizedCardFace";

// These legacy CN prints differ in a stat, color or effect from the reviewed EN reference.
const changedPrints = new Set([
  "BP01-014", "BP01-016", "BP01-043", "BP01-071", "BP01-077", "BP01-103", "BP01-104",
  "BP01-107", "BP01-116", "EB01-006", "EB01-007", "EB01-008", "EB01-009", "PB01-008",
  "PB01-010", "SD01-001", "SD01-005", "SD02-004", "SD02-006", "SD03-010", "SD04-003",
  "SD04-007", "SD04-008", "SD04-009", "SD04-011", "SD04-012", "SD04-013", "SP01-001",
  "SP01-009", "SP01-011", "SP01-012", "SP01-014", "SP01-016", "SP01-017", "SP01-023",
  "SP01-024", "SP01-025", "SP01-026", "SP01-032", "SP01-041", "SP01-043", "SP01-045",
  "SP01-052", "SP01-053", "SP01-056", "SP01-057", "SP01-058", "SP01-059", "SP01-062",
  "SP01-065", "SP01-066", "SP01-067", "SP01-068", "SP01-071", "SP01-073", "SP01-074",
  "TB01-001（金）", "TB01-001（银）",
]);

export function LocalizedEffect({ card }: { card: Card }) {
  const { t } = useLocale();
  const cardText = useCardText();
  const { language, effect, englishEffect } = cardText(card);
  const showEnglish = englishEffect && effect !== englishEffect;
  return (
    <div className="whitespace-pre-wrap leading-relaxed">
      {language === "zh" && changedPrints.has(card.card_no) && (
        <p className="mb-2 rounded bg-amber-50 p-2 text-xs text-amber-900">此卡旧版中文数据与英文版有差异。判定以最新官方资料为准，同版优先英文。</p>
      )}
      {effect && language !== "zh" && (
        <p className="mb-1.5 text-[11px] text-stone-500">
          {t("Unofficial summary · Check the latest official text", "非官方摘要 · 以最新官方卡效为准", "สรุปอย่างไม่เป็นทางการ · อ้างอิงข้อความทางการล่าสุด")}
        </p>
      )}
      <p lang={language}>
        {effect && <span className="mr-1.5 rounded bg-stone-200 px-1 py-0.5 font-mono text-[10px] font-bold text-stone-700">{language.toUpperCase()}</span>}
        {effect || t("No effect text", "无效果文字", "ไม่มีข้อความเอฟเฟกต์")}
      </p>
      {showEnglish && (
        <details key={card.id} className="mt-2 border-t border-stone-200 pt-1.5">
          <summary className="cursor-pointer text-xs font-medium text-red-700">{t("English summary (unofficial)", "英文摘要（非官方）", "สรุปภาษาอังกฤษ (ไม่เป็นทางการ)")}</summary>
          <p lang="en" className="mt-1">{englishEffect}</p>
        </details>
      )}
      <a href="https://www.marvelherorush.com/en/cards" target="_blank" rel="noopener noreferrer"
        className="mt-2 inline-block text-[11px] font-medium text-red-700 underline underline-offset-2">
        {t("Official English card list", "官方英文卡表", "รายชื่อการ์ดภาษาอังกฤษทางการ")} · {card.card_no} ↗
      </a>
    </div>
  );
}

interface Props {
  card: Card | null;
  db: CardDatabase;
  onAddToDeck?: (card: Card) => void;
  showAddButton?: boolean;
  compact?: boolean;
  effectiveStats?: { level: number; power: number; range: number } | null;
}

export default function CardDetailSidebar(props: Props) {
  return <PrintSidebar key={props.card?.id} {...props} />;
}

function PrintSidebar({ card, db, onAddToDeck, showAddButton = true, compact = false, effectiveStats = null }: Props) {
  const { locale, t } = useLocale();
  const cardText = useCardText();
  const [selectedId, setSelectedId] = useState(card?.id);
  const variants = useMemo(() => {
    if (!card) return [];
    if (compact) return [card];
    return detailVariants(db, card);
  }, [card, compact, db]);

  if (!card) {
    return <div className="grid min-h-0 flex-1 place-items-center p-6 text-center text-xs leading-6 text-stone-400">{t("Select or hover over a card for details.", "选择或悬停卡牌查看详细信息", "เลือกหรือชี้ที่การ์ดเพื่อดูรายละเอียด")}</div>;
  }

  const currentCard = variants.find(print => print.id === selectedId) ?? card;
  const localized = cardText(currentCard);
  const level = effectiveStats?.level ?? currentCard.cost;
  const power = effectiveStats?.power ?? Number(currentCard.power || 0);
  const range = effectiveStats?.range ?? currentCard.r ?? 1;
  if (compact) {
    const attributes = [
      attributeLabel(currentCard.attribute_name, locale),
      ...(currentCard.feature_text || currentCard.feature || "").split("/").filter(Boolean).map(value => traitLabel(value, locale)),
    ].filter(Boolean);
    const stats = [
      [t("Level", "等级", "เลเวล"), level, currentCard.cost],
      [t("Power", "战力", "พลัง"), power, Number(currentCard.power)],
      [t("Range", "射程", "ระยะ"), range, currentCard.r ?? 1],
    ] as const;
    return (
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-4 text-[13px] scrollbar-thin" data-ui-contract="hero-rush-unified-card-detail">
        <div className="relative mx-auto aspect-[746/1041] w-full max-w-[min(320px,34vh)]">
          <LocalizedCardFace card={currentCard} intent="detail" className="absolute inset-0 h-full w-full object-contain" />
        </div>
        <div className="px-1 pt-3">
          <h3 className="text-base font-bold leading-snug">{localized.name}</h3>
          <p className="mt-1 text-xs leading-5 text-slate-600"><span className="mr-1.5 inline-block size-2.5 rounded-full" style={{ backgroundColor: currentCard.attribute_color }} />{attributes.join(" · ")}</p>
          {currentCard.card_type === 1 && (
            <dl className="my-3 grid grid-cols-3 divide-x divide-slate-200 text-center">
              {stats.map(([label, value, printed]) => (
                <div key={label}>
                  <dt className="text-[11px] text-slate-500">{label}</dt>
                  <dd className={`text-lg font-black tabular-nums ${value > printed ? "text-emerald-700" : value < printed ? "text-red-700" : "text-slate-900"}`}>{value}</dd>
                </div>
              ))}
            </dl>
          )}
          {localized.effect && (
            <div className="mt-2 border-t border-slate-200 pt-3">
              <p lang={localized.language} className="whitespace-pre-wrap leading-[1.75] text-slate-800">{localized.effect}</p>
              {locale === "zh" && changedPrints.has(currentCard.card_no) && localized.englishEffect &&
                <details className="mt-2 text-xs leading-5 text-slate-600">
                  <summary className="cursor-pointer text-amber-800">旧版卡面有差异 · 查看英文摘要</summary>
                  <p lang="en" className="mt-1">{localized.englishEffect}</p>
                </details>}
            </div>
          )}
        </div>
      </div>
    );
  }
  const sectionClass = "py-2";

  return (
    <div className="min-h-0 flex-1 divide-y divide-slate-100 overflow-y-auto px-2 text-[13px] scrollbar-thin" data-ui-contract="hero-rush-unified-card-detail">
      <section className={sectionClass}>
        <div className="mx-auto" style={{ maxWidth: "260px" }}>
          <div className="relative aspect-[746/1041] w-full overflow-hidden rounded-lg bg-stone-100">
            <LocalizedCardFace card={currentCard} intent="detail" loading="lazy" className="absolute inset-0 h-full w-full object-contain" />
            <span className="absolute right-1 top-1 rounded px-1.5 py-0.5 text-[9px] font-bold text-white shadow" style={{ backgroundColor: currentCard.rarity_color }}>{currentCard.rarity_code}</span>
          </div>
          {variants.length > 1 && <div className="mt-2 flex flex-wrap justify-center gap-1" aria-label={t("Alternate artwork", "罕贵卡图切换", "เปลี่ยนภาพการ์ด")}>{variants.map(variant => <button key={variant.id} type="button" aria-pressed={variant.id === currentCard.id} onClick={() => setSelectedId(variant.id)} className={`rounded border px-1.5 py-0.5 text-[9px] font-bold transition ${variant.id === currentCard.id ? "border-transparent text-white" : "border-stone-200 bg-white text-stone-500 hover:border-stone-400"}`} style={variant.id === currentCard.id ? { backgroundColor: variant.rarity_color } : undefined}>{variant.rarity_code}</button>)}</div>}
        </div>
        <div className="mt-2.5 text-center"><h3 className="text-lg font-bold leading-tight text-stone-800">{localized.name}</h3><p className="mt-0.5 font-mono text-[10px] text-stone-400">{currentCard.card_no}</p></div>
      </section>

      <section className={sectionClass}>
        <h4 className="mb-2 text-[9px] font-bold uppercase tracking-[.14em] text-stone-400">{t("Card info", "卡牌信息", "ข้อมูลการ์ด")}</h4>
        <div className="grid grid-cols-3 gap-1.5 text-center font-bold">
          {currentCard.card_type === 1 ? <><span className="rounded-md bg-stone-900 px-1 py-1.5 text-white">{level}</span><span className="rounded-md bg-stone-900 px-1 py-1.5 text-white">{power}</span><span className="rounded-md bg-stone-900 px-1 py-1.5 text-white">R{range}</span></> : <span className="col-span-3 rounded-md bg-stone-200 px-2 py-1.5 text-stone-600">{t("Rush Point", "冲击卡", "การ์ดรัชพอยต์")}</span>}
        </div>
        <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-2 gap-y-1.5 leading-4">
          <dt className="text-stone-400">{t("Color", "颜色", "สี")}</dt><dd className="flex min-w-0 items-center gap-1.5 font-bold text-stone-700"><span className="h-2.5 w-2.5 shrink-0 rounded-full border border-black/10" style={{ backgroundColor: currentCard.attribute_color }} />{attributeLabel(currentCard.attribute_name, locale) || t("Unspecified", "未标注", "ไม่ระบุ")}</dd>
          <dt className="text-stone-400">{t("Type", "类型", "ประเภท")}</dt><dd className="font-medium text-stone-700">{currentCard.card_type === 1 ? t("Character", "角色卡", "การ์ดตัวละคร") : t("Rush Point", "冲击卡", "การ์ดรัชพอยต์")}</dd>
          <dt className="text-stone-400">{t("Set", "系列", "ชุด")}</dt><dd className="font-medium text-stone-700">{currentCard.package_short || currentCard.package}</dd>
          <dt className="text-stone-400">{t("Rarity", "罕贵", "ความหายาก")}</dt><dd className="font-medium text-stone-700">{currentCard.rarity_code}{locale === "zh" && ` · ${currentCard.rarity_cn}`}</dd>
        </dl>
      </section>

      <section className={sectionClass}>
        <h4 className="mb-2 text-[9px] font-bold uppercase tracking-[.14em] text-stone-400">{t("Traits", "特性", "คุณลักษณะ")}</h4>
        {currentCard.feature_text || currentCard.feature ? <div className="flex flex-wrap gap-1">{(currentCard.feature_text || currentCard.feature || "").split("/").filter(Boolean).map((feature, index) => <span key={`${feature}-${index}`} className="rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-[9px] font-medium text-indigo-700">{traitLabel(feature, locale)}</span>)}</div> : <p className="text-stone-400">{t("No traits", "无特性", "ไม่มีคุณลักษณะ")}</p>}
      </section>

      <section className={sectionClass}>
        <h4 className="mb-2 text-[9px] font-bold uppercase tracking-[.14em] text-stone-400">{t("Effect", "效果", "เอฟเฟกต์")}</h4>
        <LocalizedEffect card={currentCard} />
      </section>

      {showAddButton && onAddToDeck && currentCard.card_type === 1 && <button type="button" onClick={() => onAddToDeck(currentCard)} className="w-full rounded-lg bg-red-600 px-3 py-2 text-xs font-bold text-white transition hover:bg-red-700">{t("＋ Add to main deck", "＋ 加入主卡组", "＋ เพิ่มลงเด็คหลัก")}</button>}
    </div>
  );
}
