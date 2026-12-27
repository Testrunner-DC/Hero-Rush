import "../design/workspace.css";
import "../design/cards.css";
import { useLocale } from "../i18n/locale";
import { useCardText } from "../i18n/cardText";
import { attributeLabel, deckLabel, traitLabel, deckImportError } from "../i18n/deck";
import { useState, useEffect, useMemo, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import type { CardDatabase, Card, Deck, DeckEntry } from "../types/card";
import {
  getLocalDecks,
  saveDeckToLocal,
  deleteLocalDeck,
  inspectDeckCode,
  encodeDeck,
  extractDeckCode,
  preconToDeck,
  ensureStarterDecks,
  STARTER_PRECON_PATHS,
  type PreconDeckData,
} from "../utils/deckCode";
import { useAuth } from "../hooks/useAuth";
import { useDecks } from "../hooks/useDecks";
import { useFavorites } from "../hooks/useFavorites";
import CardDetailModal from "../components/CardDetailModal";
import AuthModal from "../components/AuthModal";
import PublishDeckModal from "../components/PublishDeckModal";
import CardDetailSidebar from "../components/CardDetailSidebar";
import PaginationControls from "../components/PaginationControls";
import CardImage from "../components/CardImage";
import LocalizedCardFace from "../components/LocalizedCardFace";
import { CARD_PAGE_SIZE, paginateItems } from "../utils/pagination";
import { downloadDeckImage } from "../utils/deckImage";

interface DeckPlazaPageProps {
  db: CardDatabase;
  cardMap: Map<string, Card>;
  onLoadDeck: (deck: Deck) => void;
}

type DeckCategory = "precon" | "cloud" | "local" | "imported";
type LibraryTab = "plaza" | "mine";
type LibrarySort = "featured" | "newest" | "name";

interface DeckDisplayItem {
  deck: Deck;
  category: DeckCategory;
  cardType: number;
}

interface DeckDetailStats {
  mainCount: number;
  totalCount: number;
  attrDistribution: { attribute: number; name: string; color: string; count: number }[];
  lvDistribution: { lv: number; count: number }[];
  totalPower: number;
  sortedMainCards: { card: Card; count: number }[];
  avgPower: number;
  avgCost: number;
  /** 费用曲线：每个 Lv 按属性分色的统计 */
  lvAttrDistribution: { lv: number; attrs: { attribute: number; name: string; color: string; count: number }[]; total: number }[];
  /** 距离曲线（距离值分布，按属性分色） */
  distanceDistribution: { pp: number; attrs: { attribute: number; name: string; color: string; count: number }[]; total: number }[];
  /** 战力曲线（战力值分布，按属性分色） */
  powerDistribution: { pw: number; attrs: { attribute: number; name: string; color: string; count: number }[]; total: number }[];
  /** 特性统计（按属性分色） */
  featureDistribution: { feature: string; attrs: { attribute: number; name: string; color: string; count: number }[]; total: number }[];
}

type DeckSortMode = "cost" | "power" | "distance" | "number";



export default function DeckPlazaPage({ db, cardMap, onLoadDeck }: DeckPlazaPageProps) {
  const { locale, t } = useLocale();
  const cardText = useCardText();
  const navigate = useNavigate();
  const [preconItems, setPreconItems] = useState<DeckDisplayItem[]>([]);
  const [localItems, setLocalItems] = useState<DeckDisplayItem[]>([]);
  const [cloudItems, setCloudItems] = useState<DeckDisplayItem[]>([]);
  const [importedItem, setImportedItem] = useState<DeckDisplayItem | null>(null);
  const [codeInput, setCodeInput] = useState("");
  const [importIssue, setImportError] = useState<"empty" | "missing" | string[] | null>(null);
  const importError = importIssue === "empty" ? t("This code contains an empty deck.", "解码成功，但卡组为空。", "รหัสนี้ไม่มีการ์ดในเด็ค")
    : importIssue === "missing" ? t("Enter a deck code or link.", "请输入卡组码或分享链接", "กรุณาใส่รหัสเด็คหรือลิงก์แชร์")
    : importIssue && deckImportError(importIssue, t);
  const [selectedDeck, setSelectedDeck] = useState<Deck | null>(null);
  const [preconLoading, setPreconLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<LibraryTab>("plaza");
  const [query, setQuery] = useState("");
  const [attributeFilter, setAttributeFilter] = useState<number | "all">("all");
  const [librarySort, setLibrarySort] = useState<LibrarySort>("featured");
  const [libraryPage, setLibraryPage] = useState(1);
  const [publishDeckName, setPublishDeckName] = useState("");
  const [showPublish, setShowPublish] = useState(false);

  // ── Auth, cloud decks & favorites ──
  const { isAuthenticated } = useAuth();
  const { publishedDecks, isLoading: cloudLoading, createDeck } = useDecks();
  const { isFavorited, toggleFavorite } = useFavorites();
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [pendingFavoriteDeckId, setPendingFavoriteDeckId] = useState<string | null>(null);

  // Convert cloud DeckRow[] → DeckDisplayItem[]
  useEffect(() => {
    if (!publishedDecks || publishedDecks.length === 0) {
      setCloudItems([]);
      return;
    }
    const items: DeckDisplayItem[] = publishedDecks.map((row) => {
      let entries: DeckEntry[] = [];
      try {
        entries = JSON.parse(row.cards_json) as DeckEntry[];
      } catch {
        entries = [];
      }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const users = (row as any).users as { nickname: string; avatar_url: string | null } | undefined;
      const deck: Deck = {
        id: row.id,
        user_id: row.user_id,
        name: row.title,
        description: row.description,
        main_deck: entries,
        rush_deck: [],
        created_at: row.created_at,
        is_published: row.is_published,
        author_nickname: users?.nickname || t("Unknown player", "未知玩家", "ไม่ทราบชื่อผู้เล่น"),
        author_avatar_url: users?.avatar_url ?? undefined,
      };
      return {
        deck,
        category: "cloud" as const,
        cardType: inferCardType(deck, cardMap),
      };
    });
    setCloudItems(items);
  }, [publishedDecks, cardMap, t]);

  // ── Favorite handler ──
  const handleFavoriteClick = useCallback((deckId: string | undefined) => {
    if (!isAuthenticated) {
      setPendingFavoriteDeckId(deckId || null);
      setShowAuthModal(true);
      return;
    }
    if (!deckId) return;
    toggleFavorite(deckId);
  }, [isAuthenticated, toggleFavorite]);

  // ── Load precon decks from JSON ──
  useEffect(() => {
    let cancelled = false;
    Promise.all(STARTER_PRECON_PATHS.map((path) => fetch(path).then((response) => {
      if (!response.ok) throw new Error(`Failed to load ${path}`);
      return response.json() as Promise<PreconDeckData>;
    })))
      .then((precons) => {
        if (cancelled) return;
        const items: DeckDisplayItem[] = precons.map((precon) => ({
          deck: preconToDeck(precon, db),
          category: "precon" as const,
          cardType: precon.card_type,
        }));
        const localDecks = ensureStarterDecks(precons, db);
        setPreconItems(items);
        setLocalItems(localDecks.map((deck) => ({
          deck,
          category: "local" as const,
          cardType: inferCardType(deck, cardMap),
        })));
        setPreconLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        console.error("Failed to load precon decks:", err);
        setPreconLoading(false);
      });
    return () => { cancelled = true; };
  }, [db, cardMap]);

  // ── Local decks from localStorage ──
  const refreshLocalDecks = useCallback(() => {
    const decks = getLocalDecks();
    const items: DeckDisplayItem[] = decks.map((deck) => ({
      deck,
      category: "local" as const,
      cardType: inferCardType(deck, cardMap),
    }));
    setLocalItems(items);
  }, [cardMap]);

  useEffect(() => { refreshLocalDecks(); }, [refreshLocalDecks]);

  useEffect(() => {
    if (!publishDeckName && localItems[0]) setPublishDeckName(localItems[0].deck.name);
  }, [localItems, publishDeckName]);

  // ── Deck code import ──
  const handleImport = useCallback(() => {
    const code = extractDeckCode(codeInput);
    if (!code) { setImportError("missing"); return; }
    const { deck, unsupported } = inspectDeckCode(code);
    if (!deck) { setImportError(unsupported); setImportedItem(null); return; }
    if (deck.main_deck.length === 0) { setImportError("empty"); setImportedItem(null); return; }
    let uniqueName = deck.name || t("Import deck", "导入卡组", "นำเข้าเด็ค");
    let suffix = 2;
    const existingNames = new Set(getLocalDecks().map((item) => item.name));
    while (existingNames.has(uniqueName)) uniqueName = `${deck.name || t("Import deck", "导入卡组", "นำเข้าเด็ค")} ${suffix++}`;
    const imported = { ...deck, name: uniqueName, created_at: new Date().toISOString() };
    saveDeckToLocal(imported);
    refreshLocalDecks();
    setImportError(null);
    setImportedItem({ deck: imported, category: "imported", cardType: inferCardType(imported, cardMap) });
    setCodeInput("");
    setSelectedDeck(imported);
  }, [codeInput, cardMap, refreshLocalDecks, t]);

  const handleDeleteLocal = useCallback((deckName: string) => {
    if (!confirm(t(`Delete “${deckName}”?`, `确定要删除卡组「${deckName}」吗？`, `ลบ “${deckName}” หรือไม่`))) return;
    deleteLocalDeck(deckName);
    refreshLocalDecks();
    setSelectedDeck(null);
  }, [refreshLocalDecks, t]);

  const handleLoadDeck = useCallback((deck: Deck) => {
    onLoadDeck(deck);
    setSelectedDeck(null);
  }, [onLoadDeck]);

  const handleCopyCode = useCallback((deck: Deck) => {
    const code = encodeDeck(deck);
    navigator.clipboard.writeText(code).catch(() => {
      const ta = document.createElement("textarea");
      ta.value = code; ta.style.position = "fixed"; ta.style.opacity = "0";
      document.body.appendChild(ta); ta.select();
      document.execCommand("copy"); document.body.removeChild(ta);
    });
  }, []);

  const detailStats = useMemo<DeckDetailStats | null>(() => {
    if (!selectedDeck) return null;
    return computeDeckStats(selectedDeck, cardMap, db);
  }, [selectedDeck, cardMap, db]);

  const isSelectedLocal = selectedDeck
    ? localItems.some((item) => item.deck.name === selectedDeck.name)
    : false;

  const libraryAttributeOptions = useMemo(() => {
    const ids = new Set<number>();
    for (const item of [...preconItems, ...cloudItems]) {
      for (const entry of item.deck.main_deck) {
        const card = cardMap.get(entry.card_no);
        if (card) ids.add(card.attribute);
      }
    }
    return [...ids].sort((a, b) => a - b);
  }, [preconItems, cloudItems, cardMap]);

  const visibleLibraryItems = useMemo(() => {
    if (activeTab === "mine") {
      return [...localItems].sort((left, right) => (right.deck.created_at || "").localeCompare(left.deck.created_at || ""));
    }
    const source = [...preconItems, ...cloudItems];
    const keyword = query.trim().toLocaleLowerCase(locale);
    const result = source.filter((item) => {
      const deckCards = item.deck.main_deck
        .map((entry) => cardMap.get(entry.card_no))
        .filter((card): card is Card => card !== undefined);
      const matchesAttribute = attributeFilter === "all"
        || deckCards.some((card) => card.attribute === attributeFilter);
      const matchesQuery = !keyword || [
        item.deck.name,
        deckLabel(item.deck.name, locale),
        item.deck.author_nickname,
        item.deck.description,
        ...deckCards.flatMap((card) => [card.name, card.card_no, cardText(card).name]),
      ].some((value) => value?.toLocaleLowerCase(locale).includes(keyword));
      return matchesAttribute && matchesQuery;
    });
    return [...result].sort((left, right) => {
      if (librarySort === "name") return deckLabel(left.deck.name, locale).localeCompare(deckLabel(right.deck.name, locale), locale);
      if (librarySort === "newest") {
        return (right.deck.created_at || "").localeCompare(left.deck.created_at || "");
      }
      if (left.category === "precon" && right.category === "precon") {
        return deckLabel(left.deck.name, locale).localeCompare(deckLabel(right.deck.name, locale), locale);
      }
      if (left.category === "precon" && right.category !== "precon") return -1;
      if (right.category === "precon" && left.category !== "precon") return 1;
      return (right.deck.created_at || "").localeCompare(left.deck.created_at || "");
    });
  }, [activeTab, localItems, preconItems, cloudItems, query, attributeFilter, librarySort, cardMap, locale, cardText]);

  const libraryPagination = useMemo(
    () => paginateItems(visibleLibraryItems, libraryPage, CARD_PAGE_SIZE),
    [visibleLibraryItems, libraryPage],
  );

  useEffect(() => { setLibraryPage(1); }, [activeTab, query, attributeFilter, librarySort, locale]);

  const openPublish = useCallback(() => {
    if (!isAuthenticated) {
      setShowAuthModal(true);
      return;
    }
    if (!localItems.length) {
      navigate("/builder");
      return;
    }
    setPublishDeckName((current) => current || localItems[0].deck.name);
    setShowPublish(true);
  }, [isAuthenticated, localItems, navigate]);

  const handlePublish = useCallback(async (title: string, description: string) => {
    const item = localItems.find((candidate) => candidate.deck.name === publishDeckName);
    if (!item) return;
    const created = await createDeck(title, description, JSON.stringify(item.deck.main_deck), true);
    if (created) setShowPublish(false);
  }, [localItems, publishDeckName, createDeck]);

  return (
    <div className="hra-cards hra-plaza h-full overflow-y-auto scrollbar-thin bg-[var(--msa-bg)]">
      <div className="space-y-4 p-4">
        <header className="hra-cards-title flex flex-wrap items-end justify-between gap-3">
          <div><p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[var(--msa-text-muted)]">HRA DECKS</p><h1 className="text-xl font-bold text-[var(--msa-text-primary)]">{t("Decks", "卡组", "เด็ค")}</h1><p className="text-xs text-[var(--msa-text-muted)]">{t("Browse starter decks, manage your decks and share them.", "查看官方预组，管理并分享自己的卡组。", "ดูเด็คเริ่มต้น จัดการและแชร์เด็คของคุณ")}</p></div>
          <button onClick={() => navigate("/builder")} className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-red-500">{t("＋ New deck", "＋ 新建卡组", "＋ สร้างเด็ค")}</button>
        </header>

        <div className="hra-plaza-tabs grid grid-cols-2 rounded-xl border border-[var(--msa-border)] bg-[var(--msa-surface)] p-1">{(["plaza", "mine"] as LibraryTab[]).map((tab) => <button key={tab} aria-pressed={activeTab === tab} onClick={() => setActiveTab(tab)} className={`rounded-lg px-4 py-2 text-sm font-medium transition ${activeTab === tab ? "bg-red-600 text-white shadow-sm" : "text-[var(--msa-text-muted)] hover:bg-[var(--msa-bg-alt)] hover:text-[var(--msa-text-primary)]"}`}>{tab === "mine" ? `${t("My decks", "我的卡组", "เด็คของฉัน")} (${localItems.length})` : t("Community decks", "卡组广场", "เด็คชุมชน")}</button>)}</div>

        {activeTab === "mine" ? <section className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--msa-border)] bg-[var(--msa-surface)] p-3">
          <input type="text" value={codeInput} onChange={(event) => { setCodeInput(event.target.value); setImportError(null); setImportedItem(null); }} onKeyDown={(event) => { if (event.key === "Enter") handleImport(); }} placeholder={t("Paste a deck code or link", "粘贴卡组码或分享链接", "วางรหัสเด็คหรือลิงก์แชร์")} className="min-w-[260px] flex-1 rounded-lg border border-[var(--msa-border-strong)] bg-[var(--msa-bg)] px-3 py-2 text-sm text-[var(--msa-text-secondary)] focus:border-red-500 focus:outline-none" />
          <button onClick={handleImport} disabled={!codeInput.trim()} className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-40">{t("Import code", "导入卡组码", "นำเข้ารหัสเด็ค")}</button>
          <select value={publishDeckName} onChange={(event) => setPublishDeckName(event.target.value)} disabled={!localItems.length} className="max-w-[200px] rounded-lg border border-[var(--msa-border-strong)] bg-[var(--msa-bg)] px-3 py-2 text-sm text-[var(--msa-text-secondary)] disabled:opacity-40"><option value="">{t("Choose a deck to publish", "选择要发布的卡组", "เลือกเด็คที่จะเผยแพร่")}</option>{localItems.map((item) => <option key={item.deck.name} value={item.deck.name}>{deckLabel(item.deck.name, locale)}</option>)}</select>
          <button onClick={openPublish} className="rounded-lg border border-[var(--msa-border-strong)] bg-[var(--msa-bg-alt)] px-3 py-2 text-sm font-medium text-[var(--msa-text-secondary)]">{t("Publish deck", "发布卡组", "เผยแพร่เด็ค")}</button>
          {importError && <p role="alert" className="w-full text-xs text-red-500">{importError}</p>}{importedItem && <p className="w-full text-xs text-emerald-600">{t(`Saved “${importedItem.deck.name}” to My decks.`, `已导入「${importedItem.deck.name}」并保存到我的卡组。`, `บันทึก “${importedItem.deck.name}” ลงในเด็คของฉันแล้ว`)}</p>}
        </section> : <section className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--msa-border)] bg-[var(--msa-surface)] p-3">
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("Search decks, authors or cards", "搜索卡组名称、作者或代表卡牌", "ค้นหาชื่อเด็ค ผู้สร้าง หรือการ์ด")} className="min-w-[260px] flex-1 rounded-lg border border-[var(--msa-border-strong)] bg-[var(--msa-bg)] px-3 py-2 text-sm text-[var(--msa-text-secondary)] focus:border-red-500 focus:outline-none" />
          <select value={attributeFilter} onChange={(event) => setAttributeFilter(event.target.value === "all" ? "all" : Number(event.target.value))} className="rounded-lg border border-[var(--msa-border-strong)] bg-[var(--msa-bg)] px-3 py-2 text-sm text-[var(--msa-text-secondary)]"><option value="all">{t("All colors", "全部颜色", "ทุกสี")}</option>{libraryAttributeOptions.map((attribute) => <option key={attribute} value={attribute}>{attributeLabel(db.attributes[String(attribute)]?.name || String(attribute), locale)}</option>)}</select>
          <select value={librarySort} onChange={(event) => setLibrarySort(event.target.value as LibrarySort)} className="rounded-lg border border-[var(--msa-border-strong)] bg-[var(--msa-bg)] px-3 py-2 text-sm text-[var(--msa-text-secondary)]"><option value="featured">{t("Featured", "热门推荐", "แนะนำ")}</option><option value="newest">{t("Newest", "最新发布", "ล่าสุด")}</option><option value="name">{t("By name", "按名称", "ตามชื่อ")}</option></select>
          <button onClick={openPublish} className="rounded-lg border border-[var(--msa-border-strong)] bg-[var(--msa-bg-alt)] px-3 py-2 text-sm font-medium text-[var(--msa-text-secondary)]">{t("Publish my deck", "发布我的卡组", "เผยแพร่เด็คของฉัน")}</button><span className="text-xs text-[var(--msa-text-muted)]">{visibleLibraryItems.length} {t("decks", "副", "เด็ค")}</span>
        </section>}

        {(preconLoading || cloudLoading) && activeTab === "plaza" && visibleLibraryItems.length === 0 ? <div className="grid grid-cols-1 min-[540px]:grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4">{[0, 1, 2, 3].map((index) => <div key={index} className="h-52 animate-pulse rounded-xl border border-[var(--msa-border)] bg-[var(--msa-surface)]" />)}</div> : libraryPagination.items.length === 0 ? <EmptyState message={activeTab === "mine" ? t("Create a deck or paste a deck code to get started.", "还没有自定义卡组，可新建或粘贴卡组码导入。", "สร้างเด็คหรือวางรหัสเพื่อนำเข้าเด็คแรก") : t("No public decks match your filters.", "没有符合条件的公开卡组。", "ไม่พบเด็คสาธารณะที่ตรงกับตัวกรอง")} /> : <><div className="hra-deck-grid grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">{libraryPagination.items.map((item) => <DeckCard key={`${item.category}-${item.deck.id || item.deck.name}-${item.deck.created_at || "preset"}`} item={item} db={db} cardMap={cardMap} onClick={() => setSelectedDeck(item.deck)} onLoad={() => handleLoadDeck(item.deck)} onDelete={item.category === "local" ? () => handleDeleteLocal(item.deck.name) : undefined} onFavoriteClick={handleFavoriteClick} favorited={item.deck.id ? isFavorited(item.deck.id) : false} onCopyCode={item.category === "local" ? () => handleCopyCode(item.deck) : undefined} onDeckImage={item.category === "local" ? () => downloadDeckImage(item.deck, cardMap, locale) : undefined} />)}</div><PaginationControls page={libraryPagination.page} pageCount={libraryPagination.pageCount} total={libraryPagination.total} pageSize={CARD_PAGE_SIZE} onPageChange={setLibraryPage} /></>}
      </div>

      {selectedDeck && detailStats && <div className="hra-deck-overlay fixed inset-0 z-40 grid place-items-center bg-black/45 p-4 backdrop-blur-sm" onClick={() => setSelectedDeck(null)}><section className="h-[min(90vh,900px)] w-[min(1180px,96vw)] overflow-hidden rounded-xl border border-[var(--msa-border-strong)] bg-[var(--msa-bg)] shadow-2xl" onClick={(event) => event.stopPropagation()}><DeckDetailView deck={selectedDeck} stats={detailStats} cardMap={cardMap} db={db} onBack={() => setSelectedDeck(null)} onLoad={() => handleLoadDeck(selectedDeck)} onDelete={isSelectedLocal ? () => handleDeleteLocal(selectedDeck.name) : undefined} onCopyCode={() => handleCopyCode(selectedDeck)} /></section></div>}
      <AuthModal open={showAuthModal} onClose={() => setShowAuthModal(false)} />
      <PublishDeckModal open={showPublish} deckName={publishDeckName} onPublish={handlePublish} onClose={() => setShowPublish(false)} />
    </div>
  );
}

