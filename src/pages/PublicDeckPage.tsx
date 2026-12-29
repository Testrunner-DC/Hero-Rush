import "../design/workspace.css";
import "../design/cards.css";
import { useEffect, useMemo, useState } from "react";
import { Link, Navigate, useNavigate, useParams, useSearchParams } from "react-router-dom";
import type { Card, CardDatabase, Deck } from "@hero-rush/game-core/card";
import DeckDetailView from "../components/DeckDetailView";
import DeckReport from "../components/DeckReport";
import { useAuth } from "../hooks/useAuth";
import { recordDeckEvent } from "../services/deckVersions";
import DeckImageDialog from "../components/DeckImageDialog";
import { useDeckWorkspace } from "../features/decks/DeckWorkspaceProvider";
import { publishedItem } from "../features/decks/deckLibrary";
import { publicDeckPath } from "../features/decks/deckLinks";
import { loadPublicStarters } from "../features/decks/starters";
import { useLocale } from "../i18n/locale";
import { usePublishedDeck } from "../hooks/useDecks";
import { copyDeckText, encodeDeck } from "../utils/deckCode";

type Catalog = { db: CardDatabase; cardMap: Map<string, Card> };

export default function PublicDeckPage({ legacyImageLink, ...props }: Catalog & { legacyImageLink?: boolean }) {
  const { source = "", deckId = "" } = useParams();
  if (legacyImageLink) return <Navigate replace to={publicDeckPath(source, deckId, true)} />;
  return <PublicDeck key={`${source}:${deckId}`} {...props} source={source} deckId={deckId} />;
}

function PublicDeck({ db, cardMap, source, deckId }: Catalog & { source: string; deckId: string }) {
  const { t } = useLocale();
  const { loadDeckFromPlaza } = useDeckWorkspace();
  const { user } = useAuth();
  const [refresh,bump]=useState(0);
  const navigate = useNavigate();
  const [search, setSearch] = useSearchParams();
  const showImage = search.get("image") === "1";
  const toggleImage = (open: boolean) => setSearch(current => {
    const next = new URLSearchParams(current);
    if (open) next.set("image", "1");
    else next.delete("image");
    return next;
  }, { replace: true });
  const starterId = source === "starter" && /^SD0[1-6]$/.test(deckId) ? deckId : null;
  const publishedId = source === "public" && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(deckId) ? deckId : null;
  const published = usePublishedDeck(publishedId);
  const [state, setState] = useState<{ deck: Deck | null } | "failed">();
  const [attempt, setAttempt] = useState(0);
  const details = publicDeckPath(source, deckId);
  const poster = publicDeckPath(source, deckId, true);

  useEffect(() => {
    if (!starterId) return;
    let active = true;
    loadPublicStarters(db).then(starters => {
      if (active) setState({ deck: starters.find(starter => starter.series === starterId)?.deck ?? null });
    }, () => { if (active) setState("failed"); });
    return () => { active = false; };
  }, [starterId, db, attempt]);

  const unknown = t("Unknown player", "未知玩家", "ไม่ทราบชื่อผู้เล่น");
  const row = published.state?.row;
  const publishedDeck = useMemo(() => row ? publishedItem(row, cardMap, unknown)?.deck ?? null : null, [row, cardMap, unknown]);
  const deck = starterId ? (state === "failed" ? null : state?.deck) : publishedDeck;
  const failed = state === "failed" || published.state?.failed;
  if ((starterId && !state) || (publishedId && !published.state)) return <div role="status" className="p-6">{t("Loading deck…", "正在加载卡组…", "กำลังโหลดเด็ค…")}</div>;
  if (!deck) return <section className="hra-public-deck-message">
    <h1>{failed ? t("Could not load the deck", "卡组加载失败", "โหลดเด็คไม่สำเร็จ")
      : t("This public deck is unavailable", "该卡组不存在或已取消公开", "เด็คสาธารณะนี้ไม่พร้อมใช้งาน")}</h1>
    {failed && <button onClick={publishedId ? published.retry : () => { setState(undefined); setAttempt(current => current + 1); }}>{t("Try again", "重试", "ลองอีกครั้ง")}</button>}
    <Link to="/plaza">{t("Back to decks", "返回卡组", "กลับไปที่เด็ค")}</Link>
  </section>;

  return <div className="hra-cards hra-public-deck h-full">
    <DeckDetailView deck={deck} db={db} cardMap={cardMap} publicPath={details} onShowImage={() => toggleImage(true)}
      onBack={() => navigate("/plaza")} onLoad={() => loadDeckFromPlaza(deck, "external")}
      versionTools={row && <DeckReport key={user?.id??"anon"} id={row.id} owner={user?.id} revision={row.revision} refresh={refresh}/>}
      onCopyCode={async () => {
        const copied=await copyDeckText(encodeDeck(deck), t("Copy deck code", "复制卡组码", "คัดลอกรหัส"));
        if(copied && row && user) void recordDeckEvent(user.id,row.id,row.revision,"copy").then(()=>bump(n=>n+1)).catch(()=>{});
        return copied;
      }} />
    {showImage && <DeckImageDialog deck={deck} db={db} cardMap={cardMap} detailPath={details} imagePath={poster} onClose={() => toggleImage(false)} />}
  </div>;
}
