import ReviewTicket from "./ReviewTicket";
import { useEffect, useState } from "react";
import type { ArchiveFilter, MatchIssue } from "@hero-rush/protocol";
import { useLocale } from "../../i18n/locale";
import { reviewMatch, searchArchive } from "../../transport/http/adminApi";
import type { ReplayDocumentV2, ReplayListPageV2 } from "../../transport/http/replayApi";
import ReplayTimeline from "../battle-v2/ReplayTimeline";
import IssueDesk from "./IssueDesk";

const input = "block mt-1 w-full min-w-0 rounded border bg-white p-2 text-slate-900";
const button = "min-h-10 rounded bg-slate-800 px-3 text-white disabled:opacity-50";
type Review = { doc: ReplayDocumentV2; issue?: MatchIssue };

export default function MatchArchive({matchId="",issues=false,owner=false}:{owner?:boolean;matchId?:string;issues?:boolean}) {
  useEffect(()=>{ if(matchId)void search({matchId}); },[matchId]);
  const { t } = useLocale();
  const [expanded, setExpanded] = useState(true);
  const [page, setPage] = useState<ReplayListPageV2>();
  const [filter, setFilter] = useState<ArchiveFilter>({});
  const [scope, setScope] = useState({ matchId, generation: 0 });
  const [review, setReview] = useState<Review>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const modes: Record<string, string> = {
    casual: t("Casual","休闲","ทั่วไป"), ranked: t("Ranked","排位","จัดอันดับ"), private: t("Private","好友房","ห้องส่วนตัว"),
  };

  async function search(query: ArchiveFilter, before?: string) {
    setBusy(true);
    setError("");
    setReview(undefined);
    setPage(undefined);

    try {
      const results = await searchArchive(query, before);
      setFilter(query);
      setPage(results);
      setScope(s => ({ matchId: query.matchId ?? "", generation: s.generation + 1 }));
    } catch { setError(t("Check your filters and admin session.","请检查查询条件、管理会话及工单服务。","ตรวจสอบตัวกรองและสิทธิ์ผู้ดูแล")); }
    finally { setBusy(false); }
  }
  async function open(matchId: string, issue?: MatchIssue) {
    setBusy(true);
    setError("");
    setReview(undefined);
    try {
      const doc = await reviewMatch(matchId);
      setReview({ doc, issue });
      if (!issue) setScope(s => ({ matchId, generation: s.generation + 1 }));
    } catch (e) {
      setError(e instanceof Error ? e.message : t("Replay unavailable","回放不可用","ไม่มีรีเพลย์"));
    } finally { setBusy(false); }
  }
  const selected = review?.issue;
  return <details open={expanded} onToggle={e => setExpanded(e.currentTarget.open)} className="rounded-xl border border-[var(--msa-border)] bg-[var(--msa-surface)] p-4 text-sm">
    <summary className="cursor-pointer font-bold">{issues?t("Tickets","工单队列","รายการรายงาน"):t("Match archive","对局档案","คลังการแข่งขัน")}</summary>
    {!issues && <form className="my-3 grid grid-cols-2 items-end gap-2 md:grid-cols-3" onSubmit={e => {
      e.preventDefault();
      const fields = new FormData(e.currentTarget);
      const get = (key: string) => String(fields.get(key) ?? "").trim();
      const date = (key: string) => get(key) ? new Date(get(key)).toISOString() : undefined;
      void search({ player: get("player"), matchId: get("matchId"), mode: get("mode"),
        engineVersion: get("engineVersion"), from: date("from"), to: date("to") });
    }}>
      <label>{t("Exact player name","玩家全名","ชื่อผู้เล่นตรงกัน")}<input className={input} name="player" /></label>
      <label>{t("Match ID","对局号","รหัสการแข่ง")}<input className={input} name="matchId" defaultValue={matchId} /></label>
      <label>{t("Mode","模式","โหมด")}<select className={input} name="mode"><option value="">{t("All","全部","ทั้งหมด")}</option>
        {Object.entries(modes).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
      <label>{t("Engine version","引擎版本","เวอร์ชันเอนจิน")}<input className={input} name="engineVersion" /></label>
      <label>{t("Finished from","结束时间起","จบตั้งแต่")}<input type="datetime-local" className={input} name="from" /></label>
      <label>{t("Before","结束时间止（不含）","ก่อน")}<input type="datetime-local" className={input} name="to" /></label>
      <button className={button} disabled={busy}>{t("Search","查询","ค้นหา")}</button>
    </form>}
    {busy && <p role="status">…</p>}
    {error && <p role="alert" className="text-red-600">{error}</p>}
    {page && !page.items.length && <p>{t("No finished matches.","无匹配的已结束对局。","ไม่พบการแข่งขันที่จบแล้ว")}</p>}
    {page?.items.map(item => <div key={item.matchId} className="flex flex-wrap items-center justify-between gap-2 border-t py-2">
      <div className="min-w-0 break-all">
        <b>{item.players.map(p => p.displayName + (item.winnerSeat === p.seat ? " ✓" : "")).join(" vs ")}</b>
        {" · "}{modes[item.mode]} · {new Date(item.finishedAt).toLocaleString()} · {item.engineVersion}
        <p className="text-xs">{item.matchId}</p>
      </div>
      <button className={button} disabled={busy || item.replayStatus !== "available"} onClick={() => open(item.matchId)}>
        {item.replayStatus === "available" ? t("Review","查看回放","ดูรีเพลย์") : item.replayStatus === "unsupported"
          ? t("Version mismatch","版本不符","เวอร์ชันไม่ตรง") : t("Missing replay","无录像","ไม่มีรีเพลย์")}
      </button>
    </div>)}
    {page?.nextBefore && <button className={button} disabled={busy} onClick={() => search(filter, page.nextBefore!)}>{t("Older","下一页","ถัดไป")}</button>}
    {expanded && <IssueDesk key={scope.generation} initialMatch={scope.matchId} busy={busy} review={issue => open(issue.matchId, issue)} />}
    {review && <section className="mt-3 rounded bg-white p-3 text-slate-900">
      <b className="break-all">{review.doc.fact.matchId} · {selected?.id}</b>
      {owner&&<ReviewTicket key={review.doc.fact.matchId} doc={review.doc} saved={()=>setScope(s=>({...s,generation:s.generation+1}))}/>}
      <ReplayTimeline key={selected?.id ?? review.doc.fact.matchId} replay={review.doc}
        target={selected && { match: selected.matchId, step: selected.step, event: selected.event }} />
    </section>}
  </details>;
}
