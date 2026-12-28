import "../design/workspace.css";
import "../design/cards.css";
import { loadSettings } from "../lib/displaySettings";
import { LocalizedEffect } from "../components/CardDetailSidebar";
import { useLocale } from "../i18n/locale";
import { useCardText } from "../i18n/cardText";
import { deckLabel, matchesCardSearch } from "../i18n/deck";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import type { Card, CardDatabase, Deck, DeckEntry } from "../types/card";
import CardDetailModal from "../components/CardDetailModal";
import CardImage from "../components/CardImage";
import CardVariantImage from "../components/CardVariantImage";
import LocalizedCardFace from "../components/LocalizedCardFace";
import ColumnSelector from "../components/ColumnSelector";
import FilterSidebar, { DEFAULT_FILTERS, type FilterState } from "../components/FilterSidebar";
import ImportDeckModal from "../components/ImportDeckModal";
import PaginationControls from "../components/PaginationControls";
import PublishDeckModal from "../components/PublishDeckModal";
import { useAuth } from "../hooks/useAuth";
import { useDecks } from "../hooks/useDecks";
import { encodeDeck } from "../utils/deckCode";
import { downloadDeckImage } from "../utils/deckImage";
import { compareCardsByDefaultDeckOrder, countDeckCardsWithExactName } from "../utils/deckBuilding";
import { deckEligibleVariant, groupCardVariants, ORDINARY_CARD_VARIANT_ACCESS } from "../utils/cardVariants";
import { eligibleDeckMap, previewPrint } from "../features/decks/deckPrints";
import { CARD_PAGE_SIZE, paginateItems } from "../utils/pagination";

import type { DeckStats } from "../features/decks/DeckWorkspaceProvider";

interface Props {
  db: CardDatabase;
  cardMap: Map<string, Card>;
  deckName: string;
  setDeckName: (value: string) => void;
  mainDeck: DeckEntry[];
  rushDeck: DeckEntry[];
  resetRush: () => void;
  stats: DeckStats;
  savedDecks: Deck[];
  onAdd: (card: Card, preview?: Card) => void;
  onSelectPrint: (card: Card) => void;
  onRemove: (cardNo: string) => void;
  onClear: () => void;
  onSave: () => void;
  onSaveAs: (name: string) => void;
  onLoad: (deck: Deck) => void;
  onDelete: (name: string) => void;
  onShare: () => void;
}

type PickerTab = "all" | "main" | "impact";
type DeckSort = "deck_order" | "energy" | "power" | "name";

