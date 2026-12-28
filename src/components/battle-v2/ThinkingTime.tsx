import { useEffect, useState } from "react";
import type { SessionClock } from "../../battle-v2/onlineBattleV2Session";
import { useLocale } from "../../i18n/locale";

export function formatThinkingTime(ms: number) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return String(Math.floor(seconds / 60)).padStart(2, "0") + ":" + String(seconds % 60).padStart(2, "0");
}

// Recalculate from the latest server reading, including after a background tab
// wakes. Only the active label renders once a second, never the whole board.
function useTick(enabled: boolean) {
  const [, refresh] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    const tick = () => refresh(n => n + 1);
    const timer = window.setInterval(tick, 1000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [enabled]);
  return performance.now();
}

export function ThinkingTime({ clock, seat }: { clock: SessionClock; seat: 0 | 1 }) {
  const { t } = useLocale();
  const running = clock.running === seat;
  const now = useTick(running);
  const delta = running ? Math.max(0, now - clock.receivedAt) : 0;
  const elapsed = clock.elapsedMs[seat] + delta;
  const remaining = running && clock.actionRemainingMs !== undefined
    ? Math.max(0, clock.actionRemainingMs - delta) : null;
  const label = remaining !== null
    ? t("Time left to act. Timeout loses the match.", "剩余操作时间，超时判负", "เวลาที่เหลือ หมดเวลาถือว่าแพ้")
    : clock.sinceRecovery
    ? t("Thinking time since recovery", "服务恢复后用时", "เวลาคิดหลังการกู้คืน")
    : t("Thinking time", "思考用时", "เวลาคิด");
  const text = formatThinkingTime(remaining !== null ? Math.ceil(remaining / 1000) * 1000 : elapsed);
  return <span title={label} aria-label={label + " " + text} data-clock-seat={seat} data-running={running}
    className={"inline-flex shrink-0 items-center gap-1 tabular-nums " + (remaining !== null && remaining <= 15_000
      ? "font-bold text-red-600" : running ? "font-bold text-teal-700" : "font-medium text-slate-500")}>
    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
      <circle cx="8" cy="8" r="6.5" /><path d="M8 4v4l3 2" />
    </svg>
    {remaining !== null ? <span aria-hidden>↓</span> : clock.sinceRecovery && <span aria-hidden>≈</span>}{text}
  </span>;
}

export function DisconnectNotice({ deadline }: { deadline: number | null }) {
  const { t } = useLocale();
  const remaining = (deadline ?? 0) - useTick(deadline !== null);
  const text = formatThinkingTime(Math.ceil(remaining / 1000) * 1000);
  return <span className="tabular-nums">{t("Opponent disconnected", "对手已断线", "คู่แข่งหลุดจากเกม")}
    {deadline !== null && (remaining > 0 ? " · " + text : t(" · Waiting for result", " · 等待结算", " · รอผลเกม"))}
  </span>;
}

export function ResultTimes({ clock, seat }: { clock: SessionClock; seat: 0 | 1 }) {
  const { t } = useLocale();
  return <div className="flex flex-wrap justify-center gap-4 text-xs font-medium text-slate-600">
    <span className="flex items-center gap-2">{t("You", "我方", "คุณ")} <ThinkingTime clock={clock} seat={seat} /></span>
    <span className="flex items-center gap-2">{t("Opponent", "对手", "คู่แข่ง")} <ThinkingTime clock={clock} seat={seat === 0 ? 1 : 0} /></span>
  </div>;
}
