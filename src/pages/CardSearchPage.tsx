import "../design/workspace.css";
import "../design/cards.css";
import { loadSettings } from "../lib/displaySettings";
import CardDetailModal from "../components/CardDetailModal";
import { useLocale } from "../i18n/locale";
import { useCardText } from "../i18n/cardText";
import { attributeLabel, matchesCardSearch } from "../i18n/deck";
import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import type { Card, CardDatabase } from "../types/card";
import CardDetailSidebar from "../components/CardDetailSidebar";
import CardVariantImage from "../components/CardVariantImage";
import PaginationControls from "../components/PaginationControls";
import { getCostOptions, getPackageOptions } from "../components/FilterSidebar";
import { displayedVariant, groupCardVariants } from "../utils/cardVariants";
import { CARD_PAGE_SIZE, paginateItems } from "../utils/pagination";

interface Props {
  db: CardDatabase;
  cardMap: Map<string, Card>;
}

type SortMode = "card_no" | "cost" | "power" | "name";
const selectClass = "min-w-0 rounded-lg border border-[var(--msa-border-strong)] bg-[var(--msa-bg)] px-2.5 py-2 text-xs text-[var(--msa-text-secondary)] focus:border-red-400 focus:outline-none";

const ReferenceResults = lazy(() => import("../features/catalog/ReferenceResults"));

