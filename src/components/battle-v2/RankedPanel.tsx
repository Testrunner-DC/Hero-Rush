import {useCardText} from "../../i18n/cardText";
import type {Card,CardDatabase} from "@hero-rush/game-core/card";
import {rankedRestrictionViolations} from "@hero-rush/game-core/client";
import { useEffect, useMemo, useState } from "react";
import { useSignInDialog } from "../../hooks/useSignInDialog";
import { useLocale } from "../../i18n/locale";
import { loadRankings, type RankedTable } from "../../transport/http/rankedApi";

export function useRankedSeason(db:CardDatabase,token:string|undefined,deck:{mainDeck:string[];rushDeck:string[]}|null,issue?:object|null) {
  const [result, setResult] = useState<{table:RankedTable;received:number;token:string}|null>();
  const table=result && result.token===token?result.table:result===null?null:undefined;
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!token) { setResult(undefined); return; }
    const controller = new AbortController();
    loadRankings(token, controller.signal).then(result => {
      if (!controller.signal.aborted) setResult({table:result,received:performance.now(),token});
    }, () => { if (!controller.signal.aborted) setResult(null); });
    return () => controller.abort();
  }, [token, retry, issue]);
  const refresh=()=>setRetry(n=>n+1);
  useEffect(()=>{
    if(!token||!table)return;
    const now=table.serverTime+performance.now()-result!.received;
    const edges=[table.window.startsAt,table.window.endsAt,table.nextStart].filter(Boolean).map(value=>Date.parse(value!)).filter(at=>at>now);
    const timer=window.setTimeout(refresh,Math.min(60000,...edges.map(at=>at-now+100)));
    return ()=>window.clearTimeout(timer);
  },[token,table,result]);
  const now=table?table.serverTime+performance.now()-result!.received:0;
  const closed=!!table&&(Date.parse(table.window.startsAt)>now||!!table.window.endsAt&&Date.parse(table.window.endsAt)<=now);
  const violations=useMemo(()=>table&&deck?
    rankedRestrictionViolations(table.settings.restrictions,db.cards,[...deck.mainDeck,...deck.rushDeck]):[],[table,db,deck]);
  return {table,closed,violations,refresh,token};
}

export default function RankedPanel({table,closed,violations,refresh,token,cardMap}:ReturnType<typeof useRankedSeason>&{cardMap:Map<string,Card>}) {
  const {t,locale}=useLocale();
  const text=useCardText();
  const openSignIn = useSignInDialog();
  if (!token) return <p className="mt-4 text-sm">
    <button type="button" aria-haspopup="dialog" className="font-bold underline underline-offset-4" onClick={openSignIn}>{t("Sign in", "登录", "ลงชื่อเข้าใช้")}</button>
    {t(" to play ranked matches and view the leaderboard.", "后可参加排位并查看排行榜。", "เพื่อเล่นและดูอันดับ")}
  </p>;
  if (table === undefined) return <p role="status" className="mt-5 text-sm">{t("Loading standings…", "正在读取排名…", "กำลังโหลดอันดับ…")}</p>;
  if (!table) return <button className="mt-4 min-h-11 text-sm text-red-700 underline" onClick={refresh}>
    {t("Standings unavailable. Retry", "排名加载失败，重新加载", "โหลดอันดับไม่สำเร็จ ลองอีกครั้ง")}</button>;
  const { me, season, leaders } = table;
  return <div className="mt-5 border-y border-slate-200 py-4 text-sm tabular-nums">
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <h2 className="font-bold">{t("Season", "赛季", "ฤดูกาล")} {season} {table.settings.name}</h2>
      <span>{me.rank ? "#" + me.rank : t("Unranked", "未上榜", "ยังไม่จัดอันดับ")}</span>
      <span className="text-slate-600">{me.wins} {t("W", "胜", "ชนะ")} · {me.losses} {t("L", "负", "แพ้")} · {me.draws} {t("D", "平", "เสมอ")}</span>
      <strong className="text-xl">{me.points} <small className="text-xs font-normal">{t("pts", "分", "คะแนน")}</small>
        {me.delta !== 0 && <small className={me.delta > 0 ? "ml-2 text-sm text-emerald-700" : "ml-2 text-sm text-red-700"}>{me.delta > 0 ? "+" : ""}{me.delta}</small>}
      </strong>
    </div>
    <p>{new Date(table.window.startsAt).toLocaleString(locale)} – {table.window.endsAt?new Date(table.window.endsAt).toLocaleString(locale):t("Open-ended","不设截止","ไม่มีกำหนดสิ้นสุด")}</p>
    {closed&&<p role="alert">{t("Ranked play is closed","当前不在排位开放时间","ยังไม่เปิดจัดอันดับ")} {table.nextStart&&new Date(table.nextStart).toLocaleString(locale)}</p>}
    {!!violations.length&&<p role="alert" className="text-red-700">{violations.map(r=>r.cardNo+" ×"+r.count+" / "+r.maxCopies).join(" · ")} · {t("Change deck","请调整卡组","โปรดเปลี่ยนเด็ค")}</p>}
    {!!table.settings.restrictions.length&&<details open={!!violations.length}>
      <summary className="cursor-pointer py-2 font-bold">{t("Season restrictions","赛季禁限","ข้อจำกัดประจำฤดูกาล")} · {table.settings.restrictions.length}</summary>
      <ul className="max-h-48 overflow-auto break-words">{table.settings.restrictions.map(r=>{
        const card=cardMap.get(r.cardNo);
        return <li key={r.cardNo} className="py-1"><b>{r.cardNo} {card&&text(card).name}</b> · {r.maxCopies?t("Max ","限 ","สูงสุด ")+r.maxCopies:t("Banned","禁止投入","ห้ามใช้")} {r.reason}</li>;
      })}</ul>
    </details>}
    <details className="mt-2">
      <summary className="cursor-pointer py-2 font-semibold text-red-700">{t("Leaderboard", "赛季排行榜", "ตารางอันดับ")} · {table.players}</summary>
      {leaders.length ? <ol className="max-h-60 overflow-y-auto">
        {leaders.map(row => <li key={row.rank} className={"flex gap-3 py-2 " + (row.rank === me.rank ? "bg-red-50 font-semibold" : "")}>
          <span className="w-7 text-center">{row.rank}</span><bdi className="min-w-0 flex-1 truncate">{row.name}</bdi>
          <span>{row.wins} {t("W", "胜", "ชนะ")}</span><b className="w-14 text-right">{row.points}</b>
        </li>)}
      </ol> : <p>{t("No results yet.", "本赛季暂无成绩。", "ยังไม่มีผลการแข่งขัน")}</p>}
      <p className="mt-2 text-xs text-slate-500">{t(`Top 50 · Elo starts at ${table.settings.initial}`, `展示前 50 名，初始 Elo ${table.settings.initial} 分。`, `50 อันดับแรก · Elo เริ่มที่ ${table.settings.initial}`)}</p>
    </details>
  </div>;
}
