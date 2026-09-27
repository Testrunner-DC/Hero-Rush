import type { ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import UserMenu from "../components/UserMenu";
import { useDeckWorkspace } from "../features/decks/DeckWorkspaceProvider";

const NAV_TABS = [
  { path: "/chat", label: "聊天" }, { path: "/search", label: "卡查" },
  { path: "/plaza", label: "卡组广场" }, { path: "/builder", label: "组卡器" },
  { path: "/battle", label: "对战" }, { path: "/help", label: "帮助" },
  { path: "/settings", label: "设置" },
] as const;

export default function AppShell({ children }: { children: ReactNode }) {
  const location = useLocation();
  const { stats } = useDeckWorkspace();
  const battleWorkspace = location.pathname === "/battle" || location.pathname.startsWith("/battle/") || location.pathname === "/battle-v2";
  return <div className="flex h-screen flex-col overflow-hidden bg-[#fcfaf7]">
    {!battleWorkspace && <header className="sticky top-0 z-50 flex h-12 flex-shrink-0 items-center gap-4 border-b border-stone-200 bg-white/80 px-4 shadow-sm backdrop-blur-md">
      <Link to="/" className="flex items-center gap-1.5 whitespace-nowrap transition hover:opacity-80"><div className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-md bg-[#b71c1c]"><img src="/logo.png" alt="Logo" className="h-5 w-5 object-contain" /></div><span className="text-sm font-bold tracking-wide text-stone-800">斗界竞技场</span></Link>
      <nav className="scrollbar-thin flex h-full items-center gap-0 overflow-x-auto">{NAV_TABS.map((tab) => { const active = location.pathname === tab.path; return <Link key={tab.path} to={tab.path} className={`relative flex h-full items-center whitespace-nowrap px-3 text-sm font-medium transition ${active ? "text-msa-700 after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-full after:bg-msa-500" : "text-stone-500 hover:text-stone-700"}`}>{tab.label}{tab.path === "/builder" && stats.mainCount > 0 && <span className={`ml-1.5 rounded-full px-1.5 py-0.5 text-[10px] ${stats.allValid ? "bg-green-100 text-green-700" : "bg-amber-100 text-amber-700"}`}>{stats.mainCount}/50</span>}</Link>; })}</nav>
      <div className="ml-auto"><UserMenu /></div>
    </header>}
    <main className="flex-1 overflow-hidden">{children}</main>
  </div>;
}
