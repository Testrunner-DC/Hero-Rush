import {publicScores} from "../../battle-v2/onlineBattleV2State";
import { useLocale } from "../../i18n/locale";
import { useState } from "react";
import { useBattleOverlay } from "./BattleOverlayV2";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { useBattleMotion } from "../../hooks/useBattleFeedback";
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
  const motion = allowBoardMotion(useBattleMotion().motion);
  const [minimized, setMinimized] = useState(false);
  const visible = view.status === "finished" && view.winner !== null;
  const dialog = useBattleOverlay<HTMLDivElement>("result", visible && !minimized, () => setMinimized(true));
  if (!visible || view.winner === null) return null;

  const winner = view.winner;
  const loser = winner === 0 ? 1 : 0;
  const winnerScore = view.players[winner].timeline.length;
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
    <div className="hero-game-result hra-result-scene fixed inset-0 z-[150]"
      role="dialog" aria-modal="true" aria-label={t("Results", "对局结果", "ผลเกม")} data-ui-contract="hero-rush-v2-game-result"
      ref={dialog} tabIndex={-1}
      data-arena-motion={motion ? "on" : "off"} data-result={outcome}>
      <section className="hra-result-sheet">
        <ResultHeading outcome={outcome} winner={winner} scores={publicScores(view)} facing={omniscient?0:view.viewer} reason={reason}/>
        {resultActions&&<div className="hra-result-extras">{resultActions}</div>}
        <footer className="hra-result-actions">
          <button type="button" onClick={() => setMinimized(true)}>{t("View final board", "查看最终场面", "ดูสนามเมื่อจบเกม")}</button>
          <button type="button" onClick={onReturnToLobby ?? (() => navigate("/battle"))}>{t("Back to lobby", "返回对战大厅", "กลับห้องต่อสู้")}</button>
        </footer>
      </section>
    </div>,
    document.body,
  );
}