export default function CardSearchPage({ db, cardMap }: Props) {
  const { locale, t } = useLocale();
  const cardText = useCardText();
  const [settings] = useState(loadSettings);
  const grid = {
    4: "sm:grid-cols-4",
    5: "sm:grid-cols-4 lg:grid-cols-5",
    6: "sm:grid-cols-4 lg:grid-cols-5 2xl:grid-cols-6",
    7: "sm:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-7",
  }[settings.cardsPerRow];
  const [query, setQuery] = useState(() => new URLSearchParams(window.location.search).get("q") ?? "");
  const [type, setType] = useState<number | "all">("all");
  const [attribute, setAttribute] = useState<number | "all">("all");
  const [cardPackage, setCardPackage] = useState<string | "all">("all");
  const [cost, setCost] = useState<number | "all">("all");
  const [rarity, setRarity] = useState<number | "all">("all");
  const [sort, setSort] = useState<SortMode>(settings.defaultSort);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [powerMin, setPowerMin] = useState("");
  const [distance, setDistance] = useState<number | "all">("all");
  const [selectedCard, setSelectedCard] = useState<Card | null>(null);
  const [page, setPage] = useState(1);
  const [mobileDetail, setMobileDetail] = useState<Card | null>(null);

  const packageOptions = useMemo(() => getPackageOptions(db), [db]);
  const costOptions = useMemo(() => getCostOptions(db), [db]);
  const cardGroups = useMemo(() => {
    const keyword = query.trim().toLocaleLowerCase(locale);
    const minimumPower = powerMin.trim() ? Number(powerMin) : null;
    const matched = db.cards.filter((card) => {
      if (type !== "all" && card.card_type !== type) return false;
      if (attribute !== "all" && card.attribute !== attribute) return false;
      if (cardPackage !== "all" && card.package_short !== cardPackage) return false;
      if (cost !== "all" && card.cost !== cost) return false;
      if (rarity !== "all" && card.rarity !== rarity) return false;
      if (distance !== "all" && card.r !== distance) return false;
      if (minimumPower != null && Number.isFinite(minimumPower) && Number(card.power || 0) < minimumPower) return false;
      return !keyword || matchesCardSearch(card, cardText(card), keyword, locale);
    });
    return groupCardVariants(matched).sort((left, right) => {
      if (sort === "name") return cardText(left.lowest).name.localeCompare(cardText(right.lowest).name, locale);
      if (sort === "cost") return left.lowest.cost - right.lowest.cost || left.cardNo.localeCompare(right.cardNo);
      if (sort === "power") return Number(right.lowest.power || 0) - Number(left.lowest.power || 0) || left.cardNo.localeCompare(right.cardNo);
      return left.cardNo.localeCompare(right.cardNo);
    });
  }, [db.cards, query, type, attribute, cardPackage, cost, rarity, distance, powerMin, sort, locale, cardText]);

  const pagination = useMemo(() => paginateItems(cardGroups, page, CARD_PAGE_SIZE), [cardGroups, page]);
  const selectedGroup = selectedCard && cardGroups.find(group => group.cardNo === selectedCard.card_no);
  const detailCard = selectedGroup ? displayedVariant(selectedGroup, selectedCard) : cardGroups[0]?.lowest ?? null;
  useEffect(() => { setPage(1); }, [query, type, attribute, cardPackage, cost, rarity, distance, powerMin, sort, locale]);

  const lookup = /^[a-z]+\d{2}(?:[- ]?\d{0,3})?$/i.test(query.normalize("NFKC").trim()) &&
    [type, attribute, cardPackage, cost, rarity, distance].every(v => v === "all") && !powerMin &&
    (cardGroups.length === 0 || !/\d{3}$/.test(query.trim()));
  const reset = () => {
    setQuery(""); setType("all"); setAttribute("all"); setCardPackage("all");
    setCost("all"); setRarity("all"); setDistance("all"); setPowerMin(""); setSort(settings.defaultSort);
  };

  return (
    <div className="hra-cards hra-archive flex h-full flex-col overflow-hidden bg-[var(--msa-bg)]">
      <header className="hra-cards-title flex flex-shrink-0 items-end justify-between border-b border-[var(--msa-border)] bg-[var(--msa-surface)] px-5 py-3">
        <div><p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[var(--msa-text-muted)]">{t("Card Archive", "卡牌档案", "สารบัญการ์ด")}</p><h1 className="text-xl font-bold text-[var(--msa-text-primary)]">{t("Card library", "卡查", "คลังการ์ด")}</h1></div>
        <div className="hra-card-total flex items-baseline gap-1 text-[var(--msa-text-muted)]"><b className="text-2xl text-red-600">{cardGroups.length}</b><span className="text-xs">/ {cardMap.size} {t("cards", "张", "ใบ")}</span></div>
      </header>

      <section className="hra-archive-filters">
        <input type="search" aria-label={t("Find cards", "搜索卡牌", "ค้นหาการ์ด")} value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("Name, number, effect or trait", "卡名、编号、效果或特性", "ชื่อ หมายเลข เอฟเฟกต์ หรือคุณลักษณะ")} className={`${selectClass} text-sm`} />
        <button type="button" className="hra-filter-toggle" aria-controls="archive-filters" aria-expanded={filtersOpen} onClick={() => setFiltersOpen(!filtersOpen)}>
          <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2"><path d="M2 6h20M2 12h20M2 18h20M7 3v6m9 0v6m-7 0v6"/></svg>
          {t("Filters", "筛选", "ตัวกรอง")}
          <span>{[type, attribute, cardPackage, cost, rarity, distance].filter(v => v !== "all").length + Number(!!powerMin) || (filtersOpen ? "−" : "+")}</span>
        </button>
        <div className="hra-archive-options" id="archive-filters" data-expanded={filtersOpen}>
        <select aria-label={t("Type", "类型", "ประเภท")} value={type} onChange={(event) => setType(event.target.value === "all" ? "all" : Number(event.target.value))} className={selectClass}><option value="all">{t("All types", "全部类型", "ทุกประเภท")}</option><option value="1">{t("Character", "角色卡", "การ์ดตัวละคร")}</option><option value="2">{t("Rush Point", "冲击卡", "การ์ดรัชพอยต์")}</option></select>
        <select aria-label={t("Color", "颜色", "สี")} value={attribute} onChange={(event) => setAttribute(event.target.value === "all" ? "all" : Number(event.target.value))} className={selectClass}><option value="all">{t("All colors", "全部颜色", "ทุกสี")}</option>{Object.entries(db.attributes).map(([id, value]) => <option key={id} value={id}>{attributeLabel(value.name, locale)}</option>)}</select>
        <select aria-label={t("Set", "系列", "ชุด")} value={cardPackage} onChange={(event) => setCardPackage(event.target.value)} className={selectClass}><option value="all">{t("All sets", "全部系列", "ทุกชุด")}</option>{packageOptions.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select>
        <select aria-label={t("Level", "等级", "เลเวล")} value={cost} onChange={(event) => setCost(event.target.value === "all" ? "all" : Number(event.target.value))} className={selectClass}><option value="all">{t("All levels", "全部等级", "ทุกเลเวล")}</option>{costOptions.map((value) => <option key={value} value={value}>Lv{value}</option>)}</select>
        <select aria-label={t("Rarity", "稀有度", "ความหายาก")} value={rarity} onChange={(event) => setRarity(event.target.value === "all" ? "all" : Number(event.target.value))} className={selectClass}><option value="all">{t("All rarities", "全部稀有度", "ทุกระดับความหายาก")}</option>{Object.entries(db.rarities).map(([id, value]) => <option key={id} value={id}>{value.code}</option>)}</select>
        <select aria-label={t("Range", "距离", "ระยะ")} value={distance} onChange={(event) => setDistance(event.target.value === "all" ? "all" : Number(event.target.value))} className={selectClass}><option value="all">{t("All ranges", "全部距离", "ทุกระยะ")}</option>{[1, 2, 3, 4, 5].map((value) => <option key={value} value={value}>R {value}</option>)}</select>
        <select aria-label={t("Sort", "排序", "เรียงตาม")} value={sort} onChange={(event) => setSort(event.target.value as SortMode)} className={selectClass}><option value="card_no">{t("By number", "按编号", "ตามหมายเลข")}</option><option value="cost">{t("By level", "按等级", "ตามเลเวล")}</option><option value="power">{t("By power", "按战力", "ตามพลัง")}</option><option value="name">{t("By name", "按名称", "ตามชื่อ")}</option></select>
        <button onClick={reset} className="rounded-lg border border-[var(--msa-border-strong)] bg-[var(--msa-surface)] px-3 py-2 text-xs font-medium text-[var(--msa-text-muted)] transition hover:border-red-300 hover:text-red-600">{t("Reset", "重置", "รีเซ็ต")}</button>
          <label><span>{t("Min. power", "最低战力", "พลังขั้นต่ำ")}</span><input type="number" step={500} value={powerMin} onChange={(event) => setPowerMin(event.target.value)} placeholder={t("Any", "不限", "ไม่จำกัด")} /></label>
        </div>
      </section>

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <main className="min-w-0 flex-1 overflow-y-auto p-3 scrollbar-thin">
          {pagination.items.length ? <><div className={"grid grid-cols-3 gap-2 " + grid} role="list" aria-label={t("Card search results", "卡牌搜索结果", "ผลการค้นหาการ์ด")}>
            {pagination.items.map((group) => { const card = displayedVariant(group, selectedCard); return <article key={group.cardNo} data-selected={detailCard?.card_no === group.cardNo} className="hra-print" role="listitem" tabIndex={0}
              onKeyDown={event => { if (event.currentTarget === event.target && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); event.currentTarget.click(); } }}
              onClick={() => { setSelectedCard(card); if (window.matchMedia("(max-width: 650px)").matches) setMobileDetail(card); }}>
              {settings.showCardImages && <div className="relative overflow-hidden bg-stone-100 aspect-[746/1041]"><CardVariantImage variants={group.variants} selectedId={card.id} onVariantChange={setSelectedCard} /></div>}<div className="p-2"><b className="block truncate text-xs text-[var(--msa-text-primary)]">{cardText(card).name}</b><span className="mt-0.5 block truncate text-[9px] text-[var(--msa-text-muted)]">{card.card_no} · {card.card_type === 1 ? t("Character", "角色卡", "การ์ดตัวละคร") : t("Rush Point", "冲击卡", "การ์ดรัชพอยต์")}</span></div>
            </article>; })}
          </div><PaginationControls page={pagination.page} pageCount={pagination.pageCount} total={pagination.total} pageSize={CARD_PAGE_SIZE} onPageChange={setPage} /></> : lookup ? null : <div className="py-24 text-center text-sm text-[var(--msa-text-muted)]">{t("No cards match your filters.", "没有符合条件的卡牌。", "ไม่พบการ์ดที่ตรงกับตัวกรอง")}</div>}
          {lookup && <Suspense fallback={<div className="h-8 animate-pulse bg-slate-100" />}>
            <ReferenceResults query={query} empty={cardGroups.length === 0} />
          </Suspense>}
        </main>
        <aside className="hra-archive-side flex w-[320px] flex-shrink-0 flex-col overflow-hidden border-l border-[var(--msa-border)] bg-[var(--msa-surface)] max-[900px]:w-[260px] max-[650px]:hidden 2xl:w-[360px]"><div className="border-b border-[var(--msa-border)] px-3 py-2"><p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[var(--msa-text-muted)]">{t("Card Detail", "选中卡牌", "การ์ดที่เลือก")}</p><h2 className="text-sm font-bold text-[var(--msa-text-primary)]">{t("Card details", "卡牌详情", "รายละเอียดการ์ด")}</h2></div><CardDetailSidebar card={detailCard} db={db} showAddButton={false} /></aside>
      </div>
      {mobileDetail && <CardDetailModal card={mobileDetail} db={db} onClose={() => setMobileDetail(null)} />}
    </div>
  );
}
