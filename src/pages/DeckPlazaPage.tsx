import "../design/workspace.css";
import "../design/cards.css";
import { useLocale } from "../i18n/locale";
import { useCardText } from "../i18n/cardText";
import { attributeLabel, deckLabel, deckImportError } from "../i18n/deck";
import { useState, useEffect, useMemo, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import type { CardDatabase, Card, Deck } from "@hero-rush/game-core/card";
import { inspectDeckCode, copyDeckText, encodeDeck, extractDeckCode, preconToDeck } from "../utils/deckCode";
import { useDeckWorkspace } from "../features/decks/DeckWorkspaceProvider";
import { loadStarters } from "../features/decks/starters";
import { indexLibrary, libraryItem, publishedItem, searchLibrary,
  type DeckCategory, type DeckDisplayItem, type LibrarySort, type LibraryTab } from "../features/decks/deckLibrary";
import { useAuth } from "../hooks/useAuth";
import { useDecks } from "../hooks/useDecks";
import { useFavorites } from "../hooks/useFavorites";
import AuthModal from "../components/AuthModal";
import PublishDeckModal from "../components/PublishDeckModal";
import PaginationControls from "../components/PaginationControls";
import CardImage from "../components/CardImage";
import { CARD_PAGE_SIZE, paginateItems } from "../utils/pagination";
import DeckDetailView from "../components/DeckDetailView";
import { exportDeckImage } from "../features/decks/exportDeckImage";

interface DeckPlazaPageProps {
  db: CardDatabase;
  cardMap: Map<string, Card>;
  onLoadDeck: (deck: Deck, source: "local" | "external") => void;
}

export default function DeckPlazaPage({ db, cardMap, onLoadDeck }: DeckPlazaPageProps) {
  const { locale, t } = useLocale();
  const cardText = useCardText();
  const navigate = useNavigate();
  const [preconItems, setPreconItems] = useState<DeckDisplayItem[]>([]);
  const { savedDecks, deleteDeck, importDeck } = useDeckWorkspace();
  const [importedName, setImportedName] = useState("");
  const [codeInput, setCodeInput] = useState("");
  const [importIssue, setImportError] = useState<"empty" | "missing" | string[] | null>(null);
  const importError = importIssue === "empty" ? t("This code contains an empty deck.", "解码成功，但卡组为空。", "รหัสนี้ไม่มีการ์ดในเด็ค")
    : importIssue === "missing" ? t("Enter a deck code or link.", "请输入卡组码或分享链接", "กรุณาใส่รหัสเด็คหรือลิงก์แชร์")
    : importIssue && deckImportError(importIssue, t);
  const [selection, select] = useState<DeckDisplayItem | null>(null);
  const selectedDeck = selection?.deck;
  const [preconLoading, setPreconLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<LibraryTab>("plaza");
  const [query, setQuery] = useState("");
  const [attributeFilter, setAttributeFilter] = useState<number | "all">("all");
  const [librarySort, setLibrarySort] = useState<LibrarySort>("featured");
  const [libraryPage, setLibraryPage] = useState(1);
  const [publishDeckName, setPublishDeckName] = useState("");
  const [publishing, setPublishing] = useState<Deck | null>(null);

  // ── Auth, cloud decks & favorites ──
  const { isAuthenticated } = useAuth();
  const { decks: publishedDecks, isLoading: cloudLoading, refresh } = useDecks("published");
  const { isFavorited, toggleFavorite } = useFavorites();
  const [showAuthModal, setShowAuthModal] = useState(false);
  const localItems = useMemo(() => savedDecks.map(deck => libraryItem(deck, "local", cardMap))
    .sort((a, b) => (b.deck.created_at || "").localeCompare(a.deck.created_at || "")), [savedDecks, cardMap]);
  const index = useMemo(() => {
    const unknown = t("Unknown player", "未知玩家", "ไม่ทราบชื่อผู้เล่น");
    const cloud = publishedDecks.map(row => publishedItem(row, cardMap, unknown)).filter(item => item !== null);
    return indexLibrary([...preconItems, ...cloud], cardMap, locale, cardText);
  }, [publishedDecks, preconItems, cardMap, locale, cardText, t]);

  // ── Favorite handler ──
  const handleFavoriteClick = useCallback((deckId: string | undefined) => {
    if (!isAuthenticated) {
      setShowAuthModal(true);
      return;
    }
    if (!deckId) return;
    toggleFavorite(deckId);
  }, [isAuthenticated, toggleFavorite]);

  // ── Load precon decks from JSON ──
  useEffect(() => {
    let cancelled = false;
    loadStarters().then(precons => {
      if (!cancelled) setPreconItems(precons.map(precon => ({
        deck: preconToDeck(precon, db), category: "precon", cardType: precon.card_type,
      })));
    }).catch(() => { if (!cancelled) setPreconItems([]); })
      .finally(() => { if (!cancelled) setPreconLoading(false); });
    return () => { cancelled = true; };
  }, [db]);

  const handleImport = () => {
    const code = extractDeckCode(codeInput);
    setImportedName("");
    if (!code) { setImportError("missing"); return; }
    const { deck, unsupported } = inspectDeckCode(code);
    if (!deck) { setImportError(unsupported); return; }
    if (!deck.main_deck.length) { setImportError("empty"); return; }
    const imported = importDeck(deck);
    if (!imported) return;
    setImportError(null);
    setImportedName(imported.name);
    setCodeInput("");
    setLibraryPage(1);
    select(libraryItem(imported, "local", cardMap));
  };

  const handleDeleteLocal = (item: DeckDisplayItem) => {
    if (item.category !== "local") return;
    const name = item.deck.name;
    if (!confirm(t(`Delete “${name}”?`, `确定要删除卡组「${name}」吗？`, `ลบ “${name}” หรือไม่`))) return;
    if (!deleteDeck(name)) return;
    if (publishDeckName === name) setPublishDeckName("");
    if (importedName === name) setImportedName("");
    select(null);
  };

  const handleLoadDeck = (item: DeckDisplayItem) => {
    onLoadDeck(item.deck, item.category === "local" ? "local" : "external");
    select(null);
  };

  const handleCopyCode = (deck: Deck) => copyDeckText(encodeDeck(deck), t("Copy this deck code", "复制以下卡组码：", "คัดลอกรหัสเด็คนี้"));
  const handleDownload = (deck: Deck) => exportDeckImage(deck, db, cardMap, locale);
  const libraryAttributeOptions = index.colors;
  const visibleLibraryItems = useMemo(() => activeTab === "mine" ? localItems
    : searchLibrary(index, query, attributeFilter, librarySort), [activeTab, localItems, index, query, attributeFilter, librarySort]);

  const libraryPagination = useMemo(
    () => paginateItems(visibleLibraryItems, libraryPage, CARD_PAGE_SIZE),
    [visibleLibraryItems, libraryPage],
  );

  useEffect(() => { setLibraryPage(1); }, [activeTab, query, attributeFilter, librarySort, locale]);

  const publishSource = localItems.find(item => item.deck.name === publishDeckName)?.deck ?? localItems[0]?.deck;
  const openPublish = () => {
    if (!isAuthenticated) setShowAuthModal(true);
    else if (!publishSource) navigate("/builder");
    else setPublishing(publishSource);
  };

  return (
    <div className="hra-cards hra-plaza h-full overflow-y-auto scrollbar-thin bg-[var(--msa-bg)]">
      <div className="space-y-4 p-4">
        <header className="hra-cards-title flex flex-wrap items-end justify-between gap-3">
          <div><p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[var(--msa-text-muted)]">HRA DECKS</p><h1 className="text-xl font-bold text-[var(--msa-text-primary)]">{t("Decks", "卡组", "เด็ค")}</h1><p className="text-xs text-[var(--msa-text-muted)]">{t("Browse starter decks, manage your decks and share them.", "查看官方预组，管理并分享自己的卡组。", "ดูเด็คเริ่มต้น จัดการและแชร์เด็คของคุณ")}</p></div>
          <button onClick={() => navigate("/builder")} className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-red-500">{t("＋ New deck", "＋ 新建卡组", "＋ สร้างเด็ค")}</button>
        </header>

        <div className="hra-plaza-tabs grid grid-cols-2 rounded-xl border border-[var(--msa-border)] bg-[var(--msa-surface)] p-1">{(["plaza", "mine"] as LibraryTab[]).map((tab) => <button key={tab} aria-pressed={activeTab === tab} onClick={() => setActiveTab(tab)} className={`rounded-lg px-4 py-2 text-sm font-medium transition ${activeTab === tab ? "bg-red-600 text-white shadow-sm" : "text-[var(--msa-text-muted)] hover:bg-[var(--msa-bg-alt)] hover:text-[var(--msa-text-primary)]"}`}>{tab === "mine" ? `${t("My decks", "我的卡组", "เด็คของฉัน")} (${localItems.length})` : t("Community decks", "卡组广场", "เด็คชุมชน")}</button>)}</div>

        {activeTab === "mine" ? <section className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--msa-border)] bg-[var(--msa-surface)] p-3">
          <input type="text" value={codeInput} onChange={(event) => { setCodeInput(event.target.value); setImportError(null); setImportedName(""); }} onKeyDown={(event) => { if (event.key === "Enter") handleImport(); }} placeholder={t("Paste a deck code or link", "粘贴卡组码或分享链接", "วางรหัสเด็คหรือลิงก์แชร์")} className="min-w-[260px] flex-1 rounded-lg border border-[var(--msa-border-strong)] bg-[var(--msa-bg)] px-3 py-2 text-sm text-[var(--msa-text-secondary)] focus:border-red-500 focus:outline-none" />
          <button onClick={handleImport} disabled={!codeInput.trim()} className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-40">{t("Import code", "导入卡组码", "นำเข้ารหัสเด็ค")}</button>
          <select value={publishSource?.name ?? ""} onChange={(event) => setPublishDeckName(event.target.value)} disabled={!localItems.length} className="max-w-[200px] rounded-lg border border-[var(--msa-border-strong)] bg-[var(--msa-bg)] px-3 py-2 text-sm text-[var(--msa-text-secondary)] disabled:opacity-40"><option value="">{t("Choose a deck to publish", "选择要发布的卡组", "เลือกเด็คที่จะเผยแพร่")}</option>{localItems.map((item) => <option key={item.deck.name} value={item.deck.name}>{deckLabel(item.deck.name, locale)}</option>)}</select>
          <button onClick={openPublish} className="rounded-lg border border-[var(--msa-border-strong)] bg-[var(--msa-bg-alt)] px-3 py-2 text-sm font-medium text-[var(--msa-text-secondary)]">{t("Publish deck", "发布卡组", "เผยแพร่เด็ค")}</button>
          {importError && <p role="alert" className="w-full text-xs text-red-500">{importError}</p>}{importedName && <p className="w-full text-xs text-emerald-600">{t(`Saved “${importedName}” to My decks.`, `已导入「${importedName}」并保存到我的卡组。`, `บันทึก “${importedName}” ลงในเด็คของฉันแล้ว`)}</p>}
        </section> : <section className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--msa-border)] bg-[var(--msa-surface)] p-3">
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("Search decks, authors or cards", "搜索卡组名称、作者或代表卡牌", "ค้นหาชื่อเด็ค ผู้สร้าง หรือการ์ด")} className="min-w-[260px] flex-1 rounded-lg border border-[var(--msa-border-strong)] bg-[var(--msa-bg)] px-3 py-2 text-sm text-[var(--msa-text-secondary)] focus:border-red-500 focus:outline-none" />
          <select value={attributeFilter} onChange={(event) => setAttributeFilter(event.target.value === "all" ? "all" : Number(event.target.value))} className="rounded-lg border border-[var(--msa-border-strong)] bg-[var(--msa-bg)] px-3 py-2 text-sm text-[var(--msa-text-secondary)]"><option value="all">{t("All colors", "全部颜色", "ทุกสี")}</option>{libraryAttributeOptions.map((attribute) => <option key={attribute} value={attribute}>{attributeLabel(db.attributes[String(attribute)]?.name || String(attribute), locale)}</option>)}</select>
          <select value={librarySort} onChange={(event) => setLibrarySort(event.target.value as LibrarySort)} className="rounded-lg border border-[var(--msa-border-strong)] bg-[var(--msa-bg)] px-3 py-2 text-sm text-[var(--msa-text-secondary)]"><option value="featured">{t("Featured", "热门推荐", "แนะนำ")}</option><option value="newest">{t("Newest", "最新发布", "ล่าสุด")}</option><option value="name">{t("By name", "按名称", "ตามชื่อ")}</option></select>
          <button onClick={() => setActiveTab("mine")} className="rounded-lg border border-[var(--msa-border-strong)] bg-[var(--msa-bg-alt)] px-3 py-2 text-sm font-medium text-[var(--msa-text-secondary)]">{t("Publish my deck", "发布我的卡组", "เผยแพร่เด็คของฉัน")}</button><span className="text-xs text-[var(--msa-text-muted)]">{visibleLibraryItems.length} {t("decks", "副", "เด็ค")}</span>
        </section>}

        {(preconLoading || cloudLoading) && activeTab === "plaza" && visibleLibraryItems.length === 0 ? <div className="grid grid-cols-1 min-[540px]:grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4">{[0, 1, 2, 3].map((index) => <div key={index} className="h-52 animate-pulse rounded-xl border border-[var(--msa-border)] bg-[var(--msa-surface)]" />)}</div> : libraryPagination.items.length === 0 ? <EmptyState message={activeTab === "mine" ? t("Create a deck or paste a deck code to get started.", "还没有自定义卡组，可新建或粘贴卡组码导入。", "สร้างเด็คหรือวางรหัสเพื่อนำเข้าเด็คแรก") : t("No public decks match your filters.", "没有符合条件的公开卡组。", "ไม่พบเด็คสาธารณะที่ตรงกับตัวกรอง")} /> : <><div className="hra-deck-grid grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">{libraryPagination.items.map((item) => <DeckCard key={`${item.category}-${item.deck.id || item.deck.name}-${item.deck.created_at || "preset"}`} item={item} db={db} cardMap={cardMap} onClick={() => select(item)} onLoad={() => handleLoadDeck(item)} onDelete={item.category === "local" ? () => handleDeleteLocal(item) : undefined} onFavoriteClick={handleFavoriteClick} favorited={item.deck.id ? isFavorited(item.deck.id) : false} onCopyCode={item.category === "local" ? () => handleCopyCode(item.deck) : undefined} onDeckImage={item.category === "local" ? () => handleDownload(item.deck) : undefined} />)}</div><PaginationControls page={libraryPagination.page} pageCount={libraryPagination.pageCount} total={libraryPagination.total} pageSize={CARD_PAGE_SIZE} onPageChange={setLibraryPage} /></>}
      </div>

      {selection && selectedDeck && <div className="hra-deck-overlay fixed inset-0 z-40 grid place-items-center bg-black/45 p-4 backdrop-blur-sm" onClick={() => select(null)}><section className="h-[min(90vh,900px)] w-[min(1180px,96vw)] overflow-hidden rounded-xl border border-[var(--msa-border-strong)] bg-[var(--msa-bg)] shadow-2xl" onClick={(event) => event.stopPropagation()}><DeckDetailView deck={selectedDeck} onDownload={() => handleDownload(selectedDeck)} cardMap={cardMap} db={db} onBack={() => select(null)} onLoad={() => handleLoadDeck(selection)} onDelete={selection.category === "local" ? () => handleDeleteLocal(selection) : undefined} onCopyCode={() => handleCopyCode(selectedDeck)} /></section></div>}
      <AuthModal open={showAuthModal} onClose={() => setShowAuthModal(false)} />
      {publishing && <PublishDeckModal deckName={publishing.name} cards={publishing.main_deck} onPublished={refresh} onClose={() => setPublishing(null)} />}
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
  const categoryLabel: Record<DeckCategory, string> = { precon: t("Starter", "预组", "เด็คเริ่มต้น"), cloud: t("Cloud", "云端", "คลาวด์"), local: t("Mine", "我的", "ของฉัน") };
  const categoryColor: Record<DeckCategory, string> = { precon: "bg-red-50 text-red-600", cloud: "bg-purple-50 text-purple-600", local: "bg-blue-50 text-blue-600" };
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
