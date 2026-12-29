import { useEffect, useMemo, useState } from "react";
import { useLocale } from "../i18n/locale";
import { useCardText } from "../i18n/cardText";
import { attributeLabel, deckLabel, traitLabel } from "../i18n/deck";
import type { CardDatabase, Card, Deck } from "@hero-rush/game-core/card";
import CardDetailModal from "./CardDetailModal";
import CardDetailSidebar from "./CardDetailSidebar";
import LocalizedCardFace from "./LocalizedCardFace";
import PaginationControls from "./PaginationControls";
import { CARD_PAGE_SIZE, paginateItems } from "../utils/pagination";
import { copyDeckText, deckShareLink } from "../utils/deckCode";
import { analyzeDeck } from "../features/decks/deckAnalysis";
import { stackDeckEntries } from "../features/decks/deckStacks";

type DeckSortMode = "cost" | "power" | "distance" | "number";

export default function DeckDetailView({ deck, onShowImage, cardMap, db, onBack, onLoad, onDelete, onCopyCode, publicPath, versionTools }: {
  versionTools?: React.ReactNode;
  deck: Deck; onShowImage: () => void; cardMap: Map<string, Card>; db: CardDatabase;
  onBack: () => void; onLoad: () => void; onDelete?: () => void; onCopyCode: () => Promise<boolean>;
  publicPath?: string;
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

  const handleCopy = async () => setCopied(await onCopyCode());
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  const handleShare = async () => {
    const url = publicPath ? new URL(publicPath, window.location.origin).href : deckShareLink(deck, window.location.origin);
    if (await copyDeckText(url, t("Copy the deck link", "复制以下链接分享卡组", "คัดลอกลิงก์เด็ค"))) {
      alert(t("Deck link copied!", "分享链接已复制到剪贴板!", "คัดลอกลิงก์เด็คแล้ว"));
    }
  };

  const stats = useMemo(() => analyzeDeck(deck, cardMap, db), [deck, cardMap, db]);
  const sortedCards = useMemo(() => {
    const arr = [...stats.cards];
    arr.sort(({ card: a }, { card: b }) => {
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
  }, [stats.cards, sortMode, sortAsc]);

  const cardPagination = useMemo(
    () => paginateItems(sortedCards, cardPage, CARD_PAGE_SIZE),
    [sortedCards, cardPage],
  );

  useEffect(() => {
    setCardPage(1);
  }, [deck, sortMode, sortAsc]);

  const displayCard = selectedCardDetail ?? sortedCards[0]?.card ?? null;
  const rushStacks = stackDeckEntries(deck.rush_deck ?? []);
  const isValid = stats.valid;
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
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--muted)] pl-6">
          <span>{author}</span>
          {deck.author_avatar_url?.startsWith("/assets/outfits/")&&<img src={deck.author_avatar_url} alt="" className="size-6 rounded-full"/>}
          {deck.user_id && <span className="break-all">· ID {deck.user_id}</span>}
          {formattedDate && (<><span>·</span><span>{formattedDate}</span></>)}
        </div>
        {deck.description && <p className="max-h-20 overflow-auto whitespace-pre-line break-words pl-6 text-sm text-[var(--ink)]">{deck.description}</p>}
        {versionTools}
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
            <button type="button" aria-haspopup="dialog" onClick={onShowImage} className="hra-deck-image-link">{t("Deck image", "卡组图", "ภาพเด็ค")}</button>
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
                  {cardPagination.items.map(({ card, count },stackIndex) => (
                    <button key={card.card_no+":"+stackIndex} type="button" className="flex min-w-0 flex-col items-center cursor-pointer group"
                      onClick={() => {
                        setSelectedCardDetail(card);
                        if (window.matchMedia("(width < 1024px)").matches) setExpandedPrint(card);
                      }}>
                      <div className="w-full">
                        <div className={`relative w-full aspect-[746/1041] rounded overflow-hidden bg-gray-100 border-2 transition ${selectedCardDetail?.card_no === card.card_no ? "border-red-500 shadow-md" : "border-stone-200 group-hover:border-red-400 group-hover:shadow-md"}`}>
                          {card.image_url ? (
                            <LocalizedCardFace card={card} intent="thumb" />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-[10px] text-gray-400">{t("Unavailable", "暂无", "ไม่มี")}</div>
                          )}
                          <b className="hra-deck-copy-count">×{count}</b>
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
            <section className="mt-4 border-t border-[var(--line)] pt-3">
              <h2 className="mb-2 text-sm font-bold text-[var(--ink)]">{t("Rush Points", "冲击卡", "รัชพอยต์")}</h2>
              {rushStacks.length ? <ul className="flex flex-wrap gap-2">{rushStacks.map(({ card_no, count }) => {
                const card = cardMap.get(card_no);
                return <li key={card_no}><button className="flex items-center gap-2 bg-[var(--surface)] px-2 py-1 text-xs" type="button"
                  disabled={!card} onClick={() => { if (card) setExpandedPrint(card); }}>{card_no}<b className="text-[var(--ink)]">×{count}</b></button></li>;
              })}</ul> : <p className="text-xs text-[var(--muted)]">{t("Automatic selection", "自动配置冲击卡", "เลือกรัชพอยต์อัตโนมัติ")}</p>}
            </section>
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
