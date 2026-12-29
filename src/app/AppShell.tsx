import {Unread} from "../components/Social";
import QueueNotice from "./QueueNotice";
import Ladybug from "../components/Ladybug";
import { guestFeedbackIdentity } from "../hooks/onlinePresence";
import { useAuth } from "../hooks/useAuth";
import { lazy, Suspense, useState, type ReactNode } from "react";
import {rewardTrial} from "../transport/http/rewards";
import LoginAwardNotice from "./LoginAwardNotice";
import { Link, NavLink, useLocation } from "react-router-dom";
import MaintenanceNotice from "../components/MaintenanceNotice";
import UserMenu from "../components/UserMenu";
import { ThemeToggle } from "../design/theme";
import "../design/shell.css";
import { MusicProvider, MusicToggle } from "../features/music/Music";
import { LanguagePicker } from "../i18n/LanguagePicker";
import { useLocale } from "../i18n/locale";

const FeedbackDialog=lazy(()=>import("../components/feedback/FeedbackDialog"));

export default function AppShell({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const { t } = useLocale();
  const [feedback,showFeedback]=useState(false);
  const {session}=useAuth();
  const title=t("Site feedback","站内反馈","ส่งความคิดเห็นเกี่ยวกับเว็บไซต์");
  const tabs = [
    ["/battle", t("Play", "对战", "เล่น")],
    ["/search", t("Cards", "查卡", "การ์ด")],
    ["/plaza", t("Decks", "卡组", "เด็ค")],
    ["/replays", t("History", "战绩", "ประวัติ")],
    ...(session&&rewardTrial?[["/rewards",t("Missions","任务","ภารกิจ")]]:[]),
    ["/chat", t("Chat", "聊天", "แชต")],
    ["/help", t("Guide", "玩法指南", "คู่มือ")],
    ["/settings", t("Settings", "设置", "ตั้งค่า")],
  ];
  const battleWorkspace = /^\/battle\/sandbox(?:\/|$)/i.test(pathname);
  return <MusicProvider><div className="hra-shell flex h-dvh flex-col overflow-hidden" data-page={pathname.split("/")[1] || "home"}>
    {!battleWorkspace && <header className="hra-mast relative z-50 flex shrink-0 flex-wrap items-center justify-between gap-x-2 px-3 lg:flex-nowrap lg:px-[3vw]">
      <Link to="/" aria-label="HeroRushArena" className="flex h-14 shrink-0 items-center gap-2 text-lg font-black italic tracking-tighter sm:text-xl">
        <img src="/hra.svg" width="114" height="50" alt="HeroRushArena" />
      </Link>
      <nav aria-label={t("Main", "主导航", "เมนูหลัก")} className="order-last flex h-10 w-full items-stretch gap-5 overflow-x-auto text-sm font-semibold [scrollbar-width:none] lg:order-none lg:mx-4 lg:h-16 lg:w-auto lg:gap-[1.65vw]">
        {tabs.map(([path, label]) => <NavLink key={path} to={path}
          className={({ isActive }) => "flex shrink-0 items-center border-b-[3px] pt-[3px] transition-colors " +
            (isActive || (path === "/plaza" && pathname === "/builder") ? "border-red-600 text-red-700" : "border-transparent text-slate-600 hover:text-red-700")}>
          {label}{path==="/chat"&&session&&<Unread key={session.user.id} actor={session.user.id}/>}
        </NavLink>)}
      </nav>
      <div className="hra-tools flex shrink-0 items-center gap-1 sm:gap-2">
        <button type="button" aria-label={title} aria-haspopup="dialog" title={title} data-site-feedback className="grid size-9 place-items-center" onClick={()=>showFeedback(true)}><Ladybug /></button>
        <ThemeToggle />{pathname !== "/admin" && <MusicToggle />}<LanguagePicker /><UserMenu /></div>
    </header>}
    {feedback && <Suspense fallback={null}><FeedbackDialog key={session?.user.id ?? "guest"} token={session?.access_token} guest={guestFeedbackIdentity} pathname={pathname} close={()=>showFeedback(false)} /></Suspense>}
    <QueueNotice />
    {rewardTrial&&session&&<LoginAwardNotice key={session.user.id} owner={session.user.id} token={session.access_token}/>}
    {!battleWorkspace && <MaintenanceNotice />}
    <main className="min-h-0 flex-1 overflow-hidden">{children}</main>
  </div></MusicProvider>;
}
