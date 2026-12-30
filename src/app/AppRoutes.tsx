import { lazy, Suspense, useEffect, useState, type ReactNode } from "react";
import { Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";
import { needsCards, useCardCatalog } from "../features/cards/CardCatalogProvider";
import type { DeckWorkspaceValue } from "../features/decks/DeckWorkspaceProvider";
import AppShell from "./AppShell";
import LazyRouteBoundary, { RetryPage } from "./LazyRouteBoundary";
import { useLocale } from "../i18n/locale";
import { signInParams } from "../hooks/useSignInDialog";

// Start just the requested module while its catalog is in flight. The browser
// shares import() with React.lazy; a failed warm-up cannot poison the next attempt.
const cardRoutes = {
  "/tournaments": () => import("../pages/TournamentsPage"),
  "/search": () => import("../pages/CardSearchPage"),
  "/rules": () => import("../pages/RulingsPage"),
  "/builder": () => import("../pages/DeckBuilderPage"),
  "/plaza": () => import("../pages/DeckPlazaPage"),
  "/plaza/detail": () => import("../pages/PublicDeckPage"),
  "/battle": () => import("../pages/BattlePageV2"),
  "/battle/sandbox": () => import("../pages/BattleSandboxPageV2"),
};

const DeckWorkspaceProvider = lazy(() => import("../features/decks/DeckWorkspaceProvider"));
const PolicyPage = lazy(() => import("../pages/PolicyPage"));
const WelcomePage = lazy(() => import("../pages/WelcomePage"));
const AuthModal = lazy(() => import("../components/AuthModal"));
const TournamentsPage = lazy(cardRoutes["/tournaments"]);
const CardSearchPage = lazy(cardRoutes["/search"]);
const ChatPage = lazy(() => import("../pages/ChatPage"));
const DeckBuilderPage = lazy(cardRoutes["/builder"]);
const DeckPlazaPage = lazy(cardRoutes["/plaza"]);
const PublicDeckPage = lazy(cardRoutes["/plaza/detail"]);
const HelpPage = lazy(() => import("../pages/HelpPage"));
const RulingsPage = lazy(cardRoutes["/rules"]);
const ProfilePage = lazy(() => import("../pages/ProfilePage"));
const RewardsPage = lazy(() => import("../pages/RewardsPage"));
const SettingsPage = lazy(() => import("../pages/SettingsPage"));


const BattlePageV2 = lazy(cardRoutes["/battle"]);
const BattleSandboxPageV2 = lazy(cardRoutes["/battle/sandbox"]);
const AdminPage = lazy(() => import("../pages/AdminPage"));
const ReplayPage = lazy(() => import("../pages/ReplayPage"));
const ObservePage = lazy(() => import("../pages/ObservePage"));

function deferred(content: ReactNode, label: string) {
  return <LazyRouteBoundary><Suspense fallback={<div className="hra-wait grid h-full place-items-center" role="status">{label}</div>}>{content}</Suspense></LazyRouteBoundary>;
}

export default function AppRoutes() {
  const { isAuthenticated, isLoading, restoreFailed } = useAuth();
  const { t } = useLocale();
  const { pathname, search, hash, state } = useLocation();
  const navigate = useNavigate();
  const { db, cardMap, loading, error } = useCardCatalog();
  // Keep unsaved edits alive across navigation, without loading the editor on unrelated visits.
  const needsDecks = /^\/(builder|plaza|tournaments|battle)(?:\/|$)/i.test(pathname)
    || (pathname === "/" && (hash.startsWith("#deck=") || /[?&](deck|code)=/.test(search)));
  const [openedDecks, setOpenedDecks] = useState(false);
  useEffect(() => { if (needsDecks) setOpenedDecks(true); }, [needsDecks]);
  const waiting = t("Loading…", "加载中…", "กำลังโหลด…");
  const guarded = (element: ReactNode) => isLoading ? <div className="p-6">{waiting}</div> : isAuthenticated ? element : null;
  const tutorial = /^\/battle\/sandbox\/?$/i.test(pathname) && new URLSearchParams(search).has("lesson");
  const protectedPage = tutorial || /^\/(?:battle|tournaments|profile|replays|rewards)\/?$/i.test(pathname)
    || /^\/observe\/[^/]+\/?$/i.test(pathname)
    || (/^\/battle\/sandbox\/?$/i.test(pathname) && state?.source !== "issue-review");
  const legacyLogin = /^\/login\/?$/i.test(pathname);
  const login = new URLSearchParams(search).get("login");
  const recover = hash.startsWith("#recover=");
  const finishSignIn = () => navigate({ pathname, search: signInParams(new URLSearchParams(search), false).toString(), hash: recover ? "" : hash }, { replace: true, state });
  const closeSignIn = () => {
    if (protectedPage && !isAuthenticated) navigate(tutorial ? "/help" : "/", { replace: true });
    else finishSignIn();
  };
  const cardRoute = needsCards(pathname);
  useEffect(() => {
    if (db || !cardRoute || (protectedPage && !isAuthenticated)) return;
    const route = (pathname.startsWith("/plaza/") ? "/plaza/detail" : pathname.toLowerCase().replace(/\/+$/, "")) as keyof typeof cardRoutes;
    void cardRoutes[route]?.().catch(() => {});
  }, [db, pathname, cardRoute, protectedPage, isAuthenticated]);
  const publicPolicy = /^\/(terms|privacy)\/?$/i.test(pathname);
  const routes = (decks: DeckWorkspaceValue | null) => {
    if (restoreFailed && !publicPolicy) return <RetryPage />;
    if (cardRoute && !db && error) return <RetryPage library />;
    if (cardRoute && (loading || !db)) return <div className="hra-wait grid h-full place-items-center" role="status">{waiting}</div>;
    return <Routes>
    <Route path="/" element={<WelcomePage />} />
    <Route path="/terms" element={<PolicyPage key="terms" page="terms" />} />
    <Route path="/privacy" element={<PolicyPage key="privacy" page="privacy" />} />
    <Route path="/login" element={<Navigate replace to={{ pathname: "/", search: "?login=1", hash }} />} />
    <Route path="/chat" element={<ChatPage />} />
    <Route path="/search" element={db && <CardSearchPage db={db} cardMap={cardMap} />} />
    <Route path="/rules" element={<RulingsPage cardMap={cardMap} />} />
    <Route path="/plaza" element={db && decks && <DeckPlazaPage db={db} cardMap={cardMap} onLoadDeck={decks.loadDeckFromPlaza} />} />
    <Route path="/plaza/:source/:deckId" element={db && <PublicDeckPage db={db} cardMap={cardMap} />} />
    <Route path="/plaza/:source/:deckId/image" element={db && <PublicDeckPage db={db} cardMap={cardMap} legacyImageLink />} />
    <Route path="/builder" element={db && decks && <DeckBuilderPage db={db} cardMap={cardMap} deckName={decks.deckName} setDeckName={decks.setDeckName} mainDeck={decks.mainDeck} rushDeck={decks.rushDeck} resetRush={decks.resetRush} stats={decks.stats} savedDecks={decks.savedDecks} onAdd={decks.addToDeck} onSelectPrint={decks.selectPrint} onRemove={decks.removeFromDeck} onClear={decks.clearDeck} onSave={decks.saveDeck} onSaveAs={decks.saveDeckAs} onLoad={decks.loadDeck} onDelete={decks.deleteDeck} onShare={decks.shareDeck} />} />
    <Route path="/tournaments" element={db && decks && guarded(<TournamentsPage db={db} savedDecks={decks.savedDecks} cardMap={cardMap} />)} />
    <Route path="/battle" element={db && decks && guarded(<BattlePageV2 db={db} savedDecks={decks.savedDecks} cardMap={cardMap} />)} />
    <Route path="/battle/sandbox" element={db && (state?.source === 'issue-review' ? <BattleSandboxPageV2 db={db} /> : guarded(<BattleSandboxPageV2 db={db} />))} />
    <Route path="/admin/*" element={<AdminPage />} />
    <Route path="/help" element={<HelpPage />} /><Route path="/settings" element={<SettingsPage />} />
    <Route path="/profile" element={guarded(<ProfilePage />)} />
    <Route path="/rewards" element={guarded(<RewardsPage />)} />
    <Route path="/replays" element={guarded(<ReplayPage />)} />
    <Route path="/observe/:matchId" element={guarded(<ObservePage />)} />
    <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>;
  };
  return <AppShell>
    {deferred(needsDecks || openedDecks ? <DeckWorkspaceProvider>{routes}</DeckWorkspaceProvider> : routes(null), waiting)}
    {!legacyLogin && !isLoading && (recover || login === "recovery" || (!isAuthenticated && (login === "1" || protectedPage)))
      && deferred(<AuthModal open recovery={recover || login === "recovery"} onClose={closeSignIn} onSuccess={finishSignIn} />, waiting)}
  </AppShell>;
}