export default function DeckBuilderPage({ db, cardMap, deckName, setDeckName, mainDeck, rushDeck, resetRush, stats, savedDecks, onAdd, onSelectPrint, onRemove, onClear, onSave, onSaveAs, onLoad, onDelete, onShare }: Props) {
  const { locale, t } = useLocale();
  const cardText = useCardText();
  const sortLabels: Record<DeckSort, string> = { deck_order: t("Deck order", "构筑顺序", "ลำดับในเด็ค"), energy: t("Level", "等级", "เลเวล"), power: t("Power", "战力", "พลัง"), name: t("Name", "名称", "ชื่อ") };
  const navigate = useNavigate();
  const [filters, setFilters] = useState<FilterState>(DEFAULT_FILTERS);
  const [pickerTab, setPickerTab] = useState<PickerTab>("all");
  const [settings] = useState(loadSettings);
  const compact = settings.compactDeckBuilder;
  const [preferredColumns, setColumns] = useState(compact ? 8 : 6);
  const pool = useRef<HTMLElement>(null);
  const [maxColumns, setMaxColumns] = useState(6);
  const columns = Math.min(preferredColumns, maxColumns);
  const [expandedPrint, setExpandedPrint] = useState<Card | null>(null);
  useEffect(() => {
    const node = pool.current;
    if (!node || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([{ contentRect }]) => {
      if (!contentRect.width) return;
      const fits = Math.max(2, Math.floor((contentRect.width - 8) / (compact ? 89 : 106)));
      setMaxColumns(fits >= 10 ? 10 : fits >= 8 ? 8 : Math.min(6, fits));
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [compact]);
  const [page, setPage] = useState(1);
  const [selectedCard, setSelectedCard] = useState<Card | null>(null);
  const [hoveredCard, setHoveredCard] = useState<Card | null>(null);
  const [deckSort, setDeckSort] = useState<DeckSort>("deck_order");
  const [showImport, setShowImport] = useState(false);
  const { state } = useLocation();
  const initialCode = typeof state?.rejectedDeckCode === "string" ? state.rejectedDeckCode : "";
  const closeImport = () => {
    if (initialCode) navigate("/builder", { replace: true, state: null });
    setShowImport(false);
  };
  const [showPublish, setShowPublish] = useState(false);
  const [generatingImage, setGeneratingImage] = useState(false);
  const { isAuthenticated } = useAuth();
  const { createDeck } = useDecks();
  const actionClass = "rounded border border-[var(--msa-border-strong)] bg-[var(--msa-surface)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--msa-text-secondary)] transition hover:border-red-300 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-35";

  const countFor = useCallback((card: Card) => mainDeck.find((entry) => entry.card_no === card.card_no)?.count || 0, [mainDeck]);
  const nameCountFor = useCallback((card: Card) => countDeckCardsWithExactName(mainDeck, cardMap, card.name), [mainDeck, cardMap]);
  const allGroupsByNo = useMemo(() => new Map(groupCardVariants(db.cards).map((group) => [group.cardNo, group])), [db.cards]);
  const preferences = useMemo(() => new Map([...mainDeck, ...rushDeck].map(entry => [entry.card_no, entry])), [mainDeck, rushDeck]);
  const [previews, setPreviews] = useState(() => new Map<string, string>());
  const deckCard = (no: string) => {
    const canonical = cardMap.get(no);
    return canonical && previewPrint(db, canonical, preferences.get(no));
  };
  const selectVariant = (card: Card) => {
    setSelectedCard(card);
    setHoveredCard(card);
    setPreviews(current => new Map(current).set(card.card_no, card.id));
    if (card.card_type === 1 && preferences.has(card.card_no)) onSelectPrint(card);
  };
  const filteredGroups = useMemo(() => {
    const keyword = filters.search.trim().toLocaleLowerCase(locale);
    const matched = db.cards.filter((card) => {
      if (pickerTab === "main" && card.card_type !== 1) return false;
      if (pickerTab === "impact" && card.card_type !== 2) return false;
      if (filters.selectedAttrs.length && !filters.selectedAttrs.includes(card.attribute)) return false;
      if (filters.selectedRarities.length && !filters.selectedRarities.includes(card.rarity)) return false;
      if (filters.selectedCosts.length && !filters.selectedCosts.includes(card.cost)) return false;
      if (filters.filterPackage !== "all" && card.package_short !== filters.filterPackage) return false;
      if (filters.powerMin !== "all" && Number(card.power || 0) < filters.powerMin) return false;
      if (filters.powerMax !== "all" && Number(card.power || 0) > filters.powerMax) return false;
      if (filters.distanceMin !== "all" && (card.r ?? 0) < filters.distanceMin) return false;
      if (filters.distanceMax !== "all" && (card.r ?? 0) > filters.distanceMax) return false;
      if (keyword && !matchesCardSearch(card, cardText(card), keyword, locale)) return false;
      return true;
    });
    return groupCardVariants(matched).sort((left, right) => filters.sortBy === "deck_order" ? compareCardsByDefaultDeckOrder(left.lowest, right.lowest) : filters.sortBy === "name" ? cardText(left.lowest).name.localeCompare(cardText(right.lowest).name, locale) : filters.sortBy === "cost" ? left.lowest.cost - right.lowest.cost || left.cardNo.localeCompare(right.cardNo) : filters.sortBy === "power" ? Number(right.lowest.power || 0) - Number(left.lowest.power || 0) : left.cardNo.localeCompare(right.cardNo));
  }, [db.cards, pickerTab, filters, locale, cardText]);
  const pagination = useMemo(() => paginateItems(filteredGroups, page, CARD_PAGE_SIZE), [filteredGroups, page]);

  const deckEntries = useMemo(() => [...mainDeck].sort((left, right) => {
    const a = cardMap.get(left.card_no); const b = cardMap.get(right.card_no);
    if (!a || !b) return 0;
    if (deckSort === "deck_order") return compareCardsByDefaultDeckOrder(a, b);
    if (deckSort === "name") return cardText(a).name.localeCompare(cardText(b).name, locale);
    if (deckSort === "power") return Number(b.power || 0) - Number(a.power || 0) || a.card_no.localeCompare(b.card_no);
    return a.cost - b.cost || a.card_no.localeCompare(b.card_no);
  }), [mainDeck, cardMap, deckSort, locale, cardText]);
  const curve = useMemo(() => {
    const values = Array(9).fill(0) as number[];
    mainDeck.forEach((entry) => { const card = cardMap.get(entry.card_no); if (card) values[Math.min(8, card.cost)] += entry.count; });
    return values;
  }, [mainDeck, cardMap]);
  const maxCurve = Math.max(1, ...curve);
  const detailCard = hoveredCard ?? selectedCard ?? (deckEntries[0] ? deckCard(deckEntries[0].card_no) ?? null : null);
  const overLimit = stats.overThreeNames.map((name) => {
    const namedCard = db.cards.find((card) => card.name === name);
    return namedCard ? cardText(namedCard).name : name;
  }).join(", ");
  const validation = !stats.rushValid
    ? t("Select 9 valid Rush cards or use automatic selection.", "冲击卡须为 9 张有效卡牌，可恢复自动配卡。", "ต้องมีการ์ดรัชที่ถูกต้อง 9 ใบ หรือเลือกแบบอัตโนมัติ")
    : stats.invalidEntry
    ? t("Check the card numbers and quantities.", "请检查卡号、类型与数量。", "ตรวจสอบรหัส ประเภท และจำนวนการ์ด")
    : stats.mainCount !== 50
    ? t(`Main deck needs 50 cards (${stats.mainCount}/50).`, `主卡组需要 50 张，当前 ${stats.mainCount} 张`, `เด็คหลักต้องมี 50 ใบ (${stats.mainCount}/50)`)
    : !stats.colorValid ? t("Use at most two colors.", "卡组颜色超过 2 种", "เลือกได้ไม่เกิน 2 สี")
    : !stats.nameValid ? t(`More than 3 copies of ${overLimit}`, `同名卡超过 3 张：${overLimit}`, `มีการ์ดชื่อเดียวกันเกิน 3 ใบ · ${overLimit}`)
    : t("Ready to save and play.", "卡组合法，可以保存并用于对战", "บันทึกและเริ่มเล่นได้");
  const limitHint = t("Maximum 3 copies per name", "同名合计上限 3 张", "การ์ดชื่อเดียวกันใส่ได้ไม่เกิน 3 ใบ");
  const [panel, setPanel] = useState<"filter" | "pool" | "deck">("pool");

  useEffect(() => { setPage(1); }, [pickerTab, filters, locale]);
  const add = (requested: Card) => {
    const group = allGroupsByNo.get(requested.card_no);
    const card = group ? deckEligibleVariant(group, ORDINARY_CARD_VARIANT_ACCESS, requested) : requested;
    setSelectedCard(requested);
    if (card.card_type === 1 && nameCountFor(card) < 3 && stats.mainCount < 50) onAdd(card, requested);
  };
  const clearDeck = () => {
    if ((mainDeck.length || rushDeck.length) && settings.confirmClearDeck &&
      !window.confirm(t("Clear the current deck?", "清空当前组牌内容吗？", "ล้างเด็คปัจจุบันหรือไม่?"))) return false;
    onClear();
    setPreviews(new Map()); setHoveredCard(null);
    setSelectedCard(null);
    return true;
  };
  const newDeck = () => { if (!clearDeck()) return; setDeckName(t("Untitled deck", "未命名卡组", "เด็คไม่มีชื่อ")); };
  const saveAs = () => {
    const base = `${deckName || t("Untitled deck", "未命名卡组", "เด็คไม่มีชื่อ")} ${t("Copy", "副本", "สำเนา")}`; let candidate = base; let index = 2;
    while (savedDecks.some((deck) => deck.name === candidate)) candidate = `${base} ${index++}`;
    onSaveAs(candidate);
  };
  const handleImport = (deck: Deck) => {
    onLoad(deck); setSelectedCard(null); setPreviews(new Map()); setHoveredCard(null);
  };
  const copyCode = () => {
    const code = encodeDeck({ name: deckName, main_deck: mainDeck, rush_deck: rushDeck, created_at: new Date().toISOString() });
    navigator.clipboard.writeText(code).then(() => alert(t("Deck code copied.", "卡组码已复制", "คัดลอกรหัสเด็คแล้ว"))).catch(() => prompt(t("Copy this deck code", "复制以下卡组码：", "คัดลอกรหัสเด็คนี้"), code));
  };
  const publish = async (title: string, description: string) => { const created = await createDeck(title, description, JSON.stringify(mainDeck), true); if (created) setShowPublish(false); };
  const handleDeckImageDownload = async () => {
    setGeneratingImage(true);
    try { await downloadDeckImage({ name: deckName, main_deck: mainDeck, rush_deck: rushDeck, created_at: new Date().toISOString() }, eligibleDeckMap(db, cardMap, mainDeck), locale); }
    finally { setGeneratingImage(false); }
  };

  return (
    <div className="hra-cards hra-builder flex h-full flex-col overflow-hidden bg-[var(--msa-bg)]">
      <header className="hra-cards-title flex flex-shrink-0 flex-wrap items-center gap-2 border-b border-[var(--msa-border)] bg-white/90 px-3 py-2">
        <button onClick={() => navigate("/plaza")} className="rounded border border-[var(--msa-border-strong)] bg-[var(--msa-surface)] px-2.5 py-1.5 text-xs text-[var(--msa-text-secondary)]">{t("← Decks", "← 返回卡组", "← เด็ค")}</button>
        <div className="mr-2"><p className="text-[9px] uppercase tracking-[0.16em] text-[var(--msa-text-muted)]">{t("Deck Editor", "编辑卡组", "แก้ไขเด็ค")}</p><h1 className="text-sm font-bold text-[var(--msa-text-primary)]">{t("Deck builder", "组卡器", "จัดเด็ค")}</h1></div>
        <label className="flex items-center gap-2 text-[10px] text-[var(--msa-text-muted)]"><span>{t("Deck name", "卡组名称", "ชื่อเด็ค")}</span><input value={deckName} maxLength={30} onChange={(event) => setDeckName(event.target.value)} className="w-44 rounded border border-[var(--msa-border-strong)] bg-[var(--msa-bg-alt)] px-2.5 py-1.5 text-sm text-[var(--msa-text-primary)]" /></label>
        <div className={`flex items-baseline gap-1 ${stats.allValid ? "text-emerald-600" : "text-amber-600"}`}><b className="text-2xl">{stats.mainCount}</b><span className="text-[10px]">/ 50</span></div>
        <div className="hra-builder-actions ml-auto flex flex-wrap gap-1"><button onClick={newDeck} className={actionClass}>{t("New", "新建", "สร้างใหม่")}</button><button onClick={onSave} disabled={!stats.allValid} className={actionClass}>{t("Save", "保存", "บันทึก")}</button><button onClick={saveAs} disabled={!stats.allValid} className={actionClass}>{t("Save as", "另存为", "บันทึกเป็น")}</button><button onClick={() => setShowImport(true)} className={actionClass}>{t("Import", "导入", "นำเข้า")}</button><button onClick={copyCode} disabled={!stats.rushValid} className={actionClass}>{t("Copy code", "导出码", "คัดลอกรหัส")}</button><button onClick={onShare} disabled={!stats.rushValid} className={actionClass}>{t("Share", "分享", "แชร์")}</button><button onClick={handleDeckImageDownload} disabled={!stats.allValid || generatingImage} className={actionClass}>{generatingImage ? t("Exporting…", "生成中…", "กำลังสร้าง…") : t("Export image", "生成卡组图", "สร้างภาพเด็ค")}</button>{isAuthenticated && <button onClick={() => setShowPublish(true)} disabled={!stats.allValid} className={actionClass}>{t("Publish", "发布", "เผยแพร่")}</button>}<button onClick={clearDeck} className={`${actionClass} text-red-600`}>{t("Clear", "清空", "ล้าง")}</button></div>
      </header>

      <nav className="grid grid-cols-3 gap-1 px-2 pt-1 min-[780px]:hidden">
        {(["filter", "pool", "deck"] as const).map((key) => (
          <button type="button" key={key} aria-pressed={panel === key} onClick={() => setPanel(key)}
            className={`rounded-md px-2 py-2 text-xs font-bold ${panel === key ? "bg-red-600 text-white" : "bg-white text-stone-600"}`}>
            {key === "filter" ? t("Filters", "筛选", "ตัวกรอง") : key === "pool" ? t("Cards", "卡池", "การ์ด") : t("Deck", "当前构筑", "เด็คปัจจุบัน")}
          </button>
        ))}
      </nav>
      <main className="grid min-h-0 flex-1 grid-cols-[238px_minmax(420px,1fr)_350px] gap-2 overflow-hidden p-2 max-[1100px]:grid-cols-[210px_minmax(380px,1fr)_310px] min-[780px]:max-[900px]:grid-cols-[180px_minmax(300px,1fr)_260px] max-[779px]:!grid-cols-1">
        <aside className={`hra-builder-filters ${panel === "filter" ? "" : "max-[779px]:hidden"} min-h-0 overflow-y-auto rounded-xl border border-[var(--msa-border)] bg-[var(--msa-surface)] p-3 scrollbar-thin`}>
          <p className="text-[9px] font-semibold uppercase tracking-[0.16em] text-[var(--msa-text-muted)]">{t("Filter", "查找卡牌", "ค้นหาการ์ด")}</p><h2 className="mb-3 text-sm font-bold text-[var(--msa-text-primary)]">{t("Filters", "筛选", "ตัวกรอง")}</h2>
          <FilterSidebar db={db} state={filters} onChange={(patch) => setFilters((current) => ({ ...current, ...patch }))} onReset={() => setFilters(DEFAULT_FILTERS)} resultCount={filteredGroups.length} multiSelect />
          <div className="my-4 border-t border-[var(--msa-border)]" />
          <div className="mb-2 flex items-center justify-between"><div><p className="text-[9px] font-semibold uppercase tracking-[0.16em] text-[var(--msa-text-muted)]">{t("Saved Decks", "已保存", "บันทึกแล้ว")}</p><h2 className="text-sm font-bold text-[var(--msa-text-primary)]">{t("My decks", "我的卡组", "เด็คของฉัน")}</h2></div><span className="text-[10px] text-[var(--msa-text-muted)]">{savedDecks.length}</span></div>
          <div className="space-y-1.5">{savedDecks.length ? savedDecks.map((deck) => <article key={`${deck.name}-${deck.created_at}`} className={`flex items-center rounded-lg border ${deck.name === deckName ? "border-red-300 bg-red-50" : "border-[var(--msa-border)] bg-[var(--msa-bg-alt)]"}`}><button onClick={() => handleImport(deck)} className="min-w-0 flex-1 px-2 py-2 text-left"><b className="block truncate text-xs text-[var(--msa-text-primary)]">{deckLabel(deck.name, locale)}</b><span className="text-[9px] text-[var(--msa-text-muted)]">{deck.main_deck.reduce((sum, entry) => sum + entry.count, 0)} {t("cards", "张", "ใบ")}</span></button><button onClick={() => confirm(t(`Delete “${deck.name}”?`, `确定删除「${deck.name}」吗？`, `ลบ “${deck.name}” หรือไม่`)) && onDelete(deck.name)} className="px-2 py-2 text-stone-400 hover:text-red-600">×</button></article>) : <p className="py-3 text-center text-[10px] text-[var(--msa-text-muted)]">{t("No saved decks", "暂无本地卡组", "ยังไม่มีเด็คที่บันทึกไว้")}</p>}</div>
        </aside>

        <section ref={pool} className={`hra-pool ${panel === "pool" ? "" : "max-[779px]:hidden"} flex min-h-0 min-w-0 flex-col overflow-hidden rounded-xl border border-[var(--msa-border)] bg-[var(--msa-surface)]`}>
          <header className="flex flex-wrap items-center justify-between border-b border-[var(--msa-border)] px-3 py-2"><div><p className="text-[9px] font-semibold uppercase tracking-[0.16em] text-[var(--msa-text-muted)]">{t("Card Pool", "可用卡牌", "การ์ดที่ใช้ได้")}</p><h2 className="text-sm font-bold text-[var(--msa-text-primary)]">{t("Cards", "卡池", "การ์ด")}</h2></div><div className="flex flex-wrap items-center gap-2"><span className="text-[10px] text-[var(--msa-text-muted)]">{filteredGroups.length} {t("results", "张结果", "รายการ")}</span><ColumnSelector maxColumns={maxColumns} columns={columns} onChange={setColumns} /></div></header>
          <nav className="grid grid-cols-3 gap-1 border-b border-[var(--msa-border)] bg-[var(--msa-bg-alt)] p-1.5" aria-label={t("Card categories", "组卡器卡池分类", "ประเภทการ์ด")}>{([{ key: "all", label: t("All cards", "全部卡牌", "การ์ดทั้งหมด") }, { key: "main", label: t("Character", "角色卡", "การ์ดตัวละคร") }, { key: "impact", label: t("Rush Points", "冲击卡", "รัชพอยต์") }] as { key: PickerTab; label: string }[]).map((tab) => <button key={tab.key} aria-pressed={pickerTab === tab.key} onClick={() => setPickerTab(tab.key)} className={`rounded px-3 py-1.5 text-xs font-medium transition ${pickerTab === tab.key ? "bg-red-600 text-white" : "bg-[var(--msa-surface)] text-[var(--msa-text-muted)] hover:text-[var(--msa-text-primary)]"}`}>{tab.label}</button>)}</nav>
          <div className="min-h-0 flex-1 overflow-y-auto p-2 scrollbar-thin">
            <div className={compact ? "grid gap-1" : "grid gap-2"} style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>{pagination.items.map((group) => {
              const stored = deckCard(group.cardNo);
              const preferred = previews.get(group.cardNo) ?? stored?.id;
              const card = group.variants.find(print => print.id === preferred) ?? group.lowest;
              const isRush = card.card_type === 2;
              const selectedRush = isRush && rushDeck.length === 1 && rushDeck[0].count === 9 && stored?.id === card.id;
              const count = isRush ? (selectedRush ? 9 : 0) : countFor(card);
              const nameCount = nameCountFor(card);
              const addDisabled = card.card_type !== 1 || nameCount >= 3 || stats.mainCount >= 50;
              return <article key={group.cardNo} data-selected={selectedCard?.card_no === card.card_no} data-in-deck={!!count} onMouseEnter={() => setHoveredCard(card)} onMouseLeave={() => setHoveredCard(null)} onClick={() => setSelectedCard(card)} className="hra-print">{settings.showCardImages && <div role="button" tabIndex={0}
                onKeyDown={event => { if (event.key === "Enter" && event.currentTarget === event.target) setExpandedPrint(card); }}
                onDoubleClick={(event) => { event.stopPropagation(); if (!isRush && !(event.target as Element).closest("button")) add(card); }} className="relative block w-full overflow-hidden bg-stone-100 aspect-[746/1041]"><CardVariantImage variants={group.variants} selectedId={card.id} lowestId={cardMap.get(group.cardNo)?.id} lockedToLowest={!ORDINARY_CARD_VARIANT_ACCESS.canUsePremiumVariants} onVariantChange={selectVariant} />{count > 0 && <b className="pointer-events-none absolute left-1/2 top-1 -translate-x-1/2 rounded bg-red-600 px-1.5 py-0.5 text-[10px] text-white">×{count}</b>}</div>}<button type="button" className="hra-expand-print" aria-label={t("View card", "查看卡牌", "ดูการ์ด") + " " + cardText(card).name}
                onClick={event => { event.stopPropagation(); setExpandedPrint(card); }}><b className="block truncate text-[10px] text-[var(--msa-text-primary)]">{cardText(card).name}</b><span className="block truncate text-[8px] text-[var(--msa-text-muted)]">{card.card_no}</span></button>
              {isRush ? <button type="button" aria-pressed={selectedRush}
                onClick={event => { event.stopPropagation(); setSelectedCard(card); onSelectPrint(card); }}
                className="w-full border-t border-[var(--msa-border)] px-1 py-2 text-[10px] font-bold aria-pressed:bg-red-600 aria-pressed:text-white">
                {selectedRush ? t("Selected ×9", "已选 ×9", "เลือกแล้ว ×9") : t("Use ×9", "设为冲击卡 ×9", "ใช้ ×9")}
              </button> : <div className="hra-quantity grid grid-cols-[1fr_28px_1fr] border-t border-[var(--msa-border)]"><button aria-label={`${t("Remove", "减少", "ลด")} ${cardText(card).name}`} disabled={!count} onClick={(event) => { event.stopPropagation(); onRemove(card.card_no); }} className="py-1 text-sm text-[var(--msa-text-secondary)] disabled:opacity-30">−</button><strong className="grid place-items-center border-x border-[var(--msa-border)] text-[10px]">{count}</strong><button aria-label={`${t("Add", "增加", "เพิ่ม")} ${cardText(card).name}`} title={nameCount >= 3 ? limitHint : undefined} disabled={addDisabled} onClick={(event) => { event.stopPropagation(); add(card); }} className="py-1 text-sm text-[var(--msa-text-secondary)] disabled:opacity-30">＋</button></div>}</article>; })}</div>
            <PaginationControls page={pagination.page} pageCount={pagination.pageCount} total={pagination.total} pageSize={CARD_PAGE_SIZE} onPageChange={setPage} />
          </div>
        </section>

        <aside className={`hra-deck-list ${panel === "deck" ? "" : "max-[779px]:hidden"} flex min-h-0 flex-col overflow-hidden rounded-xl border border-[var(--msa-border)] bg-[var(--msa-surface)]`}>
          <header className="flex items-end justify-between px-3 py-2"><div><p className="text-[9px] font-semibold uppercase tracking-[0.16em] text-[var(--msa-text-muted)]">{t("Deck List", "卡组清单", "รายการการ์ด")}</p><h2 className="text-sm font-bold text-[var(--msa-text-primary)]">{t("Current deck", "当前构筑", "เด็คปัจจุบัน")}</h2></div><b className={`text-2xl ${stats.allValid ? "text-emerald-600" : "text-red-600"}`}>{stats.mainCount}</b></header>
          <div className="flex h-[92px] flex-shrink-0 items-end gap-1 border-y border-[var(--msa-border)] bg-[var(--msa-bg-alt)] px-3 py-2">{curve.map((value, index) => <div key={index} className="grid h-full flex-1 content-end justify-items-center"><span className="w-full max-w-5 rounded-t bg-red-400" style={{ height: `${Math.max(3, value / maxCurve * 54)}px` }} /><b className="text-[8px] text-[var(--msa-text-secondary)]">{index === 8 ? "8+" : index}</b><small className="text-[7px] text-[var(--msa-text-muted)]">{value}</small></div>)}</div>
          <div className="flex items-center gap-2 border-b border-[var(--msa-border)] px-3 py-2"><div className="h-1.5 flex-1 overflow-hidden rounded-full bg-stone-200"><div className={`h-full ${stats.allValid ? "bg-emerald-500" : "bg-red-500"}`} style={{ width: `${Math.min(100, stats.mainCount / 50 * 100)}%` }} /></div><select value={deckSort} onChange={(event) => setDeckSort(event.target.value as DeckSort)} className="rounded border border-[var(--msa-border)] bg-white px-1.5 py-0.5 text-[9px]">{(Object.keys(sortLabels) as DeckSort[]).map((key) => <option key={key} value={key}>{sortLabels[key]}</option>)}</select></div>
          <div className="min-h-0 flex-1 overflow-y-auto p-2 scrollbar-thin">{deckEntries.length ? deckEntries.map((entry) => {
            const card = deckCard(entry.card_no); if (!card) return <div key={entry.card_no} className="flex items-center justify-between p-2 text-xs text-red-700">
              <span>{entry.card_no} ×{entry.count}</span>
              <button onClick={() => onRemove(entry.card_no)}>{t("Remove", "移除", "นำออก")}</button>
            </div>;
            return <article key={entry.card_no} onClick={() => setSelectedCard(card)} className={`relative isolate mb-1 flex items-center gap-1.5 overflow-hidden rounded-lg border ${compact ? "min-h-8 p-0.5" : "min-h-11 p-1.5"} ${selectedCard?.card_no === card.card_no ? "border-red-400 ring-1 ring-red-300" : "border-[var(--msa-border)]"}`}>
              {settings.showCardImages && <CardImage cardId={card.id} legacyUrl={card.image_url} intent="thumb" alt="" aria-hidden="true" className="absolute inset-0 z-0 h-full w-full object-cover object-[center_28%] opacity-45 saturate-[.9] contrast-110" />}
              <span className="absolute inset-0 z-[1] bg-gradient-to-r from-white/95 via-white/55 to-white/90" />
              <span className="relative z-10 grid h-7 w-7 flex-shrink-0 place-items-center rounded bg-white/90 text-xs font-bold shadow-sm">{card.cost}</span>
              <div className="relative z-10 min-w-0 flex-1"><b className="block truncate text-[10px] text-[var(--msa-text-primary)]">{cardText(card).name}</b><small className="block text-[8px] text-[var(--msa-text-secondary)]">{card.card_no} · {card.rarity_code}{card.id !== cardMap.get(card.card_no)?.id && t(" · Preview only", " · 仅预览", " · ดูตัวอย่างเท่านั้น")}</small></div>
              <strong className="relative z-10 text-xs text-red-700">×{entry.count}</strong>
              <button aria-label={`${t("Add", "增加", "เพิ่ม")} ${cardText(card).name}`} disabled={nameCountFor(card) >= 3 || stats.mainCount >= 50} title={nameCountFor(card) >= 3 ? limitHint : undefined} onClick={(event) => { event.stopPropagation(); add(card); }} className="relative z-10 grid h-7 w-7 place-items-center rounded border border-[var(--msa-border)] bg-white/90 disabled:opacity-30">＋</button>
              <button aria-label={`${t("Remove", "减少", "ลด")} ${cardText(card).name}`} onClick={(event) => { event.stopPropagation(); onRemove(entry.card_no); }} className="relative z-10 grid h-7 w-7 place-items-center rounded border border-[var(--msa-border)] bg-white/90">−</button>
            </article>;
          }) : <p className="py-6 text-center text-[10px] text-[var(--msa-text-muted)]">{t("Use + or double-click a card to add it.", "从中间卡池加入卡牌，双击卡面也可快速加入。", "กด + หรือดับเบิลคลิกที่การ์ดเพื่อเพิ่มลงเด็ค")}</p>}</div>
          {detailCard && <section className="flex max-h-[150px] flex-shrink-0 gap-2 border-t border-[var(--msa-border)] bg-[var(--msa-bg-alt)] p-2"><LocalizedCardFace card={detailCard} intent="detail" className="h-[132px] w-[95px] shrink-0 rounded" /><div className="min-w-0 overflow-y-auto"><small className="text-[8px] text-red-500">{detailCard.card_no}</small><h3 className="text-xs font-bold text-[var(--msa-text-primary)]">{cardText(detailCard).name}</h3><div className="mt-1 text-xs text-[var(--msa-text-muted)]"><LocalizedEffect card={detailCard} /></div></div></section>}
          <footer className={`flex-shrink-0 border-t px-3 py-2 text-xs ${stats.allValid ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-amber-200 bg-amber-50 text-amber-700"}`}>
            {validation}
            {rushDeck.length === 1 && <span className="ml-2">{rushDeck[0].card_no} · {deckCard(rushDeck[0].card_no)?.rarity_code} ×{rushDeck[0].count}</span>}
            {rushDeck.length > 0 && <button type="button" onClick={resetRush} className="ml-2 underline">
              {t("Auto-select Rush cards", "恢复自动配冲击卡", "เลือกการ์ดรัชอัตโนมัติ")}
            </button>}
          </footer>
        </aside>
      </main>

      {expandedPrint && <CardDetailModal card={expandedPrint} db={db} onClose={() => setExpandedPrint(null)} />}
      {(showImport || initialCode) && <ImportDeckModal initialCode={initialCode} onImport={handleImport} onClose={closeImport} />}
      {showPublish && <PublishDeckModal open={showPublish} deckName={deckName} onPublish={publish} onClose={() => setShowPublish(false)} />}
    </div>
  );
}
