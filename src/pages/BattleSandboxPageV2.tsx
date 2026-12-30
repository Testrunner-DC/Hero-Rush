import "../design/workspace.css";
import { useLocale } from "../i18n/locale";
import { GmLanding } from "../components/battle-v2/GmLanding";
import { SandboxEditor, type Placement } from "../components/battle-v2/SandboxEditor";
import { battleError, battleLabel, sandboxLogLabel, operationLabel } from "../i18n/battle";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, Navigate, useLocation } from "react-router-dom";
import { ATOMIC_OPERATION_CATALOG_V2 } from "@hero-rush/game-core/client";
import type { CardDatabase, FieldZoneV2, PlayerIndex } from "@hero-rush/game-core";
import type { GameCommandV2Message } from "@hero-rush/protocol";
import BattleScreenV2 from "../components/battle-v2/BattleScreenV2";
import { practiceGuide, practiceText } from "../features/battle/presentation/practiceGuide";
import { practiceStepDelay } from "../features/battle/presentation/practicePacing";
import { tutorialFromSearch, tutorialLaunch, type Tutorial } from "../battle-v2/tutorialLaunch";
import { usePaused } from "../components/MaintenanceNotice";
import { isSandboxLaunchStateV2, type SandboxLaunchStateV2 } from "../battle-v2/sandboxLaunchV2";
import { useSandboxBattleV2 } from "../hooks/useSandboxBattleV2";
import { exerciseGuide, ExercisePicker } from "../components/battle-v2/ExerciseGuide";
import { usePuzzle } from "../battle-v2/usePuzzle";
import { useAuth } from "../hooks/useAuth";
import { matchMusic } from "../features/music/score";
import { useMusicScene } from "../features/music/Music";

export default function BattleSandboxPageV2({ db }: { db: CardDatabase }) {
  const { t } = useLocale();
  const location = useLocation();
  const { user } = useAuth();
  const paused = usePaused();
  const lesson = tutorialFromSearch(location.search);
  const name = user?.nickname || user?.username || "Player";
  const partner = lesson === "guided" ? t("Practice bot","陪练","บอตฝึกซ้อม") : t("Player 2","玩家 2","ผู้เล่น 2");
  const training = useMemo(() => lesson ? tutorialLaunch(db, lesson, name, partner) : null, [db, lesson, name, partner]);
  if (lesson === null) return <Navigate to="/help" replace/>;
  if (lesson && (!training || paused)) return <main className="grid h-full place-content-center gap-4 text-center">
    <p role="alert">{paused ? t("New matches paused","暂停新对局","ระงับเกมใหม่") : t("Training deck unavailable","练习卡组暂不可用","ไม่พบเด็คฝึกเล่น")}</p>
    <Link to="/help">{t("Lessons","返回教学","บทเรียน")}</Link>
  </main>;
  const launch = training ?? (isSandboxLaunchStateV2(location.state) ? location.state : null);
  return <SandboxSession key={lesson ?? "practice"} db={db} launch={launch} tutorial={lesson}/>;
}