// ═══════════════════════════════════════════════
// Helpers
// ═══════════════════════════════════════════════

function inferCardType(deck: Deck, cardMap: Map<string, Card>): number {
  for (const entry of deck.main_deck) {
    const card = cardMap.get(entry.card_no);
    if (card) return card.card_type;
  }
  return 1;
}

function computeDeckStats(deck: Deck, cardMap: Map<string, Card>, db: CardDatabase): DeckDetailStats {
  const mainCount = deck.main_deck.reduce((s, e) => s + e.count, 0);

  // --- attrDistribution ---
  const attrCounts: Record<number, number> = {};
  for (const e of deck.main_deck) {
    const card = cardMap.get(e.card_no);
    if (card) attrCounts[card.attribute] = (attrCounts[card.attribute] || 0) + e.count;
  }
  const attrDistribution = Object.entries(attrCounts)
    .map(([attr, count]) => {
      const attrData = db.attributes[String(attr)];
      return { attribute: Number(attr), name: attrData ? attrData.name : "未知", color: attrData ? attrData.color : "#ccc", count };
    })
    .sort((a, b) => b.count - a.count);

  // --- lvDistribution ---
  const lvCounts: Record<number, number> = {};
  for (const e of deck.main_deck) {
    const card = cardMap.get(e.card_no);
    if (card) lvCounts[card.cost] = (lvCounts[card.cost] || 0) + e.count;
  }
  const lvDistribution = Object.entries(lvCounts)
    .map(([lv, count]) => ({ lv: Number(lv), count }))
    .sort((a, b) => a.lv - b.lv);

  // --- totalPower, avgPower, avgCost ---
  let totalPower = 0, totalCostWeighted = 0;
  for (const e of deck.main_deck) {
    const card = cardMap.get(e.card_no);
    if (card) {
      if (card.power) totalPower += parseInt(card.power) * e.count;
      totalCostWeighted += card.cost * e.count;
    }
  }

  // --- sortedMainCards ---
  const sortCards = (entries: DeckEntry[]): { card: Card; count: number }[] =>
    entries.map((e) => { const c = cardMap.get(e.card_no); return c ? { card: c, count: e.count } : null; })
      .filter((x): x is { card: Card; count: number } => x !== null)
      .sort((a, b) => b.card.cost !== a.card.cost ? b.card.cost - a.card.cost : a.card.card_no.localeCompare(b.card.card_no));

  // --- lvAttrDistribution (stacked by attribute per Lv) ---
  const lvAttrMap: Record<number, Record<number, number>> = {};
  for (const e of deck.main_deck) {
    const card = cardMap.get(e.card_no);
    if (card) {
      const lv = card.cost;
      if (!lvAttrMap[lv]) lvAttrMap[lv] = {};
      lvAttrMap[lv][card.attribute] = (lvAttrMap[lv][card.attribute] || 0) + e.count;
    }
  }
  const lvAttrDistribution: DeckDetailStats["lvAttrDistribution"] = [1, 2, 3, 4, 5, 6].map((lv) => {
    const attrMap = lvAttrMap[lv] || {};
    const attrs = Object.entries(attrMap)
      .map(([attr, count]) => {
        const attrData = db.attributes[attr];
        return {
          attribute: Number(attr),
          name: attrData ? attrData.name : "未知",
          color: attrData ? attrData.color : "#ccc",
          count,
        };
      })
      .sort((a, b) => b.count - a.count);
    const total = attrs.reduce((s, a) => s + a.count, 0);
    return { lv, attrs, total };
  });

  // --- distanceDistribution (distance value, stacked by attribute, skip null) ---
  const rAttrMap: Record<number, Record<number, number>> = {};
  for (const e of deck.main_deck) {
    const card = cardMap.get(e.card_no);
    if (card && card.r != null) {
      const rVal = card.r;
      if (!rAttrMap[rVal]) rAttrMap[rVal] = {};
      rAttrMap[rVal][card.attribute] = (rAttrMap[rVal][card.attribute] || 0) + e.count;
    }
  }
  const distanceDistribution: DeckDetailStats["distanceDistribution"] = Object.entries(rAttrMap)
    .map(([rVal, attrMap]) => {
      const attrs = Object.entries(attrMap)
        .map(([attr, count]) => {
          const attrData = db.attributes[attr];
          return { attribute: Number(attr), name: attrData ? attrData.name : "未知", color: attrData ? attrData.color : "#ccc", count };
        })
        .sort((a, b) => b.count - a.count);
      return { pp: Number(rVal), attrs, total: attrs.reduce((s, a) => s + a.count, 0) };
    })
    .sort((a, b) => a.pp - b.pp);

  // --- powerDistribution (actual power values, stacked by attribute) ---
  const powerAttrMap: Record<number, Record<number, number>> = {};
  for (const e of deck.main_deck) {
    const card = cardMap.get(e.card_no);
    if (card && card.power) {
      const pw = parseInt(card.power);
      if (!powerAttrMap[pw]) powerAttrMap[pw] = {};
      powerAttrMap[pw][card.attribute] = (powerAttrMap[pw][card.attribute] || 0) + e.count;
    }
  }
  const powerDistribution: DeckDetailStats["powerDistribution"] = Object.entries(powerAttrMap)
    .map(([pw, attrMap]) => {
      const attrs = Object.entries(attrMap)
        .map(([attr, count]) => {
          const attrData = db.attributes[attr];
          return { attribute: Number(attr), name: attrData ? attrData.name : "未知", color: attrData ? attrData.color : "#ccc", count };
        })
        .sort((a, b) => b.count - a.count);
      return { pw: Number(pw), attrs, total: attrs.reduce((s, a) => s + a.count, 0) };
    })
    .sort((a, b) => a.pw - b.pw);

  // --- featureDistribution (by feature, stacked by attribute) ---
  const featAttrMap: Record<string, Record<number, number>> = {};
  for (const e of deck.main_deck) {
    const card = cardMap.get(e.card_no);
    if (card && card.feature_text) {
      const features = card.feature_text.split("/").map((f) => f.trim()).filter(Boolean);
      for (const feat of features) {
        if (!featAttrMap[feat]) featAttrMap[feat] = {};
        featAttrMap[feat][card.attribute] = (featAttrMap[feat][card.attribute] || 0) + e.count;
      }
    }
  }
  const featureDistribution: DeckDetailStats["featureDistribution"] = Object.entries(featAttrMap)
    .map(([feature, attrMap]) => {
      const attrs = Object.entries(attrMap)
        .map(([attr, count]) => {
          const attrData = db.attributes[attr];
          return { attribute: Number(attr), name: attrData ? attrData.name : "未知", color: attrData ? attrData.color : "#ccc", count };
        })
        .sort((a, b) => b.count - a.count);
      return { feature, attrs, total: attrs.reduce((s, a) => s + a.count, 0) };
    })
    .sort((a, b) => b.total - a.total);

  return {
    mainCount, totalCount: mainCount, attrDistribution, lvDistribution, totalPower,
    sortedMainCards: sortCards(deck.main_deck),
    avgPower: mainCount > 0 ? totalPower / mainCount : 0,
    avgCost: mainCount > 0 ? totalCostWeighted / mainCount : 0,
    lvAttrDistribution,
    distanceDistribution,
    powerDistribution,
    featureDistribution,
  };
}

