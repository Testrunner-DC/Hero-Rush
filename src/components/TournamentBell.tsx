import {useCallback,useEffect,useRef,useState} from "react";
import {Link,useLocation} from "react-router-dom";
import type {TournamentNotice} from "@hero-rush/protocol";
import {useLocale,type Translate} from "../i18n/locale";
import {tournamentNotices} from "../transport/http/tournaments";
import {tournamentChanged} from "../hooks/useTournaments";
import "./tournamentBell.css";

function label(n:TournamentNotice,t:Translate){
  switch(n.kind){
    case "checkIn":return t("Registered · Check in","报名成功，请签到","ลงทะเบียนแล้ว โปรดเช็กอิน");
    case "ready":return t("Checked in","签到成功","เช็กอินแล้ว");
    case "withdrawn":return t("Withdrawn","已退赛","ถอนตัวแล้ว");
    case "missed":return t("Check-in closed","签到已截止，未能参赛","พลาดการเช็กอิน");
    case "pairing":return t("Pairing announced","本轮配对已公布","ประกาศคู่แข่งขันแล้ว");
    case "waiting":return t("Opponent ready · Enter match","对手已入场，请进入比赛","คู่แข่งพร้อมแล้ว เข้าร่วมการแข่งขัน");
    case "bye":return t("Bye this round","本轮轮空","ผ่านรอบนี้");
    case "opponentLeft":return t("Opponent withdrew","对手已退赛","คู่แข่งถอนตัว");
    case "started":return t("Match started","比赛已开始","เริ่มแข่งขันแล้ว");
    case "paused":return t("Table paused","裁判已暂停本桌","กรรมการหยุดเกมชั่วคราว");
    case "resumed":return t("Table resumed","裁判已恢复比赛","กลับมาแข่งขันต่อ");
    case "appeal":return t("Appeal pending","本桌有待处理的申诉","รอผลอุทธรณ์");
    case "ruling":return t("Ruling published","裁判已公布裁决","ประกาศคำตัดสิน");
    case "review":return t("Awaiting a ruling","本桌等待裁判判定","รอคำตัดสินจากกรรมการ");
    case "result":return t("Match result recorded","比赛成绩已自动记录","บันทึกผลการแข่งขันแล้ว");
    case "closed":return t("Final standings","赛事已结束，查看最终排名","ดูอันดับสุดท้าย")+(n.place?" · #"+n.place:"");
  }
}

function destination(n:TournamentNotice){
  const target=n.table?"table-"+n.table:n.kind==="closed"?"standings":"registration";
  return "/tournaments?"+new URLSearchParams({tab:"mine",event:n.eventId,target});
}

export function useTournamentInbox(token:string|undefined,open:boolean){
  const {t,locale}=useLocale();
  const {key}=useLocation();
  const [items,set]=useState<TournamentNotice[]>();
  const [failed,fail]=useState(false);
  const [alert,show]=useState<TournamentNotice>();
  const viewing=useRef(open);
  useEffect(()=>{viewing.current=open;},[open]);
  const previous=useRef<Set<string>|undefined>(undefined);
  const seq=useRef(0);
  const pending=useRef(new Set<string>());
  const refresh=useCallback(async(read:string[]=[])=>{
    if(!token)return;
    for(const id of read)pending.current.add(id);
    const ids=[...pending.current];
    const request=++seq.current;
    try{
      const {notices}=await tournamentNotices(token,ids);
      if(seq.current!==request)return;
      pending.current.clear();
      const newest=notices.find(n=>!n.read&&!previous.current?.has(n.id));
      if(previous.current&&newest&&!viewing.current)show(newest);
      else show(current=>current&&notices.some(n=>n.id===current.id&&!n.read)?current:undefined);
      previous.current=new Set(notices.map(n=>n.id));
      set(notices.sort((a,b)=>Number(a.read)-Number(b.read)));
      fail(false);
    }catch{
      if(request===seq.current){fail(true);pending.current.clear();}
    }
  },[token]);
  useEffect(()=>{
    if(!token)return;
    const check=()=>{if(!document.hidden)void refresh();};
    check();
    const timer=setInterval(check,12000);
    document.addEventListener("visibilitychange",check);
    window.addEventListener(tournamentChanged,check);
    return ()=>{
      seq.current++;
      clearInterval(timer);
      document.removeEventListener("visibilitychange",check);
      window.removeEventListener(tournamentChanged,check);
    };
  },[refresh,token]);
  useEffect(()=>{if(open){show(undefined);void refresh();}},[open,refresh]);
  useEffect(()=>show(undefined),[key]);
  useEffect(()=>{
    if(!alert)return;
    const timer=setTimeout(()=>show(undefined),7000);
    return ()=>clearTimeout(timer);
  },[alert]);
  const unread=items?.filter(n=>!n.read).map(n=>n.id)??[];
  const title=t("Event notifications","赛事通知","การแจ้งเตือนการแข่งขัน");
  function row(n:TournamentNotice){
    return <Link key={n.id} className="ev-notice" data-unread={!n.read} to={destination(n)}
      onClick={()=>{if(!n.read)void refresh([n.id]);show(undefined);}}>
      <strong>{label(n,t)}</strong>
      <time dateTime={new Date(n.at).toISOString()}>{new Date(n.at).toLocaleString(locale,{month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit",hour12:false})}</time>
      <span>{n.title}{n.table&&" · "+t("R"+n.round+" · Table "+n.table,"第 "+n.round+" 轮 · "+n.table+" 桌","รอบ "+n.round+" โต๊ะ "+n.table)}{n.opponent&&" · VS "+n.opponent}</span>
    </Link>;
  }
  const inbox=<section className="ev-inbox" aria-label={title}>
      <div><strong>{title}</strong><button disabled={!unread.length} onClick={()=>void refresh(unread)}>{t("Read all","全部已读","อ่านทั้งหมด")}</button></div>
      {failed&&<button onClick={()=>void refresh()}>{t("Refresh failed · Retry","更新失败，点击重试","ลองใหม่")}</button>}
      {!failed&&!items?.length&&<p>{items?t("No notifications","暂无赛事通知","ไม่มีการแจ้งเตือน"):t("Loading…","加载中…","กำลังโหลด…")}</p>}
      {items?.map(row)}
    </section>;
  return {count:unread.length,inbox,alert:alert&&<div className="ev-inbox ev-alert" role="status">{row(alert)}</div>};
}