function SandboxSession({db, launch, tutorial}: {
  db: CardDatabase;
  launch: Omit<SandboxLaunchStateV2, "source"> | null;
  tutorial?: Tutorial;
}) {
  const { t } = useLocale();
  const location = useLocation();
  const exit = tutorial && tutorial!=="guided" ? "/help#"+tutorial : tutorial ? "/help" : "/battle";
  const exitLabel = tutorial ? t("Lessons","返回教学","บทเรียน") : t("Lobby", "返回大厅", "กลับห้องต่อสู้");
  const reviewId = !tutorial && location.state?.source === "issue-review" && typeof location.state.issueId === "string"
    ? location.state.issueId as string : undefined;
  const archive="/admin/matches/archive"+(reviewId&&typeof location.state?.returnMatch==="string"?"?matchId="+encodeURIComponent(location.state.returnMatch):"");
  const [seedDraft, setSeedDraft] = useState<string | null>(null);
  const [guided, setGuided] = useState(launch?.guided ?? false);
  const [paused, setPaused] = useState(false);
  const [gmOpen, setGmOpen] = useState(false);
  const [gmTarget, setGmTarget] = useState<PlayerIndex>(0);
  const [pick, setPick] = useState<Placement | null>(null);
  const autoCreateRef = useRef(false);
  const sandbox = useSandboxBattleV2(reviewId);
  const events = useMemo(() => sandbox.logs.flatMap(log => log.events), [sandbox.logs]);
  const {user}=useAuth();
  const {puzzle,loading,done,saved}=usePuzzle(tutorial,sandbox,user?.id??"local");
  useMusicScene(matchMusic("inGame", sandbox.view?.status === "finished", sandbox.view, sandbox.view?.winner, "practice"));

  useEffect(() => {
    if (!launch || sandbox.view || sandbox.status !== "connected" || autoCreateRef.current) return;
    autoCreateRef.current = true;
    sandbox.createSandbox(
      launch.seed,
      [
        { wardrobeKey:launch.players[0].deckName,deckArt:launch.players[0].deckArt, name: launch.players[0].name, deck: launch.players[0].deck, rushDeck: launch.players[0].rushDeck },
        { deckArt:launch.players[1].deckArt,name: launch.players[1].name, deck: launch.players[1].deck, rushDeck: launch.players[1].rushDeck },
      ],
      launch.opponent,
      launch.openingOrder,
    );
  }, [launch, sandbox.status, sandbox.view]);

  const submit = (actor: PlayerIndex, command: GameCommandV2Message, label: string = command.type) => {
    if (sandbox.submitGameCommand(actor, command, label)) setPaused(false);
  };

  const finishMulligan = () => sandbox.finishMulligan();

  const runDrawAtom = () => {
    sandbox.applyAtomicOperations([{ kind: "DRAW", actor: gmTarget, count: 1 }], t("GM · Draw one", "GM · 抽 1 张", "GM · จั่ว 1 ใบ"));
  };

  const view = sandbox.view;
  const opponent = sandbox.history?.opponent;
  const acting = Boolean(opponent?.acting);
  const blocked = acting && Boolean(sandbox.lastError);
  const busy = sandbox.status !== "ready" || sandbox.submitting;
  const { stepOpponent } = sandbox;
  const lastLog = sandbox.logs[sandbox.logs.length - 1];
  const lastEvents = lastLog?.revision === view?.revision ? lastLog?.events : undefined;
  // A single cancellable request per revision. Never run turns in the background
  // or immediately replay the move the owner just undid.
  useEffect(() => {
    if (!acting || !view || busy || paused || blocked || gmOpen) return;
    const schedule = () => {
      window.clearTimeout(timer);
      if (!document.hidden) timer = window.setTimeout(() => stepOpponent(view.matchId, view.revision), practiceStepDelay(view, lastEvents ?? []));
    };
    let timer: number | undefined;
    schedule();
    document.addEventListener("visibilitychange", schedule);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", schedule);
    };
  }, [view, acting, paused, blocked, busy, gmOpen, stepOpponent, lastEvents]);
  const takeOver = () => {
    if (!window.confirm(t("Reveal both hands and play both sides for the rest of this game?", "接管后会显示双方手牌，本局剩余操作都由你完成。继续吗？", "เปิดมือทั้งสองฝ่ายและเล่นเองจนจบเกมนี้ไหม?"))) return;
    if (sandbox.takeOver()) setGmOpen(false);
  };
  const [slot, setSlot] = useState<0 | 1 | 2>(0);
  const turns = sandbox.history?.checkpointTurns ?? [sandbox.history?.checkpointTurn];
  const savedTurn = turns[slot];
  // The sandbox projection already resolves pending decisions and response priority.
  const actor = view?.viewer ?? 0;
  const land = (zone: FieldZoneV2) => {
    if (!pick || busy) return;
    if (sandbox.submitPayload({ kind: "GM", edit: { ...pick, zone } }, "GM · " + zone)) setPick(null);
  };
  useEffect(() => { setPick(null); }, [view?.revision, view?.matchId]);
  useEffect(() => { if (gmOpen) setPick(null); }, [gmOpen]);

  useEffect(() => {
    if(puzzle)return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") { setPick(null); setGmOpen(false); return; }
      if (event.repeat || event.defaultPrevented || (event.target instanceof HTMLElement && (event.target.isContentEditable || event.target.matches("input, textarea, select")))) return;
      if (event.key.toLowerCase() === "t" && !event.ctrlKey && !event.metaKey && !event.altKey) setGmOpen((current) => !current);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [puzzle]);

  if (!launch && !reviewId) return <Navigate to="/battle" replace />;
  const activeSeed = sandbox.practiceSeed ?? launch?.seed ?? "";
  const opening = sandbox.history?.opening;
  const reset = (seed: string) => {
    if (!launch || busy || !seed.trim()) return;
    if (turns.some(turn => turn != null) && !window.confirm(t(
      "Restart practice and clear all saved positions?",
      "重开练习会清除所有存点，确定继续吗？",
      "เริ่มฝึกใหม่และล้างจุดบันทึกทั้งหมดไหม?",
    ))) return;
    sandbox.createSandbox(seed, opening?.players ?? launch.players, opening ? undefined : launch.opponent,
      opening ? opening.openingOrder : launch.openingOrder);
    setPaused(false);
    setSlot(0);
    setSeedDraft(null);
    setGmOpen(false);
  };
  const restartActions = reviewId ? <button type="button" disabled={busy}
    onClick={() => { if (sandbox.submitPayload({ kind: "RETRY_REVIEW" }, "重试工单操作")) setGmOpen(false); }}
    className="min-h-10 rounded bg-red-700 px-3 text-xs font-bold text-white">
    {t("Retry reported action","重试争议操作","ลองทำรายการที่แจ้งอีกครั้ง")}
  </button> : (
    <div className="hra-restart-pair grid grid-cols-2 gap-2">
      <button type="button" disabled={busy} onClick={() => reset(activeSeed)}
        className="min-h-11 rounded bg-[#d83c30] px-2 text-xs font-bold text-white disabled:opacity-35">
        {t("Replay opening", "重试同一开局", "เล่นซ้ำด้วยมือเดิม")}
      </button>
      <button type="button" disabled={busy} onClick={() => reset(crypto.randomUUID())}
        className="min-h-11 rounded bg-red-50 px-2 text-xs font-bold text-red-700 disabled:opacity-35">
        {t("Shuffle again", "随机重开", "สับไพ่ใหม่")}
      </button>
    </div>
  );
  const notice = sandbox.status === "reconnecting"
    ? t("Connection lost. Stay here while we reconnect.", "连接中断，请留在此页等待自动重连。", "การเชื่อมต่อหลุด โปรดรอที่หน้านี้เพื่อเชื่อมต่ออีกครั้ง")
    : sandbox.lastError && battleError(sandbox.lastError, t);

  return (
    <div className="relative h-full overflow-hidden bg-white text-slate-900" data-ui-contract="hero-rush-v2-fullscreen-sandbox">
      {!view && (
        <main className="grid h-full place-items-center bg-white px-5 text-center" data-ui-contract="hero-rush-v2-sandbox-launching">
          <div>
            {sandbox.status !== "error" && <span className="mx-auto block h-7 w-7 animate-spin rounded-full border-[3px] border-slate-100 border-t-[#d83c30]" />}
            <h1 className="mt-5 text-xl font-bold">{sandbox.status === "error" ? notice : reviewId ? t("Verifying replay…","正在校验录像…","กำลังตรวจสอบรีเพลย์…") : t("Starting practice…", "准备练习中…", "กำลังเริ่มเกมฝึก…")}</h1>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-4 text-sm">
              {launch?.players.map((player, seat) => (
                <div key={seat} className="max-w-48 truncate">
                  <strong>{player.name}</strong>
                  <p className="mt-1 truncate text-xs text-slate-500">{battleLabel(player.deckName, t)}</p>
                </div>
              ))}
            </div>
            {reviewId && <Link className="block py-3 font-semibold" to={archive}>{t("Return to archive","返回对局档案","กลับคลังการแข่งขัน")}</Link>}
            <Link to={exit} className="mt-7 inline-block text-sm font-medium text-red-700 hover:underline">{tutorial ? exitLabel : t("Cancel and return to lobby", "取消并返回大厅", "ยกเลิกและกลับห้องต่อสู้")}</Link>
          </div>
        </main>
      )}

      <GmLanding.Provider value={pick ? { actor: pick.actor, place: land } : null}>
      <div className="h-full" onClickCapture={e => {
        if (pick && !(e.target as HTMLElement).closest("[data-gm-land]")) { e.preventDefault(); e.stopPropagation(); }
      }}>
      {view && loading && <div className="grid h-full place-content-center text-center text-sm">
        {notice||t("Preparing exercise…","正在准备教学局面…","กำลังเตรียมแบบฝึก…")}
        {notice && <button onClick={()=>reset(activeSeed)}>{t("Retry","重试","ลองใหม่")}</button>}
        <Link className="mt-3 text-red-700" to={exit}>{exitLabel}</Link>
      </div>}
      {view && !loading && <BattleScreenV2
        key={sandbox.positionKey}
        view={view}
        db={db}
        practiceSeat={opponent && !gmOpen && !paused && !blocked ? 0 : undefined}
        omniscient={!opponent}
        submitting={busy || acting}
        resultActions={<>{tutorial && <Link replace to={exit} className="font-bold underline">{exitLabel}</Link>}{puzzle?<button disabled={busy} onClick={()=>reset(activeSeed)}>{done?"✓ ":""}{t("Retry","重试本题","ลองใหม่")}</button>:restartActions}</>}
        orientationSeat={0}
        guide={acting ? () => ({
          cards: [],
          content: <div data-ui-contract="hero-rush-v2-opponent" className="flex shrink-0 flex-wrap items-center gap-1 bg-slate-100 px-2 py-1 text-xs text-slate-800">
            <span role="status" className="min-w-0 flex-1 font-semibold">
              {blocked ? t("Bot needs help", "陪练需要接管", "บอตต้องการความช่วยเหลือ")
                : paused ? t("Bot paused", "陪练已暂停", "บอตหยุดชั่วคราว") : t("Bot is playing", "陪练行动中", "บอตกำลังเล่น")}
            </span>
            {blocked ? <button type="button" disabled={busy} onClick={takeOver} className="min-h-10 rounded bg-red-700 px-2 text-white">
              {t("Take over", "接管对局", "เล่นแทน")}
            </button> : <>
              {paused && <button type="button" disabled={busy} data-bot-step onClick={() => stepOpponent(view.matchId, view.revision)}
                className="min-h-10 rounded bg-white px-2 disabled:opacity-40">{t("Step", "走一步", "หนึ่งขั้น")}</button>}
              <button type="button" data-bot-toggle aria-pressed={paused} onClick={() => setPaused(value => !value)}
                className="min-h-10 rounded bg-slate-800 px-3 text-white">
                {paused ? t("Resume", "继续", "เล่นต่อ") : t("Pause", "暂停", "หยุด")}
              </button>
            </>}
          </div>,
        }) : puzzle ? exerciseGuide(puzzle,view,done,saved,t) : guided ? selected => {
          const hint = practiceGuide(view, selected);
          if (!hint) return null;
          const side = view.viewer === 0 ? t("Bottom", "下方", "ล่าง") : t("Top", "上方", "บน");
          return {
            cards: hint.cards,
            content: <div data-ui-contract="hero-rush-v2-practice-guide" data-step={hint.step} data-seat={view.viewer}
              className="flex w-full shrink-0 items-center gap-1 bg-teal-50 pl-3 pr-1 text-xs leading-4 text-teal-950">
              <p role="status" className="min-w-0 flex-1 py-1.5">
                <b>{side} · P{view.viewer + 1}</b>　{practiceText(hint.step, t)}
              </p>
              <button type="button" className="grid size-9 shrink-0 place-items-center text-lg"
                aria-label={t("Hide guide", "关闭引导", "ปิดคำแนะนำ")} onClick={() => setGuided(false)}>×</button>
            </div>,
          };
        } : undefined}
        events={events}
        onSubmitMulligan={(cardIds) => {
          if (view?.pendingDecision?.kind === "MULLIGAN") submit(actor, { type: "SUBMIT_MULLIGAN", cardIds }, `P${actor + 1} · ${t("Mulligan", "调度", "เปลี่ยนมือ")}`);
        }}
        onSubmitGameCommand={(command: GameCommandV2Message) => submit(actor, command)}
      />}
      </div>
      </GmLanding.Provider>
      {pick && <button className="absolute left-2 top-2 z-[82] rounded bg-slate-900 px-2 py-2 text-xs text-white" onClick={() => setPick(null)}>
        {t("Cancel placement", "取消放置", "ยกเลิกการวาง")} <span aria-hidden>×</span>
      </button>}

      {view && !loading && puzzle && <div className="absolute right-2 top-2 z-[80] flex h-8 items-center gap-2 rounded bg-white px-2 text-xs">
        <ExercisePicker puzzle={puzzle} disabled={busy}/>
        <button disabled={busy} className="text-red-700" onClick={()=>reset(activeSeed)}>{done?"✓ ":""}{t("Retry","重试本题","ลองใหม่")}</button>
        <Link replace to={exit}>{exitLabel}</Link>
      </div>}
      {view && !puzzle && <div className="absolute right-2 top-2 z-[80] flex h-8 items-center gap-1">
        {(["undo", "redo"] as const).map(direction => {
          const label = direction === "undo" ? t("Undo", "撤销", "ย้อนกลับ") : t("Redo", "重做", "ทำซ้ำ");
          return <button key={direction} type="button" aria-label={label} title={label}
            disabled={busy || !sandbox.history?.[direction]}
            className="grid size-8 place-items-center rounded-md bg-white text-slate-700 hover:bg-slate-100 disabled:text-slate-300"
            onClick={() => { if (sandbox.navigateHistory(direction)) setPaused(true); }}>
            <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="2"
              strokeLinecap="round" strokeLinejoin="round" aria-hidden className={direction === "redo" ? "-scale-x-100" : ""}>
              <path d="m9 4-6 6 6 6M3 10h11a7 7 0 0 1 7 7v2" />
            </svg>
          </button>;
        })}
        <Link to={reviewId ? archive : exit} className="inline-flex h-8 items-center rounded-md bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-100">{reviewId ? t("Archive","对局档案","คลังการแข่งขัน") : exitLabel}</Link>
        <button onClick={() => setGmOpen(true)} className="h-8 rounded-md bg-[#d83c30] px-3 text-xs font-semibold text-white hover:bg-[#bd3027]" aria-label={t("GM controls", "GM 面板", "แผง GM")} aria-keyshortcuts="T">GM</button>
      </div>}

      {view && gmOpen && <aside className="absolute inset-y-0 right-0 z-[90] flex w-full max-w-sm flex-col overflow-hidden bg-white text-slate-900 shadow-xl" aria-label={t("GM controls", "GM 面板", "แผง GM")}>
        <header className="flex items-center justify-between border-b border-slate-200 px-4 py-3"><div><p className="text-xs font-bold tracking-[.16em] text-red-600">{t("Practice", "练习", "ฝึกเล่น")}</p><h1 className="text-base font-bold">{t("GM controls", "GM 面板", "แผง GM")}</h1></div><button onClick={() => setGmOpen(false)} className="rounded border border-slate-200 px-2 py-1 text-xs">{t("Close · T", "关闭 · T", "ปิด · T")}</button></header>
        <div className="flex-1 space-y-4 overflow-y-auto p-4 scrollbar-thin">
          <section className="space-y-2">
            {turns.length > 1 && <div role="group" aria-label={t("Positions", "练习存点", "จุดบันทึก")} className="grid grid-cols-3 gap-1">
              {([0, 1, 2] as const).map(index => {
                const turn = turns[index];
                return <button key={index} type="button" aria-pressed={slot === index} onClick={() => setSlot(index)}
                  className="min-h-11 rounded border border-slate-200 text-xs aria-pressed:border-red-500 aria-pressed:bg-red-50 aria-pressed:text-red-800">
                  <b className="mr-1">{"ABC"[index]}</b>
                  {turn == null ? t("Empty", "空", "ว่าง") : t(`Turn ${turn}`, `第 ${turn} 回合`, `เทิร์น ${turn}`)}
                </button>;
              })}
            </div>}
            <div className="grid grid-cols-2 gap-2">
              <button type="button" disabled={busy} onClick={() => sandbox.navigateHistory("save", slot)}
                className="min-h-11 rounded bg-slate-100 px-2 text-xs font-bold disabled:opacity-35">
                {savedTurn == null ? t("Save position", "保存局面", "บันทึกสถานะ") : t("Replace position", "覆盖存点", "บันทึกทับ")}
              </button>
              <button type="button" disabled={busy || savedTurn == null}
                onClick={() => { if (sandbox.navigateHistory("restore", slot)) { setPaused(true); setGmOpen(false); } }}
                className="min-h-11 rounded bg-slate-800 px-2 text-xs font-bold text-white disabled:opacity-35">
                {t("Restore position", "回到存点", "กลับไปจุดบันทึก")}
              </button>
            </div>
            <p role="status" className="text-xs text-slate-500">
              {savedTurn == null
                ? t("Restarting clears all saved positions.", "重新开始会清除本局所有存点。", "เริ่มใหม่จะล้างจุดบันทึกทั้งหมด")
                : t(`Turn ${savedTurn} saved. You can undo a restore.`, `已保存第 ${savedTurn} 回合。回到存点后可撤销。`, `บันทึกเทิร์น ${savedTurn} แล้ว ย้อนกลับได้หลังโหลด`)}
            </p>
          </section>
          {view && !opponent && <SandboxEditor review={!!reviewId} db={db} view={view} actor={gmTarget} setActor={setGmTarget}
            busy={busy} decks={sandbox.history?.decks} submit={sandbox.submitPayload} draw={runDrawAtom}
            pick={edit => { setPick(edit); setGmOpen(false); }} close={() => setGmOpen(false)} />}
          <section className="space-y-2"><h2 className="text-xs font-bold">{t("Practice settings", "练习设置", "ตั้งค่าการฝึก")}</h2>
            <div className="grid grid-cols-2 gap-2 text-xs">{launch?.players.map((player, i) =>
              <p className="min-w-0 py-1" key={i}>
                <span className="block text-slate-500">{opening?.players[i].name ?? player.name}</span>
                <b className="mt-1 block truncate text-slate-800">{opening ? t("Imported case", "导入案例", "ไฟล์ที่นำเข้า") : battleLabel(player.deckName, t)}</b>
              </p>)}</div>
            <label className="flex min-h-10 cursor-pointer items-center gap-2 text-xs font-semibold">
              <input type="checkbox" className="size-4 accent-teal-700" checked={guided} onChange={event => setGuided(event.target.checked)} />
              {t("Guide me through each move", "开启新手操作引导", "แนะนำการเล่นทีละขั้น")}
            </label>
            {opponent && <div className="flex flex-wrap items-center gap-2 text-xs">
              <b className="flex-1">{opponent.level === "advanced" ? t("Advanced bot", "进阶陪练", "บอตขั้นสูง")
                : opponent.level === "easy" ? t("Easy bot", "入门陪练", "บอตง่าย") : t("Standard bot", "标准陪练", "บอตมาตรฐาน")}</b>
              <button type="button" disabled={busy} data-take-over onClick={takeOver} className="min-h-10 rounded bg-slate-100 px-3 font-semibold">
                {t("Take over both sides", "接管双方", "เล่นแทนทั้งสองฝ่าย")}
              </button>
            </div>}
            {reviewId && <p className="break-all text-xs">{t("Before action · private sandbox", "操作前 · 授权复现局", "ก่อนดำเนินการ · ห้องส่วนตัว")} · {reviewId}</p>}
            {restartActions}
            {!opponent && view?.pendingDecision?.kind === "MULLIGAN" &&
              <button type="button" onClick={finishMulligan} disabled={busy} className="min-h-10 w-full rounded bg-slate-100 text-xs font-bold disabled:opacity-35">
                {t("Keep both hands", "双方跳过调度", "เก็บมือทั้งสองฝ่าย")}
              </button>}
            {!reviewId && <details className="text-xs">
              <summary className="cursor-pointer py-1 font-semibold">{t("Random seed", "随机种子", "ค่าเริ่มต้นการสุ่ม")}</summary>
              <div className="mt-1 flex gap-2">
                <input value={seedDraft ?? activeSeed} maxLength={160} onChange={event => setSeedDraft(event.target.value)}
                  onFocus={event => event.target.select()} className="min-w-0 flex-1 rounded border border-slate-200 bg-white px-2 py-2 font-mono"
                  aria-label={t("Random seed", "随机种子", "ค่าเริ่มต้นการสุ่ม")} />
                <button type="button" disabled={busy || !seedDraft?.trim()} onClick={() => reset(seedDraft?.trim() ?? "")}
                  className="min-h-10 rounded bg-slate-800 px-2 font-bold text-white disabled:opacity-35">
                  {t("Use seed", "用此种子重开", "ใช้ค่านี้")}
                </button>
              </div>
            </details>}
          </section>

          {!opponent && <>

          <details className="border-t border-slate-200 pt-4"><summary className="cursor-pointer text-xs font-bold">{t("Diagnostics", "状态诊断", "ตรวจสอบสถานะ")}</summary><div className="mt-3 grid grid-cols-2 gap-2 text-xs"><div><small className="text-slate-500">{t("Revision", "修订", "ลำดับ")}</small><b className="block">{view?.revision ?? 0}</b></div><div><small className="text-slate-500">{t("Phase", "流程", "ช่วง")}</small><b className="block truncate">{battleLabel(view?.flow.kind ?? "-", t)}</b></div></div><small className="mt-2 block text-xs text-slate-500">{t("Server state hash", "服务端状态哈希", "แฮชสถานะเซิร์ฟเวอร์")}</small><code className="mt-1 block truncate rounded bg-stone-100 p-2 text-[8px]">{view?.stateHash ?? "-"}</code><small className="mt-2 block text-xs text-slate-500">{t("Connection · ", "连接状态：", "การเชื่อมต่อ · ")}{battleLabel(sandbox.status, t)}</small>{sandbox.invariantIssues.length ? <p className="mt-2 rounded bg-red-50 p-2 text-xs text-red-700">{t(`Server state check failed (${sandbox.invariantIssues.length})`, sandbox.invariantIssues.join("；"), `ตรวจสอบสถานะไม่ผ่าน (${sandbox.invariantIssues.length})`)}</p> : <p className="mt-2 rounded bg-emerald-50 p-2 text-xs text-emerald-700">{t("Server state checks passed", "服务端状态不变量通过", "ตรวจสอบสถานะผ่านแล้ว")}</p>}</details>
          <details className="border-t border-slate-200 pt-4"><summary className="cursor-pointer text-xs font-bold">{t("Effect operations", "效果原子目录", "คำสั่งเอฟเฟกต์")}</summary><div className="mt-2 grid grid-cols-2 gap-1">{ATOMIC_OPERATION_CATALOG_V2.map((atom) => <div key={atom.kind} className="border-b border-slate-100 py-2" title={t(atom.kind.replace(/_/g, " "), atom.description, operationLabel(atom, t))}><b className="block text-xs">{operationLabel(atom, t)}</b><code className="text-[8px] text-slate-500">{atom.kind}</code></div>)}</div></details>
          <details className="border-t border-slate-200 pt-4"><summary className="cursor-pointer text-xs font-bold">{t("Events and trace", "事件与原子轨迹", "เหตุการณ์และบันทึก")}</summary><div className="mt-2 max-h-72 space-y-1 overflow-y-auto">{[...sandbox.logs].reverse().map((log, index) => <details key={`${log.revision}-${index}`} className="border-b border-slate-100 py-2"><summary className="cursor-pointer text-xs font-medium">r{log.revision} · {sandboxLogLabel(log.label, t)}</summary><pre className="mt-2 whitespace-pre-wrap text-[8px] text-slate-500">{JSON.stringify({ events: log.events, trace: log.trace }, null, 2)}</pre></details>)}</div></details>
          </>}
        </div>
      </aside>}

      {notice && (view || sandbox.status !== "error") && <p role="status" className="pointer-events-none absolute left-1/2 top-2 z-[100] -translate-x-1/2 rounded-md bg-red-50 px-3 py-2 text-xs text-red-700">{notice}</p>}
    </div>
  );
}
