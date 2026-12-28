import { ORDER_FLIP_MS } from "@hero-rush/protocol";
import "../design/workspace.css";
import { useLocale } from "../i18n/locale";
import { useCardText } from "../i18n/cardText";
import { battleError, battleLabel, sandboxLogLabel, operationLabel } from "../i18n/battle";
import { useEffect, useRef, useState } from "react";
import { Link, Navigate, useLocation } from "react-router-dom";
import { ATOMIC_OPERATION_CATALOG_V2 } from "@hero-rush/game-core/client";
import type { CardDatabase, FieldZoneV2, PlayerIndex } from "@hero-rush/game-core";
import type { GameCommandV2Message } from "@hero-rush/protocol";
import BattleScreenV2 from "../components/battle-v2/BattleScreenV2";
import { practiceGuide, practiceText } from "../features/battle/presentation/practiceGuide";
import { isSandboxLaunchStateV2 } from "../battle-v2/sandboxLaunchV2";
import { useSandboxBattleV2 } from "../hooks/useSandboxBattleV2";
import { matchMusic } from "../features/music/score";
import { useMusicScene } from "../features/music/Music";

export default function BattleSandboxPageV2({ db }: { db: CardDatabase }) {
  const { t } = useLocale();
  const cardText = useCardText();
  const location = useLocation();
  const launch = isSandboxLaunchStateV2(location.state) ? location.state : null;
  const [seedDraft, setSeedDraft] = useState<string | null>(null);
  const [guided, setGuided] = useState(launch?.guided ?? false);
  const [paused, setPaused] = useState(false);
  const [gmOpen, setGmOpen] = useState(false);
  const [gmTarget, setGmTarget] = useState<PlayerIndex>(0);
  const [gmCardId, setGmCardId] = useState("");
  const [gmDestination, setGmDestination] = useState<FieldZoneV2>("vanguard");
  const autoCreateRef = useRef(false);
  const sandbox = useSandboxBattleV2();
  useMusicScene(matchMusic("inGame", sandbox.view?.status === "finished", sandbox.view, sandbox.view?.winner, "practice"));

  useEffect(() => {
    if (!launch || sandbox.view || sandbox.status !== "connected" || autoCreateRef.current) return;
    autoCreateRef.current = true;
    sandbox.createSandbox(
      launch.seed,
      [
        { name: launch.players[0].name, deck: launch.players[0].deck, rushDeck: launch.players[0].rushDeck },
        { name: launch.players[1].name, deck: launch.players[1].deck, rushDeck: launch.players[1].rushDeck },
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
  // A single cancellable request per revision. Never run turns in the background
  // or immediately replay the move the owner just undid.
  useEffect(() => {
    if (!acting || !view || busy || paused || blocked || gmOpen) return;
    const schedule = () => {
      window.clearTimeout(timer);
      if (!document.hidden) timer = window.setTimeout(() => stepOpponent(view.matchId, view.revision), view.flow.kind === "SETUP_ORDER" ? ORDER_FLIP_MS + 850 : view.flow.kind === "SETUP_MULLIGAN" && view.revision === 1 ? 1750 : 650);
    };
    let timer: number | undefined;
    schedule();
    document.addEventListener("visibilitychange", schedule);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", schedule);
    };
  }, [view, acting, paused, blocked, busy, gmOpen, stepOpponent]);
  const takeOver = () => {
    if (!window.confirm(t("Reveal both hands and play both sides for the rest of this game?", "接管后会显示双方手牌，本局剩余操作都由你完成。继续吗？", "เปิดมือทั้งสองฝ่ายและเล่นเองจนจบเกมนี้ไหม?"))) return;
    if (sandbox.takeOver()) setGmOpen(false);
  };
  const [slot, setSlot] = useState<0 | 1 | 2>(0);
  const turns = sandbox.history?.checkpointTurns ?? [sandbox.history?.checkpointTurn];
  const savedTurn = turns[slot];
  // The sandbox projection already resolves pending decisions and response priority.
  const actor = view?.viewer ?? 0;
  const gmFieldCards = view ? Object.values(view.players[gmTarget].field).flat() : [];
  const gmPublicCards = view ? [
    ...view.players[gmTarget].baseCards,
    ...view.players[gmTarget].baseCovered,
    ...gmFieldCards,
    ...view.players[gmTarget].timeline,
    ...view.players[gmTarget].retreat,
    ...view.players[gmTarget].void,
    ...view.players[gmTarget].attached,
  ] : [];
  const cardName = (definitionId: string) => {
    const card = db.cards.find((entry) => entry.id === definitionId);
    return card ? cardText(card).name : definitionId;
  };

  useEffect(() => {
    if (!gmPublicCards.some((card) => card.instanceId === gmCardId)) setGmCardId(gmPublicCards[0]?.instanceId ?? "");
  }, [gmCardId, gmTarget, view?.matchId, view?.revision]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat || event.defaultPrevented || (event.target instanceof HTMLElement && (event.target.isContentEditable || event.target.matches("input, textarea, select")))) return;
      if (event.key.toLowerCase() === "t" && !event.ctrlKey && !event.metaKey && !event.altKey) setGmOpen((current) => !current);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  if (!launch) return <Navigate to="/battle" replace />;
  const activeSeed = sandbox.practiceSeed ?? launch.seed;
  const reset = (seed: string) => {
    if (busy || !seed.trim()) return;
    if (turns.some(turn => turn != null) && !window.confirm(t(
      "Restart practice and clear all saved positions?",
      "重开练习会清除所有存点，确定继续吗？",
      "เริ่มฝึกใหม่และล้างจุดบันทึกทั้งหมดไหม?",
    ))) return;
    sandbox.createSandbox(seed, launch.players, launch.opponent, launch.openingOrder);
    setPaused(false);
    setSlot(0);
    setSeedDraft(null);
    setGmOpen(false);
  };
  const restartActions = (
    <div className="grid grid-cols-2 gap-2">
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
            <span className="mx-auto block h-7 w-7 animate-spin rounded-full border-[3px] border-slate-100 border-t-[#d83c30]" />
            <h1 className="mt-5 text-xl font-bold">{t("Starting practice…", "准备练习中…", "กำลังเริ่มเกมฝึก…")}</h1>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-4 text-sm">
              {launch.players.map((player, seat) => (
                <div key={seat} className="max-w-48 truncate">
                  <strong>{player.name}</strong>
                  <p className="mt-1 truncate text-xs text-slate-500">{battleLabel(player.deckName, t)}</p>
                </div>
              ))}
            </div>
            <Link to="/battle" className="mt-7 inline-block text-sm font-medium text-red-700 hover:underline">{t("Cancel and return to lobby", "取消并返回大厅", "ยกเลิกและกลับห้องต่อสู้")}</Link>
          </div>
        </main>
      )}

      {view && <BattleScreenV2
        key={sandbox.positionKey}
        view={view}
        db={db}
        practiceSeat={opponent && !gmOpen && !paused && !blocked ? 0 : undefined}
        omniscient={!opponent}
        submitting={busy || acting}
        resultActions={restartActions}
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
        }) : guided ? selected => {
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
        events={sandbox.logs.flatMap((log) => log.events)}
        onSubmitMulligan={(cardIds) => {
          if (view?.pendingDecision?.kind === "MULLIGAN") submit(actor, { type: "SUBMIT_MULLIGAN", cardIds }, `P${actor + 1} · ${t("Mulligan", "调度", "เปลี่ยนมือ")}`);
        }}
        onSubmitGameCommand={(command: GameCommandV2Message) => submit(actor, command)}
      />}

      {view && <div className="absolute right-2 top-2 z-[80] flex h-8 items-center gap-1">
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
        <Link to="/battle" className="inline-flex h-8 items-center rounded-md bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-100">{t("Lobby", "返回大厅", "กลับห้องต่อสู้")}</Link>
        <button onClick={() => setGmOpen(true)} className="h-8 rounded-md bg-[#d83c30] px-3 text-xs font-semibold text-white hover:bg-[#bd3027]" aria-label={t("GM controls", "GM 面板", "แผง GM")} aria-keyshortcuts="T">GM</button>
      </div>}

      {gmOpen && <aside className="absolute inset-y-0 right-0 z-[90] flex w-full max-w-sm flex-col overflow-hidden bg-white text-slate-900 shadow-xl" aria-label={t("GM controls", "GM 面板", "แผง GM")}>
        <header className="flex items-center justify-between border-b border-slate-200 px-4 py-3"><div><p className="text-xs font-bold tracking-[.16em] text-red-600">{t("Practice", "自由练习", "ฝึกเล่น")}</p><h1 className="text-base font-bold">{t("GM controls", "GM 面板", "แผง GM")}</h1></div><button onClick={() => setGmOpen(false)} className="rounded border border-slate-200 px-2 py-1 text-xs">{t("Close · T", "关闭 · T", "ปิด · T")}</button></header>
        <div className="flex-1 space-y-4 overflow-y-auto p-4 scrollbar-thin">
          <section className="space-y-2"><h2 className="text-xs font-bold">{t("Practice settings", "练习设置", "ตั้งค่าการฝึก")}</h2>
            <div className="grid grid-cols-2 gap-2 text-xs"><p className="min-w-0 py-1"><span className="block text-slate-500">{launch.players[0].name}</span><b className="mt-1 block truncate text-slate-800">{battleLabel(launch.players[0].deckName, t)}</b></p><p className="min-w-0 py-1"><span className="block text-slate-500">{launch.players[1].name}</span><b className="mt-1 block truncate text-slate-800">{battleLabel(launch.players[1].deckName, t)}</b></p></div>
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
            {restartActions}
            {!opponent && view?.pendingDecision?.kind === "MULLIGAN" &&
              <button type="button" onClick={finishMulligan} disabled={busy} className="min-h-10 w-full rounded bg-slate-100 text-xs font-bold disabled:opacity-35">
                {t("Keep both hands", "双方跳过调度", "เก็บมือทั้งสองฝ่าย")}
              </button>}
            <details className="text-xs">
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
            </details>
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

          {!opponent && <><section className="space-y-2 border-t border-slate-200 pt-4"><h2 className="text-xs font-bold">{t("GM actions", "调整场面", "ปรับสนาม")}</h2>
            <div className="grid grid-cols-2 gap-2"><button onClick={() => setGmTarget(0)} className={`rounded border px-3 py-2 text-xs ${gmTarget === 0 ? "border-red-500 bg-red-50 text-red-700" : "border-slate-300 bg-white"}`}>{t("Player 1", "玩家 1", "ผู้เล่น 1")}</button><button onClick={() => setGmTarget(1)} className={`rounded border px-3 py-2 text-xs ${gmTarget === 1 ? "border-red-500 bg-red-50 text-red-700" : "border-slate-300 bg-white"}`}>{t("Player 2", "玩家 2", "ผู้เล่น 2")}</button></div>
            <button onClick={runDrawAtom} disabled={busy || !view || view.status === "finished"} className="w-full rounded bg-slate-800 px-3 py-2 text-xs font-bold text-white disabled:opacity-35">{t("Player draws 1", "目标玩家抽 1 张", "ให้ผู้เล่นจั่ว 1 ใบ")}</button>
            <label className="block text-xs font-bold text-slate-500">{t("Choose a card", "选择卡牌", "เลือกการ์ด")}
              <select value={gmCardId} onChange={(event) => setGmCardId(event.target.value)} className="mt-1 w-full rounded border border-slate-200 bg-white px-3 py-2 text-xs font-normal text-slate-800">
                {gmPublicCards.length === 0 && <option value="">{t("No cards available", "暂无可选卡牌", "ไม่มีการ์ดที่เลือกได้")}</option>}
                {gmPublicCards.map((card) => <option key={card.instanceId} value={card.instanceId}>{cardName(card.definitionId)} · {card.instanceId.slice(-6)}</option>)}
              </select>
            </label>
            <button onClick={() => sandbox.applyAtomicOperations([{ kind: "RETREAT", cardIds: [gmCardId] }], `GM · ${t("Retreat", "撤退", "ถอยทัพ")} ${gmCardId}`)} disabled={!gmCardId || busy || !view || view.status === "finished"} className="w-full rounded bg-red-50 px-3 py-2 text-xs font-bold text-red-700 disabled:opacity-35">{t("Send to Retreat", "将目标卡移至撤退区", "ส่งไปกองถอยทัพ")}</button>
            <div className="grid grid-cols-[1fr_auto] gap-2">
              <select value={gmDestination} onChange={(event) => setGmDestination(event.target.value as FieldZoneV2)} className="rounded border border-slate-200 bg-white px-3 py-2 text-xs">
                <option value="vanguard">{t("Vanguard", "先锋区", "แนวหน้า")}</option><option value="flankLeft">{t("Left flank", "左侧翼区", "ปีกซ้าย")}</option><option value="flankRight">{t("Right flank", "右侧翼区", "ปีกขวา")}</option><option value="rear">{t("Rear", "后卫区", "แนวหลัง")}</option>
              </select>
              <button onClick={() => sandbox.applyAtomicOperations([{ kind: "MOVE_FIELD", cardId: gmCardId, destination: gmDestination }], `GM · ${t("Move", "移动", "ย้าย")} ${gmCardId}`)} disabled={!gmFieldCards.some((card) => card.instanceId === gmCardId) || busy || !view || view.status === "finished"} className="rounded border border-slate-200 bg-white px-3 py-2 text-xs font-bold disabled:opacity-35">{t("Move", "移动", "ย้าย")}</button>
            </div>

          </section>

          <details className="border-t border-slate-200 pt-4"><summary className="cursor-pointer text-xs font-bold">{t("Diagnostics", "状态诊断", "ตรวจสอบสถานะ")}</summary><div className="mt-3 grid grid-cols-2 gap-2 text-xs"><div><small className="text-slate-500">{t("Revision", "修订", "ลำดับ")}</small><b className="block">{view?.revision ?? 0}</b></div><div><small className="text-slate-500">{t("Phase", "流程", "ช่วง")}</small><b className="block truncate">{battleLabel(view?.flow.kind ?? "-", t)}</b></div></div><small className="mt-2 block text-xs text-slate-500">{t("Server state hash", "服务端状态哈希", "แฮชสถานะเซิร์ฟเวอร์")}</small><code className="mt-1 block truncate rounded bg-stone-100 p-2 text-[8px]">{view?.stateHash ?? "-"}</code><small className="mt-2 block text-xs text-slate-500">{t("Connection · ", "连接状态：", "การเชื่อมต่อ · ")}{battleLabel(sandbox.status, t)}</small>{sandbox.invariantIssues.length ? <p className="mt-2 rounded bg-red-50 p-2 text-xs text-red-700">{t(`Server state check failed (${sandbox.invariantIssues.length})`, sandbox.invariantIssues.join("；"), `ตรวจสอบสถานะไม่ผ่าน (${sandbox.invariantIssues.length})`)}</p> : <p className="mt-2 rounded bg-emerald-50 p-2 text-xs text-emerald-700">{t("Server state checks passed", "服务端状态不变量通过", "ตรวจสอบสถานะผ่านแล้ว")}</p>}</details>
          <details className="border-t border-slate-200 pt-4"><summary className="cursor-pointer text-xs font-bold">{t("Effect operations", "效果原子目录", "คำสั่งเอฟเฟกต์")}</summary><div className="mt-2 grid grid-cols-2 gap-1">{ATOMIC_OPERATION_CATALOG_V2.map((atom) => <div key={atom.kind} className="border-b border-slate-100 py-2" title={t(atom.kind.replace(/_/g, " "), atom.description, operationLabel(atom, t))}><b className="block text-xs">{operationLabel(atom, t)}</b><code className="text-[8px] text-slate-500">{atom.kind}</code></div>)}</div></details>
          <details className="border-t border-slate-200 pt-4"><summary className="cursor-pointer text-xs font-bold">{t("Events and trace", "事件与原子轨迹", "เหตุการณ์และบันทึก")}</summary><div className="mt-2 max-h-72 space-y-1 overflow-y-auto">{[...sandbox.logs].reverse().map((log, index) => <details key={`${log.revision}-${index}`} className="border-b border-slate-100 py-2"><summary className="cursor-pointer text-xs font-medium">r{log.revision} · {sandboxLogLabel(log.label, t)}</summary><pre className="mt-2 whitespace-pre-wrap text-[8px] text-slate-500">{JSON.stringify({ events: log.events, trace: log.trace }, null, 2)}</pre></details>)}</div></details>
          </>}
        </div>
      </aside>}

      {notice && <p role="status" className="pointer-events-none absolute left-1/2 top-2 z-[100] -translate-x-1/2 rounded-md bg-red-50 px-3 py-2 text-xs text-red-700">{notice}</p>}
    </div>
  );
}
