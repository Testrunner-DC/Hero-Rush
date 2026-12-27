import { lazy, Suspense, type ReactNode } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";
import { needsCards, useCardCatalog } from "../features/cards/CardCatalogProvider";
import { useDeckWorkspace } from "../features/decks/DeckWorkspaceProvider";
import AppShell from "./AppShell";
import LazyRouteBoundary from "./LazyRouteBoundary";
import WelcomePage from "../pages/WelcomePage";
import { useLocale } from "../i18n/locale";
import { useLocation } from "react-router-dom";

const AuthPage = lazy(() => import("../pages/AuthPage"));
const CardSearchPage = lazy(() => import("../pages/CardSearchPage"));
const ChatPage = lazy(() => import("../pages/ChatPage"));
const DeckBuilderPage = lazy(() => import("../pages/DeckBuilderPage"));
const DeckPlazaPage = lazy(() => import("../pages/DeckPlazaPage"));
const HelpPage = lazy(() => import("../pages/HelpPage"));
const ProfilePage = lazy(() => import("../pages/ProfilePage"));
const SettingsPage = lazy(() => import("../pages/SettingsPage"));


const BattlePageV2 = lazy(() => import("../pages/BattlePageV2"));
const BattleSandboxPageV2 = lazy(() => import("../pages/BattleSandboxPageV2"));
const AdminPage = lazy(() => import("../pages/AdminPage"));
const ReplayPage = lazy(() => import("../pages/ReplayPage"));
const ObservePage = lazy(() => import("../pages/ObservePage"));

function deferred(content: ReactNode, label: string) {
  return <LazyRouteBoundary><Suspense fallback={<div className="grid h-full place-items-center bg-slate-950 text-white/60">{label}</div>}>{content}</Suspense></LazyRouteBoundary>;
}

export default function AppRoutes() {
  const { isAuthenticated, isLoading } = useAuth();
  const { t } = useLocale();
  const { pathname, hash } = useLocation();
  const { db, cardMap, loading, error } = useCardCatalog();
  const decks = useDeckWorkspace();
  const waiting = t("Loading…", "加载中…", "กำลังโหลด…");
  const guarded = (element: ReactNode) => isLoading ? <div className="p-6">{waiting}</div>
    : isAuthenticated ? element : <Navigate to="/login" replace state={pathname === "/replays" ? { replayHash: hash } : null} />;
  const cardRoute = needsCards(pathname);
  if (cardRoute && !db && error) return <div role="alert" className="grid min-h-screen place-content-center gap-4">
    {t("Card library unavailable", "卡库暂时无法加载", "โหลดคลังการ์ดไม่ได้")}
    <button onClick={() => window.location.reload()}>{t("Retry", "重试", "ลองอีกครั้ง")}</button></div>;
  return <AppShell>{cardRoute && (loading || !db)
    ? <div className="grid h-full place-items-center" role="status">{waiting}</div>
    : deferred(<Routes>
    <Route path="/" element={<WelcomePage />} />
    <Route path="/login" element={<AuthPage />} /><Route path="/chat" element={<ChatPage />} />
    <Route path="/search" element={db && <CardSearchPage db={db} cardMap={cardMap} />} />
    <Route path="/plaza" element={db && <DeckPlazaPage db={db} cardMap={cardMap} onLoadDeck={decks.loadDeckFromPlaza} />} />
    <Route path="/builder" element={db && <DeckBuilderPage db={db} cardMap={cardMap} deckName={decks.deckName} setDeckName={decks.setDeckName} mainDeck={decks.mainDeck} rushDeck={decks.rushDeck} resetRush={decks.resetRush} stats={decks.stats} savedDecks={decks.savedDecks} onAdd={decks.addToDeck} onRemove={decks.removeFromDeck} onClear={decks.clearDeck} onSave={decks.saveDeck} onSaveAs={decks.saveDeckAs} onLoad={decks.loadDeck} onDelete={decks.deleteDeck} onShare={decks.shareDeck} />} />
    <Route path="/battle" element={db && <BattlePageV2 db={db} savedDecks={decks.savedDecks} cardMap={cardMap} />} />
    <Route path="/battle-v2" element={<Navigate to="/battle" replace />} />
    <Route path="/battle/sandbox" element={db && <BattleSandboxPageV2 db={db} />} />
    <Route path="/admin" element={<AdminPage />} />
    <Route path="/help" element={<HelpPage />} /><Route path="/settings" element={<SettingsPage />} />
    <Route path="/profile" element={guarded(<ProfilePage />)} />
    <Route path="/replays" element={guarded(<ReplayPage />)} />
    <Route path="/observe/:matchId" element={guarded(<ObservePage />)} />
    <Route path="*" element={<Navigate to="/" replace />} />
  </Routes>, waiting)}</AppShell>;
}
