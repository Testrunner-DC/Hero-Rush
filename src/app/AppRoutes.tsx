import { lazy, Suspense, type ReactNode } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";
import { useCardCatalog } from "../features/cards/CardCatalogProvider";
import { useDeckWorkspace } from "../features/decks/DeckWorkspaceProvider";
import AppShell from "./AppShell";
import LazyRouteBoundary from "./LazyRouteBoundary";
import AuthPage from "../pages/AuthPage";
import CardSearchPage from "../pages/CardSearchPage";
import ChatPage from "../pages/ChatPage";
import DeckBuilderPage from "../pages/DeckBuilderPage";
import DeckPlazaPage from "../pages/DeckPlazaPage";
import HelpPage from "../pages/HelpPage";
import ProfilePage from "../pages/ProfilePage";
import SettingsPage from "../pages/SettingsPage";
import WelcomePage from "../pages/WelcomePage";

const BattlePageV2 = lazy(() => import("../pages/BattlePageV2"));
const BattleSandboxPageV2 = lazy(() => import("../pages/BattleSandboxPageV2"));
const AdminPage = lazy(() => import("../pages/AdminPage"));

function deferred(content: ReactNode, label: string) {
  return <LazyRouteBoundary><Suspense fallback={<div className="grid h-full place-items-center bg-slate-950 text-white/60">{label}</div>}>{content}</Suspense></LazyRouteBoundary>;
}

export default function AppRoutes() {
  const { isAuthenticated } = useAuth();
  const { db, cardMap, loading, error } = useCardCatalog();
  const decks = useDeckWorkspace();
  if (loading) return <div className="grid min-h-screen place-items-center bg-[#fcfaf7] text-stone-500">加载卡牌数据中...</div>;
  if (error || !db) return <div className="grid min-h-screen place-items-center bg-[#fcfaf7] text-red-600" role="alert">卡牌数据加载失败：{error}</div>;
  return <AppShell><Routes>
    <Route path="/" element={<WelcomePage db={db} />} />
    <Route path="/login" element={<AuthPage />} /><Route path="/chat" element={<ChatPage />} />
    <Route path="/search" element={<CardSearchPage db={db} cardMap={cardMap} />} />
    <Route path="/plaza" element={<DeckPlazaPage db={db} cardMap={cardMap} onLoadDeck={decks.loadDeckFromPlaza} />} />
    <Route path="/builder" element={<DeckBuilderPage db={db} cardMap={cardMap} deckName={decks.deckName} setDeckName={decks.setDeckName} mainDeck={decks.mainDeck} stats={decks.stats} savedDecks={decks.savedDecks} onAdd={decks.addToDeck} onRemove={decks.removeFromDeck} onClear={decks.clearDeck} onSave={decks.saveDeck} onSaveAs={decks.saveDeckAs} onLoad={decks.loadDeck} onDelete={decks.deleteDeck} onShare={decks.shareDeck} />} />
    <Route path="/battle" element={deferred(<BattlePageV2 db={db} savedDecks={decks.savedDecks} cardMap={cardMap} />, "加载 V2 对战…")} />
    <Route path="/battle-v2" element={<Navigate to="/battle" replace />} />
    <Route path="/battle/sandbox" element={deferred(<BattleSandboxPageV2 db={db} />, "加载规则沙盒…")} />
    <Route path="/admin" element={deferred(<AdminPage />, "加载管理后台…")} />
    <Route path="/help" element={<HelpPage />} /><Route path="/settings" element={<SettingsPage />} />
    <Route path="/profile" element={isAuthenticated ? <ProfilePage /> : <Navigate to="/login" replace />} />
  </Routes></AppShell>;
}
