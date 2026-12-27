import type { ReactNode } from "react";
import { Link, NavLink, useLocation } from "react-router-dom";
import UserMenu from "../components/UserMenu";
import { MusicProvider, MusicToggle } from "../features/music/Music";
import { useDeckWorkspace } from "../features/decks/DeckWorkspaceProvider";
import { LanguagePicker } from "../i18n/LanguagePicker";
import { useLocale } from "../i18n/locale";

export default function AppShell({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const { stats } = useDeckWorkspace();
  const { t } = useLocale();
  const tabs = [
    ["/battle", t("Play", "对战", "เล่น")],
    ["/search", t("Cards", "查卡", "การ์ด")],
    ["/builder", t("Builder", "组牌", "จัดเด็ค")],
    ["/plaza", t("Decks", "卡组广场", "คลังเด็ค")],
    ["/replays", t("History", "战绩", "ประวัติ")],
    ["/chat", t("Chat", "聊天", "แชต")],
    ["/help", t("Guide", "玩法指南", "คู่มือ")],
    ["/settings", t("Settings", "设置", "ตั้งค่า")],
  ];
  const battleWorkspace = /^\/battle(?:-v2|\/|$)/i.test(pathname);
  return <MusicProvider><div className="flex h-dvh flex-col overflow-hidden bg-[#fcfaf7]">
    {!battleWorkspace && <header className="relative z-50 flex shrink-0 flex-wrap items-center justify-between gap-x-3 border-b border-stone-200 bg-white px-4 lg:flex-nowrap lg:px-[3vw]">
      <Link to="/" aria-label="HeroRushArena" className="flex h-14 shrink-0 items-center gap-2 text-lg font-black italic tracking-tighter sm:text-xl">
        <img src="/logo.png" alt="" width="36" height="36" className="rounded-lg bg-[#be1b2a] p-1" />
        <span className="hidden sm:inline">HeroRush<span className="text-[#c81d28]">Arena</span></span><abbr className="no-underline sm:hidden" title="HeroRushArena">HRA</abbr>
      </Link>
      <nav aria-label={t("Main", "主导航", "เมนูหลัก")} className="order-last flex h-10 w-full items-stretch gap-5 overflow-x-auto text-sm font-semibold [scrollbar-width:none] lg:order-none lg:mx-4 lg:h-16 lg:w-auto lg:gap-[1.65vw]">
        {tabs.map(([path, label]) => <NavLink key={path} to={path}
          className={({ isActive }) => "flex shrink-0 items-center border-b-[3px] pt-[3px] transition-colors " +
            (isActive ? "border-red-600 text-red-700" : "border-transparent text-slate-600 hover:text-red-700")}>
          {label}{path === "/builder" && stats.mainCount > 0 &&
            <span className={"ml-1 text-[10px] " + (stats.allValid ? "text-green-700" : "text-amber-700")}>{stats.mainCount}/50</span>}
        </NavLink>)}
      </nav>
      <div className="flex shrink-0 items-center gap-1 sm:gap-2">{pathname !== "/admin" && <MusicToggle />}<LanguagePicker /><UserMenu /></div>
    </header>}
    <main className="min-h-0 flex-1 overflow-hidden">{children}</main>
  </div></MusicProvider>;
}