// ═══════════════════════════════════════════════
// Sub-Components
// ═══════════════════════════════════════════════

function SectionHeader({ icon, title, subtitle }: { icon: "pack" | "globe" | "bookmark" | "link"; title: string; subtitle: string }) {
  const icons: Record<string, string> = {
    pack: "M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6M1 7h22M9 7V4a1 1 0 011-1h4a1 1 0 011 1v3",
    globe: "M21 12a9 9 0 01-9 9m9-9a9 9 0 00-9-9m9 9H3m9 9a9 9 0 01-9-9m9 9c1.657 0 3-4.03 3-9s-1.343-9-3-9m0 18c-1.657 0-3-4.03-3-9s1.343-9 3-9m-9 9a9 9 0 019-9",
    bookmark: "M5 5a2 2 0 012-2h10a2 2 0 012 2v16l-7-3.5L5 21V5z",
    link: "M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1",
  };
  return (
    <div className="flex items-center gap-2.5 mb-3">
      <div className="w-8 h-8 rounded-lg bg-red-50 flex items-center justify-center">
        <svg className="w-4 h-4 text-[var(--msa-red)]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
          <path strokeLinecap="round" strokeLinejoin="round" d={icons[icon]} />
        </svg>
      </div>
      <div><h2 className="text-sm font-bold text-[var(--msa-text-primary)] leading-tight">{title}</h2>
        <p className="text-xs text-[var(--msa-text-muted)] leading-tight">{subtitle}</p></div>
    </div>
  );
}

