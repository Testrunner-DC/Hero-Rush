import { useEffect, useSyncExternalStore, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { closeOnline, onlineEntry, subscribe } from "../hooks/onlinePresence";
import { useLocale } from "../i18n/locale";
import { useAuth } from "../hooks/useAuth";

export default function QueueNotice() {
  const status=useSyncExternalStore(subscribe, ()=>onlineEntry()?.state.status, ()=>undefined);
  const account=useSyncExternalStore(subscribe, ()=>onlineEntry()?.account, ()=>undefined);
  const event=useSyncExternalStore(subscribe, ()=>onlineEntry()?.state.eventId, ()=>undefined);
  const inRoom=useSyncExternalStore(subscribe, ()=>!!onlineEntry()?.state.room, ()=>false);
  const {pathname}=useLocation();
  const {session,isLoading}=useAuth();
  const {t}=useLocale();
  const navigate=useNavigate();
  const [found,notice]=useState(false);
  const changed=status && !isLoading && account!==session?.user.id;
  const away=pathname!=="/battle";
  useEffect(()=>{ if (changed) closeOnline(); },[changed]);
  useEffect(()=>{
    if (changed || !away || status!=="inGame") return;
    notice(true);
    navigate("/battle");
  },[status,away,changed,navigate]);
  useEffect(()=>{
    if (!found) return;
    const timeout=setTimeout(()=>notice(false),2400);
    return ()=>clearTimeout(timeout);
  },[found]);
  if (!status || changed) return null;
  if (found && status==="inGame") return <div role="status" className="pointer-events-none fixed left-1/2 top-3 z-[180] -translate-x-1/2 bg-yellow-300 px-4 py-2 font-bold text-slate-950">{event?t("Tournament match","赛事开局","เริ่มการแข่งขัน"):t("Match found","匹配成功","พบคู่แข่งแล้ว")}</div>;
  if (event || !away || (status!=="queuing" && status!=="reconnecting")) return null;
  return <Link to="/battle" className="fixed bottom-4 right-4 z-[95] rounded bg-yellow-300 px-4 py-3 text-sm font-black text-slate-950 shadow-lg">
    {status==="reconnecting"?t("Reconnecting","正在重连","กำลังเชื่อมต่อ"):inRoom?t("Return to room","返回好友房","กลับห้องเพื่อน"):t("Matching · Return","匹配中 · 返回大厅","กำลังจับคู่ · กลับ")} →
  </Link>;
}
