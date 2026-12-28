import { useLocale } from "../../i18n/locale";
import { useState } from "react";
import { useBattleOverlay } from "./BattleOverlayV2";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { useBattleFeedback } from "../../hooks/useBattleFeedback";
import { allowBoardMotion } from "../../features/battle/presentation/battleMotion";
import ResultHeading from "./ResultHeading";
import { type BattleViewV2, type GameEventV2 } from "@hero-rush/game-core";

function lastWinEvent(events: readonly unknown[]): Extract<GameEventV2, { type: "GAME_WON" }> | null {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index];
    if (event && typeof event === "object" && (event as { type?: unknown }).type === "GAME_WON") return event as Extract<GameEventV2, { type: "GAME_WON" }>;
  }
  return null;
}

export default function GameResultOverlayV2({ view, events, omniscient, onReturnToLobby, resultActions }: { view: BattleViewV2; events: readonly unknown[]; omniscient: boolean; onReturnToLobby?: () => void; resultActions?: React.ReactNode }) {
  const { t } = useLocale();
  const navigate = useNavigate();
  const motion = allowBoardMotion(useBattleFeedback().motion);
  const [minimized, setMinimized] = useState(false);
  const visible = view.status === "finished" && view.winner !== null;
  const dialog = useBattleOverlay<HTMLDivElement>("result", visible && !minimized, () => setMinimized(true));
  if (!visible || view.winner === null) return null;

  const winner = view.winner;
  const loser = winner === 0 ? 1 : 0;
  const winnerScore = view.players[winner].timeline.length;
  const loserScore = view.players[loser].timeline.length;
  const outcome = omniscient ? "neutral" : winner === view.viewer ? "win" : "loss";
  const resultEvent = lastWinEvent(events);
  const reason = resultEvent?.reason === "deck_empty"
    ? `${view.players[loser].name} ${t("ran out of cards", "的主卡组耗尽", "ไม่มีการ์ดเหลือในเด็ค")}`
    : winnerScore >= 9 || resultEvent?.reason === "timeline"
      ? `${view.players[winner].name} ${t("collected 9 Rush cards", "获得 9 张冲击卡", "ได้การ์ดรัชครบ 9 ใบ")}`
      : null;

  if (minimized) {
    return createPortal(
      <button type="button" onClick={() => setMinimized(false)} className="fixed bottom-4 right-4 z-[150] h-10 rounded-md bg-[#d83c30] px-4 text-sm font-semibold text-white hover:bg-[#bd3027]" data-ui-contract="hero-rush-v2-restore-result">{t("Show results", "查看结果", "ดูผลเกม")}</button>,
      document.body,
    );
  }

  return createPortal(
    <div className="hero-game-result fixed inset-0 z-[150] grid place-items-center overflow-auto bg-slate-950/40 p-4"
      role="dialog" aria-modal="true" aria-label={t("Results", "对局结果", "ผลเกม")} data-ui-contract="hero-rush-v2-game-result"
      ref={dialog} tabIndex={-1}
      data-arena-motion={motion ? "on" : "off"} data-result={outcome}>
      <section className="hra-result-sheet w-full max-w-md overflow-hidden rounded-xl bg-white px-6 pb-7 text-center text-slate-900 shadow-lg sm:px-9 sm:pb-9">
        <ResultHeading outcome={outcome} />
        <p className="mt-5 break-words text-base font-semibold">{view.players[winner].name} {t("wins", "获得胜利", "เป็นผู้ชนะ")}</p>
        {reason && <p className="mt-1 break-words text-sm text-slate-500">{reason}</p>}
        <div className="my-7 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3">
          <div>
            <strong className="block truncate text-sm font-medium" title={view.players[winner].name}>{view.players[winner].name}</strong>
            <span className="mt-1 block text-4xl font-extrabold tabular-nums text-[#d83c30]">{winnerScore}</span>
          </div>
          <span className="text-xs font-medium text-slate-500">{t("Rush cards", "冲击卡", "การ์ดรัช")}</span>
          <div>
            <strong className="block truncate text-sm font-medium" title={view.players[loser].name}>{view.players[loser].name}</strong>
            <span className="mt-1 block text-4xl font-extrabold tabular-nums">{loserScore}</span>
          </div>
        </div>
        {resultActions}
        <div className="grid grid-cols-2 gap-3">
          <button type="button" autoFocus onClick={() => setMinimized(true)} className="min-h-11 rounded-md px-2 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100">{t("View final board", "查看最终场面", "ดูสนามเมื่อจบเกม")}</button>
          <button type="button" onClick={onReturnToLobby ?? (() => navigate("/battle"))} className={"min-h-11 rounded-md px-2 py-2 text-sm font-semibold " + (resultActions ? "text-slate-700 hover:bg-slate-100" : "bg-[#d83c30] text-white hover:bg-[#bd3027]")}>{t("Back to lobby", "返回对战大厅", "กลับห้องต่อสู้")}</button>
        </div>
      </section>
    </div>,
    document.body,
  );
}
