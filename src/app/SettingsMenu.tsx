import { useEffect, useId, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useChangeLog } from "../components/ChangeLog";
import { useTournamentInbox } from "../components/TournamentBell";
import { ThemeToggle } from "../design/theme";
import { MusicToggle } from "../features/music/Music";
import { useAuth } from "../hooks/useAuth";
import { useSocialUnread } from "../hooks/useSocialUnread";
import { LanguagePicker } from "../i18n/LanguagePicker";
import { useLocale } from "../i18n/locale";
import { rewardTrial } from "../transport/http/rewards";
import "./settingsMenu.css";

function Icon({ path }: {path: string}) {
  return <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={path}/></svg>;
}

export default function SettingsMenu() {
  const { session } = useAuth();
  const { t } = useLocale();
  const { key } = useLocation();
  const [panel, setPanel] = useState<"settings" | "notifications" | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const gear = useRef<HTMLButtonElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const notices = useRef<HTMLButtonElement>(null);
  const id = useId();
  const log = useChangeLog();
  const chat = useSocialUnread(session?.user.id);
  const events = useTournamentInbox(session?.access_token, panel === "notifications");
  const unread = chat + events.count;
  const title = t("Settings", "设置", "ตั้งค่า");
  const inbox = t("Notifications", "通知", "การแจ้งเตือน");
  const pending = t("Unread updates", "有未读消息", "มีรายการที่ยังไม่ได้อ่าน");

  useEffect(() => setPanel(null), [key]);
  useEffect(() => {
    if (!panel) return;
    if (panel === "notifications") back.current?.focus();
    const outside = (e: Event) => {
      if (!root.current?.contains(e.target as Node)) setPanel(null);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || document.querySelector("dialog[open]")) return;
      setPanel(null);
      gear.current?.focus();
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [panel]);

  return <div ref={root} className="hra-preferences">
    <button ref={gear} data-settings-toggle type="button" aria-label={title} title={title}
      aria-description={log.unread || unread > 0 ? pending : undefined}
      aria-expanded={!!panel} aria-controls={panel ? id : undefined} onClick={() => setPanel(panel ? null : "settings")}>
      <Icon path="M22.55 10.19 22.55 13.81 19.99 14.04 19.10 16.21 20.74 18.18 18.18 20.74 16.21 19.10 14.04 19.99 13.81 22.55 10.19 22.55 9.96 19.99 7.79 19.10 5.82 20.74 3.26 18.18 4.90 16.21 4.01 14.04 1.45 13.81 1.45 10.19 4.01 9.96 4.90 7.79 3.26 5.82 5.82 3.26 7.79 4.90 9.96 4.01 10.19 1.45 13.81 1.45 14.04 4.01 16.21 4.90 18.18 3.26 20.74 5.82 19.10 7.79 19.99 9.96Z M15.7 12a3.7 3.7 0 1 1-7.4 0 3.7 3.7 0 1 1 7.4 0"/>
      {(log.unread || unread > 0) && <i className="hra-gear-dot" role="img" aria-label={pending}/>}
    </button>
    {!panel && events.alert}
    {panel && <section className="hra-quick-panel" id={id} aria-label={panel === "settings" ? title : inbox}>
      {panel === "notifications" ? <>
        <button className="hra-setting-row" ref={back} onClick={() => {
          setPanel("settings");
          requestAnimationFrame(() => notices.current?.focus());
        }}>← {title}</button>
        <Link className="hra-setting-row" to="/chat">
          <Icon path="M3 4h18v13H9l-6 4zM7 9h10M7 13h6"/>
          {t("Friends & chat", "好友与聊天", "เพื่อนและแชต")}{chat > 0 && <b>{chat}</b>}
        </Link>
        {events.inbox}
      </> : <>
        {session && rewardTrial && <Link to="/rewards" className="hra-setting-row">
          <Icon path="M9 4H5v17h14V4h-4 M9 2h6v5H9z M8 13l3 3 5-6"/>{t("Missions","任务","ภารกิจ")}
        </Link>}
        {session && <button ref={notices} className="hra-setting-row" data-notifications onClick={() => setPanel("notifications")}>
          <Icon path="M5 10a7 7 0 0 1 14 0v3l2 4H3l2-4zM10 20q2 3 4 0M12 2v1"/>
          {inbox}{unread > 0 && <b>{unread}</b>}
        </button>}
        <button type="button" aria-haspopup="dialog" className="hra-setting-row" onClick={log.open}>
          <Icon path="M5 3h15v16q0 2-2 2H5q-2 0-2-2V7h2m1-4v15M9 8h8M9 12h8M9 16h5"/>
          {log.title}{log.unread&&<i className="hra-log-dot"/>}
        </button>
        <div className="hra-setting-controls">
          <ThemeToggle menu/><MusicToggle menu/><LanguagePicker/>
        </div>
        <Link to="/settings" className="hra-setting-row">
          <Icon path="M3 7h5m4 0h9M3 17h9m4 0h5M8 4h4v6H8zM12 14h4v6h-4z"/>
          {t("All settings", "全部设置", "การตั้งค่าทั้งหมด")}<span aria-hidden="true">→</span>
        </Link>
      </>}
    </section>}
  </div>;
}