function EmptyState({ message }: { message: string }) {
  return <div className="text-center py-10 text-[var(--msa-text-muted)] bg-[var(--msa-bg-alt)] rounded-xl border border-dashed border-[var(--msa-border)]"><p className="text-sm">{message}</p></div>;
}

function DeckCard({ item, db, cardMap, onClick, onLoad, onDelete, onFavoriteClick, favorited, onCopyCode, onDeckImage }: {
  item: DeckDisplayItem; db: CardDatabase; cardMap: Map<string, Card>;
  onClick: () => void; onLoad: () => void; onDelete?: () => void;
  onFavoriteClick?: (deckId: string | undefined) => void;
  favorited?: boolean; onCopyCode?: () => void; onDeckImage?: () => void;
}) {
  const { locale, t } = useLocale();
  const cardText = useCardText();
  const { deck, category, cardType } = item;
  const mainCount = deck.main_deck.reduce((s, e) => s + e.count, 0);
  const attrSet = new Set<number>();
  for (const e of deck.main_deck) { const card = cardMap.get(e.card_no); if (card) attrSet.add(card.attribute); }
  const attrColors: { color: string; name: string }[] = [];
  for (const attr of attrSet) { const d = db.attributes[String(attr)]; if (d) attrColors.push({ color: d.color, name: attributeLabel(d.name, locale) }); }
  const categoryLabel: Record<DeckCategory, string> = { precon: t("Starter", "预组", "เด็คเริ่มต้น"), cloud: t("Cloud", "云端", "คลาวด์"), local: t("Mine", "我的", "ของฉัน"), imported: t("Import", "导入", "นำเข้า") };
  const categoryColor: Record<DeckCategory, string> = { precon: "bg-red-50 text-red-600", cloud: "bg-purple-50 text-purple-600", local: "bg-blue-50 text-blue-600", imported: "bg-amber-50 text-amber-600" };
  const typeLabel = cardType === 2 ? t("Rush Point deck", "冲击卡组", "เด็ครัชพอยต์") : t("Character deck", "角色卡组", "เด็คตัวละคร");
  const deckId = deck.id;
  const bannerCards = [...new Set(deck.main_deck.map((entry) => entry.card_no))]
    .map((cardNo) => cardMap.get(cardNo))
    .filter((card): card is Card => card !== undefined)
    .slice(0, 5);

  return (
    <div onClick={onClick} className="hra-deck-tile group relative cursor-pointer bg-[var(--msa-surface)] rounded-xl border border-[var(--msa-border)] overflow-hidden hover:shadow-lg hover:border-[var(--msa-border-strong)] transition animate-fadeIn">
      <div className="h-1.5" style={{ background: attrColors.length > 0 ? `linear-gradient(to right, ${attrColors.map(a => a.color).join(", ")})` : "var(--msa-border-strong)" }} />
      <div className="hra-deck-art flex h-28 overflow-hidden bg-stone-100">{bannerCards.length ? bannerCards.map((card) => <CardImage key={card.card_no} cardId={card.id} legacyUrl={card.image_url} intent="thumb" alt={cardText(card).name} className="min-w-0 flex-1 object-cover object-top" loading="lazy" />) : <div className="grid flex-1 place-items-center text-xs text-stone-400">{t("No artwork", "暂无卡图", "ไม่มีภาพการ์ด")}</div>}</div>
      <div className="p-3.5 space-y-2">
        <div className="flex items-start justify-between gap-1">
          <span className={`text-[10px] px-1.5 py-0.5 rounded font-medium whitespace-nowrap ${categoryColor[category]}`}>{categoryLabel[category]}</span>
          <div className="flex items-center gap-0.5">
            {/* Favorite star button — only on cloud decks */}
            {category === "cloud" && onFavoriteClick && (
              <button onClick={(e) => { e.stopPropagation(); onFavoriteClick(deckId); }} className="text-amber-400 hover:text-amber-500 transition" title={t("Favorite", "收藏", "เพิ่มรายการโปรด")}>
                <svg className="w-4 h-4" fill={favorited ? "currentColor" : "none"} viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M11.049 2.927c.3-.921 1.603-.921 1.902 0l1.519 4.674a1 1 0 00.95.69h4.915c.969 0 1.371 1.24.588 1.81l-3.976 2.888a1 1 0 00-.363 1.118l1.518 4.674c.3.922-.755 1.688-1.538 1.118l-3.976-2.888a1 1 0 00-1.176 0l-3.976 2.888c-.783.57-1.838-.197-1.538-1.118l1.518-4.674a1 1 0 00-.363-1.118l-3.976-2.888c-.784-.57-.38-1.81.588-1.81h4.914a1 1 0 00.951-.69l1.519-4.674z" />
                </svg>
              </button>
            )}
            {onDelete && (
              <button onClick={(e) => { e.stopPropagation(); onDelete(); }} className="text-gray-400 hover:text-[var(--msa-red)] transition opacity-0 group-hover:opacity-100" title={t("Delete deck", "删除卡组", "ลบเด็ค")}>
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6M1 7h22M9 7V4a1 1 0 011-1h4a1 1 0 011 1v3" />
                </svg>
              </button>
            )}
          </div>
        </div>
        <h3 className="text-sm font-bold text-[var(--msa-text-primary)] group-hover:text-[var(--msa-red)] transition truncate">{deckLabel(deck.name, locale)}</h3>
        {/* Author for cloud decks */}
        {category === "cloud" && deck.author_nickname && (
          <p className="text-[10px] text-purple-500">{deck.author_nickname}</p>
        )}
        <div className="flex items-center gap-1.5 text-xs text-[var(--msa-text-muted)]"><span>{mainCount} {t("cards", "张", "ใบ")}</span><span className="text-gray-400">·</span><span>{typeLabel}</span></div>
        {attrColors.length > 0 && <div className="flex items-center gap-1">{attrColors.map((a, i) => <span key={i} className="w-3 h-3 rounded-full border border-[var(--msa-bg)] shadow-sm" style={{ backgroundColor: a.color }} title={a.name} />)}</div>}
        {category === "local" && deck.created_at && <p className="text-[10px] text-[var(--msa-text-muted)]">{new Date(deck.created_at).toLocaleDateString(locale, { year: "numeric", month: "2-digit", day: "2-digit" })}</p>}
        <div className="grid grid-cols-3 gap-1">
          <button onClick={(e) => { e.stopPropagation(); onLoad(); }} className="rounded-lg border border-[var(--msa-border)] bg-[var(--msa-bg-alt)] px-2 py-1.5 text-[10px] font-medium text-[var(--msa-text-muted)] hover:bg-red-50 hover:text-[var(--msa-red)]">{category === "local" ? t("Edit", "编辑", "แก้ไข") : t("Copy deck", "复制构筑", "คัดลอกเด็ค")}</button>
          {onCopyCode ? <button onClick={(e) => { e.stopPropagation(); onCopyCode(); }} className="rounded-lg border border-[var(--msa-border)] bg-[var(--msa-bg-alt)] px-2 py-1.5 text-[10px] font-medium text-[var(--msa-text-muted)]">{t("Copy code", "复制卡组码", "คัดลอกรหัส")}</button> : <button onClick={(e) => { e.stopPropagation(); onClick(); }} className="rounded-lg border border-[var(--msa-border)] bg-[var(--msa-bg-alt)] px-2 py-1.5 text-[10px] font-medium text-[var(--msa-text-muted)]">{t("View list", "查看构筑", "ดูรายการ")}</button>}
          {onDeckImage ? <button onClick={(e) => { e.stopPropagation(); void onDeckImage(); }} className="rounded-lg border border-[var(--msa-border)] bg-[var(--msa-bg-alt)] px-2 py-1.5 text-[10px] font-medium text-[var(--msa-text-muted)]">{t("Export image", "生成卡组图", "สร้างภาพเด็ค")}</button> : category === "cloud" ? <button onClick={(e) => { e.stopPropagation(); onFavoriteClick?.(deckId); }} className="rounded-lg border border-[var(--msa-border)] bg-[var(--msa-bg-alt)] px-2 py-1.5 text-[10px] font-medium text-[var(--msa-text-muted)]">{favorited ? t("Saved", "已收藏", "บันทึกแล้ว") : t("Favorite", "收藏", "เพิ่มรายการโปรด")}</button> : <button onClick={(e) => { e.stopPropagation(); onClick(); }} className="rounded-lg border border-[var(--msa-border)] bg-[var(--msa-bg-alt)] px-2 py-1.5 text-[10px] font-medium text-[var(--msa-text-muted)]">{t("Details", "查看详情", "รายละเอียด")}</button>}
        </div>
      </div>
    </div>
  );
}

