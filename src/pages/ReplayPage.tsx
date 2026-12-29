import "../design/workspace.css";
import "./replays.css";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { replayLocation, replayPath } from "../features/battle/presentation/replayLink";
import { useMusicScene } from "../features/music/Music";
import { useLocale } from "../i18n/locale";
import MatchHistoryFilters from "../components/battle-v2/MatchHistoryFilters";
import SeasonStats from "../components/battle-v2/SeasonStats";
import { allHistory, matchHistory } from "../features/battle/presentation/matchHistory";
import ReplayTimeline from "../components/battle-v2/ReplayTimeline";
import { ReplayStats } from "../components/battle-v2/ReplayTools";
import RankReview from "../components/battle-v2/RankReview";
import { maxReplayBytes, readReplay } from "../features/battle/presentation/replayFile";
import { battleError } from "../i18n/battle";
import { useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "../hooks/useAuth";
import {
  loadMyReplays,
  loadReplay,
  type ReplayDocumentV2,
  type ReplayHistoryItemV2,
  type ReplaySummaryV2,
} from "../transport/http/replayApi";

export default function ReplayPage() {
  const { user, session } = useAuth();
  const { t } = useLocale();
  const { search, hash } = useLocation();
  const section = new URLSearchParams(search).get("view");
  const view = hash || (section !== "rankings" && section !== "environment") ? "matches" : section;
  useMusicScene(view !== "matches" ? "atelier" : undefined);
  if (!user || !session) return <div className="grid h-full place-items-center text-stone-500">{t("Sign in to see your matches.", "请先登录后查看对局记录", "ลงชื่อเข้าใช้เพื่อดูประวัติการแข่งขัน")}</div>;
  const views = [
    { view: "matches", to: "/replays", label: t("My matches", "我的对局", "เกมของฉัน") },
    { view: "rankings", to: "/replays?view=rankings", label: t("Season rankings", "赛季排行", "อันดับฤดูกาล") },
    { view: "environment", to: "/replays?view=environment", label: t("Ranked meta", "排位环境", "เมตาจัดอันดับ") },
  ];
  return <div className="hra-history h-full overflow-y-auto bg-[#fcfaf7] p-3 sm:p-5">
    <div className="mx-auto max-w-6xl">
      <header className="hra-history-head">
        <h1>{t("Match stats", "对战战绩", "สถิติการแข่งขัน")}</h1>
        <nav aria-label={t("Match stats views", "战绩视图", "มุมมองสถิติ")}>
          {views.map(item => <Link key={item.view} to={item.to} aria-current={view === item.view ? "page" : undefined}>
            {item.label}
          </Link>)}
        </nav>
      </header>
      {view === "matches"
        ? <AccountHistory key={user.id} token={session.access_token} />
        : <SeasonStats key={user.id} token={session.access_token} view={view} />}
    </div>
  </div>;
}

function AccountHistory({ token }: { token: string }) {
  const [file,open]=useState<ReturnType<typeof readReplay>>();
  const [fileError,showError]=useState("");
  const [appeal,chooseAppeal]=useState("");
  const sequence=useRef(0);
  const { locale, t } = useLocale();
  const REASON_LABELS: Record<ReplaySummaryV2["finishReason"], string> = {
    game_rule: t("Game complete", "规则终局", "จบตามกฎ"),
    surrender: t("Concession", "投降", "ยอมแพ้"),
    disconnect_timeout: t("Connection timed out", "断线超时", "หมดเวลาเชื่อมต่อ"),
    action_timeout: t("Action timed out", "操作超时", "หมดเวลาดำเนินการ"),
    recovery_timeout: t("Resume timed out", "恢复超时", "หมดเวลากลับเข้าเกม"),
  };
  const [filter, setFilter] = useState(allHistory);
  const [items, setItems] = useState<ReplayHistoryItemV2[]>([]);
  const history = useMemo(() => matchHistory(items, filter), [items, filter]);
  const [nextBefore, setNextBefore] = useState<string | null>(null);
  const [selected, setSelected] = useState<ReplayDocumentV2 | null>(null);
  const request = useRef(0);
  const navigate = useNavigate();
  const { hash } = useLocation();
  const target = useMemo(() => replayLocation(hash), [hash]);
  useEffect(()=>{sequence.current++;open(undefined);showError("");},[hash]);
  const matchId = target?.match;
  useMusicScene(selected && selected.fact.matchId === matchId ? "duel" : "atelier");
  const [listRetry, setListRetry] = useState(0);
  const [retry, setRetry] = useState(0);
  const detail = useRef<HTMLElement>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [paging, setPaging] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const generation = ++request.current;
    setItems([]);
    setError(null);
    setNextBefore(null);
    setPaging(false);
    setFilter(allHistory);
    setLoading(true);
    loadMyReplays(token)
      .then(page => {
        if (generation !== request.current) return;
        setItems(page.items);
        setNextBefore(page.nextBefore);
      })
      .catch(() => { if (generation === request.current) setError("REPLAY_UNAVAILABLE"); })
      .finally(() => { if (generation === request.current) setLoading(false); });
    return () => { request.current++; };
  }, [token, listRetry]);

  useEffect(() => {
    let active = true;
    setSelected(null);
    setDetailError(null);
    setPendingId(null);
    if (!matchId) return;
    setPendingId(matchId);
    loadReplay(matchId, token)
      .then(document => {
        if (!active) return;
        if (document.fact.matchId !== matchId) throw new Error("REPLAY_INTEGRITY_FAILED");
        setSelected(document);
      })
      .catch(error => {
        if (!active) return;
        setDetailError(error instanceof Error && ["REPLAY_FORBIDDEN", "REPLAY_NOT_FOUND", "REPLAY_INTEGRITY_FAILED"].includes(error.message)
          ? error.message : "REPLAY_UNAVAILABLE");
      })
      .finally(() => { if (active) setPendingId(null); });
    return () => { active = false; };
  }, [matchId, token, retry]);

  useEffect(() => {
    if ((selected || detailError) && window.innerWidth < 768) detail.current?.scrollIntoView({ block: "start" });
  }, [selected, detailError, hash]);

  function selectReplay(id: string) {
    const path = replayPath({ match: id, step: 0, event: 0 });
    if (matchId === id && detailError) setRetry(n => n + 1);
    navigate(path);
  }

  async function loadMore() {
    if (!nextBefore || paging) return;
    const generation = request.current;
    setPaging(true);
    setError(null);
    try {
      const page = await loadMyReplays(token, nextBefore);
      if (generation !== request.current) return;
      setItems(current => [...current, ...page.items]);
      setNextBefore(page.nextBefore);
    } catch {
      if (generation === request.current) setError("REPLAY_UNAVAILABLE");
    } finally {
      if (generation === request.current) setPaging(false);
    }
  }

  return <div className="grid grid-cols-1 gap-4 md:grid-cols-[22rem_minmax(0,1fr)]">
      <section className="min-w-0 rounded-xl border border-stone-200 bg-white p-4 shadow-sm">
        <h2 className="text-lg font-bold text-stone-800">{t("Match history", "我的对局", "ประวัติการแข่งขัน")}</h2>
        <p className="mt-1 text-xs text-stone-500">{t("Review public actions one turn at a time.", "按回合回顾双方的公开操作。", "ดูการเล่นที่เปิดเผยของทั้งสองฝ่ายทีละเทิร์น")}</p>
        <label className="my-3 block text-xs">读取本地公开录像
          <input className="block max-w-full" type="file" accept=".json,application/json" onChange={async e=>{
            const selectedFile=e.target.files?.[0];
            if(!selectedFile)return;
            e.target.value="";
            const id=++sequence.current;
            showError("");
            try{
              if(selectedFile.size>maxReplayBytes)throw Error("录像超过 4 MiB");
              const result=readReplay(await selectedFile.text());
              if(id===sequence.current)open(result);
            }catch(err){if(id===sequence.current)showError(err instanceof SyntaxError?"录像格式无效":(err as Error).message);}
          }}/>
        </label>
        {fileError && <p role="alert" className="text-xs text-red-700">{fileError}</p>}
        <select className="my-2 w-full rounded border p-2 text-xs" aria-label="选择申诉对局" value={appeal} onChange={e=>chooseAppeal(e.target.value)}>
          <option value="">申诉与处理记录 · 选择排位对局</option>
          {items.filter(item=>item.mode==="ranked").map(item=><option key={item.matchId} value={item.matchId}>{new Date(item.finishedAt).toLocaleString()} · {item.matchId}</option>)}
        </select>
        {appeal && <RankReview key={appeal} match={appeal} token={token}/>}
        {file && <button onClick={()=>open(undefined)} className="text-xs text-red-700">关闭本地录像</button>}
        {items.length > 0 && <MatchHistoryFilters history={history} filter={filter} change={setFilter} more={!!nextBefore} />}
        {loading && <p className="py-8 text-center text-sm text-stone-400">{t("Loading…", "加载中…", "กำลังโหลด…")}</p>}
        {!loading && !error && items.length === 0 && <p className="py-8 text-center text-sm text-stone-400">{t("No completed matches yet", "还没有已完成的对局", "ยังไม่มีการแข่งขันที่จบแล้ว")}</p>}
        {error && <p role="alert" className="py-2 text-sm text-red-700">{battleError(error, t, error)}
          {!nextBefore && <button className="ml-2 underline" onClick={() => setListRetry(value => value + 1)}>{t("Retry", "重试", "ลองอีกครั้ง")}</button>}
        </p>}
        <div className="mt-3 space-y-2">
          {history.rows.map((item) => {
            const ownSeat = item.viewerSeat;
            const self = item.players.find(player => player.seat === ownSeat);
            const deck = item.viewerDeckKey && history.decks.get(item.viewerDeckKey);
            const result = ownSeat == null || item.winnerSeat === null ? t("Finished", "已结束", "จบเกม") : item.winnerSeat === ownSeat ? t("Victory", "胜利", "ชนะ") : t("Defeat", "失败", "แพ้");
            const className = "w-full rounded-lg border border-stone-200 p-3 text-left";
            const available = item.replayStatus === "available";
            const content = <>
              <div className="flex items-center justify-between gap-2"><span className="min-w-0 break-all text-sm font-semibold text-stone-800">{item.players.map((player) => player.displayName).join(" vs ")}</span><span className="text-xs font-medium text-msa-700">{result}</span></div>
              <div className="mt-1 flex flex-wrap gap-x-3 text-[11px] text-stone-400"><span>{new Date(item.finishedAt).toLocaleString(locale)}</span><span>{item.turnCount} {t("turns", "回合", "เทิร์น")}</span><span>{REASON_LABELS[item.finishReason]}</span>
                {self && <span>{self.firstPlayer ? t("First", "先手", "เล่นก่อน") : t("Second", "后手", "เล่นทีหลัง")}</span>}
                {deck && <span>{t("Deck", "卡组", "เด็ค")} {deck}</span>}
                {!available && <span>{item.replayStatus === "unsupported"
                  ? t("Older replay version", "旧版录像不可播放", "เล่นรีเพลย์เวอร์ชันเก่าไม่ได้")
                  : t("Replay unavailable", "录像已不可用", "รีเพลย์ไม่พร้อมใช้งาน")}</span>}
              </div>
            </>;
            return available
              ? <button key={item.matchId} disabled={paging} aria-pressed={selected?.fact.matchId === item.matchId}
                  onClick={() => selectReplay(item.matchId)} className={className + " transition aria-pressed:border-red-600 hover:border-msa-500 hover:bg-stone-50"}>{content}</button>
              : <article key={item.matchId} className={className}>{content}</article>;
          })}
        </div>
        {nextBefore && <button disabled={paging || !!pendingId} onClick={() => void loadMore()} className="mt-3 w-full rounded-lg border border-stone-200 py-2 text-xs text-stone-500 hover:bg-stone-50">{t("Load more", "加载更多", "โหลดเพิ่ม")}</button>}
      </section>

      <section ref={detail} className="min-w-0 min-h-[28rem] rounded-xl border border-stone-200 bg-white p-4 shadow-sm">
        {pendingId && <p role="status">{t("Loading…", "加载中…", "กำลังโหลด…")}</p>}
        {file && <><p>本地公开录像 · 非官方战绩</p><ReplayStats doc={file.replay}/>
          <ReplayTimeline key={sequence.current} file={file} replay={file.replay}/></>}
        {!file && !selected && !pendingId && !detailError && <div className="grid min-h-[24rem] place-items-center text-sm text-stone-400">
          {t("Select a match to review.", "选择一场对局开始回放。", "เลือกเกมเพื่อดูย้อนหลัง")}
        </div>}
        {!file && selected && selected.fact.matchId === matchId && <>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 pb-3">
            <h2 className="min-w-0 break-all font-bold text-stone-800">{selected.fact.players.map(player => player.displayName).join(" vs ")}</h2>
            <span className="text-xs text-stone-500">{REASON_LABELS[selected.fact.finishReason]}</span>
          </div>
          <ReplayStats doc={selected}/>
          <ReplayTimeline token={token} key={hash} target={target} replay={selected} />
        </>}
        {detailError && <p role="alert" className="mt-3 rounded bg-red-50 px-3 py-2 text-sm text-red-700">
          {battleError(detailError, t, detailError)}
          <button type="button" className="ml-3 underline" onClick={() => setRetry(n => n + 1)}>{t("Retry", "重试", "ลองอีกครั้ง")}</button>
        </p>}
      </section>
  </div>;
}