// ═══════════════════════════════════════════════
// DeckDetailView
// ═══════════════════════════════════════════════

function DeckDetailView({ deck, stats, cardMap, db, onBack, onLoad, onDelete, onCopyCode }: {
  deck: Deck; stats: DeckDetailStats; cardMap: Map<string, Card>; db: CardDatabase;
  onBack: () => void; onLoad: () => void; onDelete?: () => void; onCopyCode: () => void;
}) {
  const { locale, t } = useLocale();
  const cardText = useCardText();
  const SORT_LABELS: Record<DeckSortMode, string> = {
    cost: t("Cost", "费用", "ค่าใช้จ่าย"),
    power: t("Power", "战力", "พลัง"),
    distance: t("Range", "距离", "ระยะ"),
    number: t("Number", "编号", "หมายเลข"),
  };
  const [copied, setCopied] = useState(false);
  const [expandedPrint, setExpandedPrint] = useState<Card | null>(null);
  const [selectedCardDetail, setSelectedCardDetail] = useState<Card | null>(null);
  const [sortMode, setSortMode] = useState<DeckSortMode>("cost");
  const [sortAsc, setSortAsc] = useState(false);
  const [cardPage, setCardPage] = useState(1);

  const handleCopy = () => { onCopyCode(); setCopied(true); setTimeout(() => setCopied(false), 2000); };

  const handleDownload = () => { void downloadDeckImage(deck, cardMap, locale); };

  const handleShare = () => {
    const code = encodeDeck(deck);
    const shareUrl = `${window.location.origin}${window.location.pathname}#deck=${code}`;
    navigator.clipboard.writeText(shareUrl).then(() => alert(t("Deck link copied!", "分享链接已复制到剪贴板!", "คัดลอกลิงก์เด็คแล้ว")))
      .catch(() => prompt(t("Copy the deck link", "复制以下链接分享卡组", "คัดลอกลิงก์เด็ค"), shareUrl));
  };

  const expandedCards = useMemo(() => {
    const cards: Card[] = [];
    for (const entry of deck.main_deck) {
      const card = cardMap.get(entry.card_no);
      if (card) {
        for (let i = 0; i < entry.count; i++) cards.push(card);
      }
    }
    return cards;
  }, [deck, cardMap]);

  const sortedCards = useMemo(() => {
    const arr = [...expandedCards];
    arr.sort((a, b) => {
      let cmp = 0;
      switch (sortMode) {
        case "cost": cmp = a.cost - b.cost; break;
        case "power": cmp = (a.power ? parseInt(a.power) : 0) - (b.power ? parseInt(b.power) : 0); break;
        case "distance": cmp = (a.r || 0) - (b.r || 0); break;
        case "number": cmp = a.card_no.localeCompare(b.card_no); break;
      }
      if (cmp === 0) cmp = a.card_no.localeCompare(b.card_no);
      return sortAsc ? cmp : -cmp;
    });
    return arr;
  }, [expandedCards, sortMode, sortAsc]);

  const cardPagination = useMemo(
    () => paginateItems(sortedCards, cardPage, CARD_PAGE_SIZE),
    [sortedCards, cardPage],
  );

  useEffect(() => {
    setCardPage(1);
  }, [deck, sortMode, sortAsc]);

  const displayCard = selectedCardDetail ?? sortedCards[0] ?? null;
  const isValid = stats.mainCount === 50;
  const colorLabel = stats.attrDistribution.map((a) => attributeLabel(a.name, locale)).join("丨");
  const author: string = deck.author_nickname || t("Local deck", "本地卡组", "เด็คในเครื่อง");
  const formattedDate = deck.created_at
    ? new Date(deck.created_at).toLocaleDateString(locale, { year: "numeric", month: "2-digit", day: "2-digit" })
    : null;
  const maxAttrTotal = Math.max(1, ...stats.lvAttrDistribution.map((d) => d.total));
  const maxDistance = Math.max(1, ...stats.distanceDistribution.map((d) => d.total));
  const maxPower = Math.max(1, ...stats.powerDistribution.map((d) => d.total));
  const maxFeature = Math.max(1, ...stats.featureDistribution.map((d) => d.total));
  const hasDistanceData = stats.distanceDistribution.length > 0;

  return (
    <div className="hra-deck-detail flex flex-col h-full animate-fadeIn">
      <div className="sticky top-0 z-20 mx-4 mt-3 bg-white/95 backdrop-blur rounded-xl border border-stone-200 shadow-sm px-5 py-4 flex-shrink-0 space-y-2">
        <div className="flex items-center gap-2">
          <button aria-label={t("Back to decks", "返回卡组", "กลับไปที่เด็ค")} onClick={onBack} className="flex items-center gap-1 text-sm text-stone-400 hover:text-red-500 transition flex-shrink-0">
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" /></svg>
          </button>
          <h1 className="text-xl font-bold text-stone-800 truncate">{deckLabel(deck.name, locale)}</h1>
        </div>
        <div className="flex items-center gap-1.5 text-xs text-stone-400 pl-6">
          <span>{author}</span>
          {formattedDate && (<><span>·</span><span>{formattedDate}</span></>)}
        </div>
        <div className="flex flex-wrap items-center gap-4 pl-6">
          {stats.attrDistribution.length > 0 && (
            <div className="flex items-center gap-1 flex-shrink-0">
              {stats.attrDistribution.map((attr) => (
                <span key={attr.attribute} className="w-3 h-3 rounded-full" style={{ backgroundColor: attr.color }} title={attributeLabel(attr.name, locale)} />
              ))}
              <span className="text-xs text-stone-500 ml-1">{colorLabel}</span>
            </div>
          )}
          <span className={`text-[10px] px-2 py-0.5 rounded-full font-medium flex-shrink-0 inline-flex items-center gap-1 ${isValid ? "bg-green-100 text-green-700" : "bg-red-100 text-red-600"}`}>
            {isValid ? t("Valid", "合法", "ถูกต้อง") : t("Invalid", "非法", "ไม่ถูกต้อง")}<span className="font-bold">{stats.mainCount}/50</span>
          </span>
          <div className="flex-1" />
          <div className="flex flex-wrap items-center gap-1.5">
            <button onClick={onLoad} className="px-3 py-1.5 rounded-lg text-xs font-medium bg-red-600 text-white hover:bg-red-500 transition whitespace-nowrap">{t("Open in builder", "加入组卡器", "เปิดในหน้าจัดเด็ค")}</button>
            <button onClick={handleShare} className="px-3 py-1.5 rounded-lg text-xs font-medium border border-stone-200 text-stone-500 hover:text-stone-700 hover:bg-stone-50 transition whitespace-nowrap">{t("Share", "分享", "แชร์")}</button>
            <button onClick={handleCopy} className="px-3 py-1.5 rounded-lg text-xs font-medium border border-stone-200 text-stone-500 hover:text-stone-700 hover:bg-stone-50 transition whitespace-nowrap">{copied ? t("Copied!", "已复制!", "คัดลอกแล้ว") : t("Copy code", "复制卡组码", "คัดลอกรหัส")}</button>
            <button onClick={handleDownload} className="px-3 py-1.5 rounded-lg text-xs font-medium border border-stone-200 text-stone-500 hover:text-stone-700 hover:bg-stone-50 transition whitespace-nowrap">{t("Deck image", "卡组图", "ภาพเด็ค")}</button>
            {onDelete && (
              <button onClick={onDelete} className="px-3 py-1.5 rounded-lg text-xs font-medium border border-red-300 text-red-500 hover:bg-red-50 transition whitespace-nowrap">{t("Delete", "删除", "ลบ")}</button>
            )}
          </div>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto scrollbar-thin p-5">
        <div className="flex items-center justify-end gap-2 mb-3">
          <span className="text-xs text-stone-400">{t("Sort", "排序:", "เรียงตาม")}</span>
          <select value={sortMode} onChange={(e) => setSortMode(e.target.value as DeckSortMode)}
            className="text-xs text-stone-600 bg-white border border-stone-200 rounded px-2 py-1 focus:outline-none focus:border-red-400 transition cursor-pointer">
            {(["cost", "power", "distance", "number"] as DeckSortMode[]).map((m) => <option key={m} value={m}>{SORT_LABELS[m]}</option>)}
          </select>
          <button onClick={() => setSortAsc(!sortAsc)}
            className="w-7 h-7 rounded border border-stone-200 bg-white text-stone-500 hover:text-stone-700 hover:bg-stone-50 transition flex items-center justify-center"
            title={sortAsc ? t("Ascending", "升序", "น้อยไปมาก") : t("Descending", "降序", "มากไปน้อย")}>
            {sortAsc ? (
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M5 15l7-7 7 7" /></svg>
            ) : (
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" /></svg>
            )}
          </button>
          <span className="text-[10px] text-stone-400 ml-2">{stats.mainCount} {t("cards", "张", "ใบ")}</span>
        </div>

        <div className="flex gap-4 flex-col lg:flex-row lg:items-start">
          <div className="lg:flex-[25] lg:min-w-[240px] lg:max-w-[300px] max-lg:hidden">
            <div className="bg-white rounded-xl border border-stone-200 shadow-sm overflow-hidden sticky top-20 flex flex-col" style={{ maxHeight: "calc(100vh - 220px)" }}>
              <div className="flex items-center justify-between px-3 py-2 border-b border-stone-200 bg-white flex-shrink-0">
                <span className="text-xs font-semibold text-stone-600">{t("Card details", "卡牌详情", "รายละเอียดการ์ด")}</span>
              </div>
              <div className="overflow-y-auto flex-1">
                {displayCard ? (
                  <CardDetailSidebar card={displayCard} db={db} showAddButton={false} />
                ) : (
                  <div className="py-20 text-center text-xs text-stone-400">{t("No cards yet", "暂无卡牌数据", "ยังไม่มีการ์ด")}</div>
                )}
              </div>
            </div>
          </div>

          <div className="lg:flex-1 min-w-0 max-lg:order-1">
            {sortedCards.length === 0 ? (
              <div className="text-center py-20 text-stone-400"><p className="text-sm">{t("No cards yet", "暂无卡牌数据", "ยังไม่มีการ์ด")}</p></div>
            ) : (
              <>
                <div className="grid grid-cols-4 sm:grid-cols-6 xl:grid-cols-8 2xl:grid-cols-10 gap-2">
                  {cardPagination.items.map((card, idx) => (
                    <button key={`${card.card_no}-${cardPagination.page}-${idx}`} type="button" className="flex min-w-0 flex-col items-center cursor-pointer group"
                      onClick={() => {
                        setSelectedCardDetail(card);
                        if (window.matchMedia("(width < 1024px)").matches) setExpandedPrint(card);
                      }}>
                      <div className="w-full">
                        <div className={`w-full aspect-[746/1041] rounded overflow-hidden bg-gray-100 border-2 transition ${selectedCardDetail?.card_no === card.card_no ? "border-red-500 shadow-md" : "border-stone-200 group-hover:border-red-400 group-hover:shadow-md"}`}>
                          {card.image_url ? (
                            <LocalizedCardFace card={card} intent="thumb" />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-[10px] text-gray-400">{t("Unavailable", "暂无", "ไม่มี")}</div>
                          )}
                        </div>
                      </div>
                      <span className="text-[10px] text-stone-700 mt-1 text-center leading-tight truncate w-full group-hover:text-red-600 transition">{cardText(card).name}</span>
                      <span className="text-[9px] text-stone-400">Lv{card.cost}</span>
                    </button>
                  ))}
                </div>
                <PaginationControls
                  page={cardPagination.page}
                  pageCount={cardPagination.pageCount}
                  total={cardPagination.total}
                  pageSize={CARD_PAGE_SIZE}
                  onPageChange={setCardPage}
                />
              </>
            )}
          </div>

          <div className="lg:flex-[20] lg:min-w-[220px] lg:max-w-[280px] max-lg:order-3">
            <div className="sticky top-20 overflow-y-auto" style={{ maxHeight: "calc(100vh - 220px)" }}>
              <div className="bg-white rounded-xl border border-stone-200 shadow-sm overflow-hidden">
                <div className="px-3 py-2.5 border-b border-stone-100">
                  <h2 className="text-xs font-bold text-stone-700 uppercase tracking-wide">{t("Deck stats", "卡组数据", "สถิติเด็ค")}</h2>
                </div>
                <div className="p-3 space-y-3">
                  {/* 费用曲线 */}
                  <div className="bg-white rounded-xl border border-stone-200 shadow-sm p-3">
                    <h3 className="text-xs text-stone-500 font-semibold uppercase tracking-wide mb-2">{t("Cost curve", "费用曲线", "กราฟค่าใช้จ่าย")}</h3>
                    {stats.lvAttrDistribution.every((d) => d.total === 0) ? (
                      <p className="text-xs text-stone-400 py-3 text-center">{t("No data", "暂无数据", "ยังไม่มีข้อมูล")}</p>
                    ) : (
                      <div className="flex items-end gap-1 h-28">
                        {stats.lvAttrDistribution.map((item) => {
                          const h = item.total > 0 ? (item.total / maxAttrTotal) * 100 : 0;
                          return (
                            <div key={item.lv} className="flex-1 flex flex-col items-center h-full justify-end">
                              <span className="text-[9px] font-medium text-stone-600">{item.total || ""}</span>
                              <div style={{ height: `${Math.max(h, item.total > 0 ? 4 : 0)}%`, minHeight: item.total > 0 ? "6px" : "0" }}
                                className="w-full rounded-t flex flex-col justify-end overflow-hidden">
                                {item.attrs.map((attr) => (
                                  <div key={attr.attribute}
                                    style={{ height: `${item.total > 0 ? (attr.count / item.total) * 100 : 0}%`, backgroundColor: attr.color, minHeight: attr.count > 0 ? "2px" : "0" }}
                                    title={`${attributeLabel(attr.name, locale)}: ${attr.count}`} />
                                ))}
                              </div>
                              <span className="text-[9px] text-stone-400 mt-0.5">{item.lv === 6 ? "Lv6+" : `Lv${item.lv}`}</span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* 距离曲线 */}
                  <div className="bg-white rounded-xl border border-stone-200 shadow-sm p-3">
                    <h3 className="text-xs text-stone-500 font-semibold uppercase tracking-wide mb-2">{t("Range distribution", "距离曲线", "สัดส่วนระยะ")}</h3>
                    {!hasDistanceData ? (
                      <p className="text-xs text-stone-400 py-3 text-center">{t("No range data", "暂无距离数据", "ยังไม่มีข้อมูลระยะ")}</p>
                    ) : (
                      <div className="flex items-end gap-1 h-24">
                        {stats.distanceDistribution.map((item) => {
                          const h = item.total > 0 ? (item.total / maxDistance) * 100 : 0;
                          return (
                            <div key={item.pp} className="flex-1 flex flex-col items-center h-full justify-end">
                              <span className="text-[9px] font-medium text-stone-600">{item.total || ""}</span>
                              <div style={{ height: `${Math.max(h, item.total > 0 ? 4 : 0)}%`, minHeight: item.total > 0 ? "6px" : "0" }}
                                className="w-full rounded-t flex flex-col justify-end overflow-hidden">
                                {item.attrs.map((attr) => (
                                  <div key={attr.attribute}
                                    style={{ height: `${item.total > 0 ? (attr.count / item.total) * 100 : 0}%`, backgroundColor: attr.color, minHeight: attr.count > 0 ? "2px" : "0" }}
                                    title={`${attributeLabel(attr.name, locale)}: ${attr.count}`} />
                                ))}
                              </div>
                              <span className="text-[9px] text-stone-400 mt-0.5">{item.pp}</span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* 战力曲线 */}
                  <div className="bg-white rounded-xl border border-stone-200 shadow-sm p-3">
                    <h3 className="text-xs text-stone-500 font-semibold uppercase tracking-wide mb-2">{t("Power distribution", "战力曲线", "สัดส่วนพลัง")}</h3>
                    {stats.powerDistribution.length === 0 ? (
                      <p className="text-xs text-stone-400 py-3 text-center">{t("No data", "暂无数据", "ยังไม่มีข้อมูล")}</p>
                    ) : (
                      <div className="flex flex-col gap-1">
                        {stats.powerDistribution.map((item) => {
                          const w = maxPower > 0 ? (item.total / maxPower) * 100 : 0;
                          return (
                            <div key={item.pw} className="flex items-center gap-1.5">
                              <span className="text-[9px] text-stone-500 w-7 text-right flex-shrink-0">{item.pw}</span>
                              <div className="flex-1 h-3 bg-stone-100 rounded-full overflow-hidden flex">
                                {item.attrs.map((attr) => (
                                  <div key={attr.attribute}
                                    style={{ width: `${item.total > 0 ? (attr.count / item.total) * w : 0}%`, backgroundColor: attr.color, minWidth: attr.count > 0 ? "4px" : "0" }}
                                    title={`${attributeLabel(attr.name, locale)}: ${attr.count}`} />
                                ))}
                              </div>
                              <span className="text-[9px] text-stone-600 w-5 text-right flex-shrink-0">{item.total}</span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* 颜色分布 */}
                  <div className="bg-white rounded-xl border border-stone-200 shadow-sm p-3">
                    <h3 className="text-xs text-stone-500 font-semibold uppercase tracking-wide mb-2">{t("Colors", "颜色分布", "สัดส่วนสี")}</h3>
                    {stats.attrDistribution.length === 0 ? (
                      <p className="text-xs text-stone-400 py-3 text-center">{t("No data", "暂无数据", "ยังไม่มีข้อมูล")}</p>
                    ) : (
                      <div className="space-y-1.5">
                        {stats.attrDistribution.map((attr) => {
                          const pct = stats.mainCount > 0 ? (attr.count / stats.mainCount) * 100 : 0;
                          return (
                            <div key={attr.attribute} className="flex items-center gap-1.5">
                              <div className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ backgroundColor: attr.color }} />
                              <span className="text-[10px] text-stone-600 w-8 flex-shrink-0">{attributeLabel(attr.name, locale)}</span>
                              <span className="text-[10px] text-stone-500 w-4 text-right flex-shrink-0">{attr.count}</span>
                              <div className="flex-1 h-1.5 bg-stone-100 rounded-full overflow-hidden"><div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: attr.color }} /></div>
                              <span className="text-[9px] text-stone-400 w-7 text-right flex-shrink-0">{pct.toFixed(0)}%</span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* 特性统计 */}
                  <div className="bg-white rounded-xl border border-stone-200 shadow-sm p-3">
                    <h3 className="text-xs text-stone-500 font-semibold uppercase tracking-wide mb-2">{t("Traits", "特性统计", "สถิติคุณลักษณะ")}</h3>
                    {stats.featureDistribution.length === 0 ? (
                      <p className="text-xs text-stone-400 py-3 text-center">{t("No trait data", "暂无特性数据", "ยังไม่มีข้อมูลคุณลักษณะ")}</p>
                    ) : (
                      <div className="flex flex-col gap-1">
                        {stats.featureDistribution.map((item) => {
                          const w = maxFeature > 0 ? (item.total / maxFeature) * 100 : 0;
                          return (
                            <div key={item.feature} className="flex items-center gap-1.5">
                              <span className="text-[9px] text-stone-500 w-12 text-right flex-shrink-0 truncate" title={traitLabel(item.feature, locale)}>
                                {traitLabel(item.feature, locale)}
                              </span>
                              <div className="flex-1 h-3 bg-stone-100 rounded-full overflow-hidden flex">
                                {item.attrs.map((attr) => (
                                  <div key={attr.attribute}
                                    style={{ width: `${item.total > 0 ? (attr.count / item.total) * w : 0}%`, backgroundColor: attr.color, minWidth: attr.count > 0 ? "4px" : "0" }}
                                    title={`${attributeLabel(attr.name, locale)}: ${attr.count}`} />
                                ))}
                              </div>
                              <span className="text-[9px] text-stone-600 w-5 text-right flex-shrink-0">{item.total}</span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
      {expandedPrint && <CardDetailModal card={expandedPrint} db={db} onClose={() => setExpandedPrint(null)} />}
    </div>
  );
}
