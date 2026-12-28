import { useLocale } from "../../i18n/locale";
import { battleLabel } from "../../i18n/battle";
import type { BattleViewV2, PlayerIndex, PlayerViewV2 } from "@hero-rush/game-core";

export function flowLabel(kind: BattleViewV2["flow"]["kind"]): string {
  const labels: Partial<Record<BattleViewV2["flow"]["kind"], string>> = {
    SETUP_MULLIGAN: "起始调度",
    TURN_START: "回合开始",
    ACTION: "行动阶段",
    BATTLE_START: "战斗阶段",
    BATTLE_ADJUST: "战区调整",
    BATTLE_NEXT: "战斗阶段",
    BATTLE_FLANK_CHOICE: "选择侧翼",
    BATTLE_ATTACK: "攻击机会",
    BATTLE_TARGET: "选择目标",
    BATTLE_RESPONSE: "战斗应对",
    TURN_RESPONSE_START: "回合应对",
    TURN_RESPONSE: "回合应对",
    END_TRIGGER: "回合结束",
    END_EXPIRE: "回合结束",
    END_DISCARD: "回合结束",
    TURN_SWITCH: "回合结束",
    FINISHED: "对局结束",
  };
  return labels[kind] ?? kind;
}

export function PlayerScore({ player, side, active, timer }: { timer?: React.ReactNode; player: PlayerViewV2; side: "self" | "opponent"; active: boolean }) {
  const { t } = useLocale();
  const score = player.timeline.length;
  const tone = side === "self" ? "bg-[#d73723]" : "bg-blue-600";
  return (
    <section className="hra-score px-4 py-3" data-side={side} data-playing={active || undefined}>
      <div className="flex items-center gap-2">
        <span className={`size-2 shrink-0 rounded-full ${tone}`} />
        <strong className="truncate text-base">{player.name}</strong>
        {active && <span className={`shrink-0 rounded px-1.5 py-0.5 text-[11px] font-semibold text-white ${tone}`}>{t("Active", "行动中", "กำลังเล่น")}</span>}
        <span className="ml-auto flex items-baseline tabular-nums" aria-label={`${t("Rush Points", "冲击点", "รัชพอยต์")} ${score}/9`}><b className="text-xl">{score}</b><span className="text-xs text-slate-500">/9</span></span>
      </div>
      <div className="mt-1.5 grid skew-x-[-12deg] grid-cols-9 gap-1" aria-hidden="true">
        {Array.from({ length: 9 }, (_, i) => <span key={i} className={`h-1.5 ${i < score ? tone : "bg-slate-200"}`} />)}
      </div>
      <p className="mt-2 flex flex-wrap justify-between gap-1 text-xs tabular-nums text-slate-500">
        <span>{t("Hand", "手牌", "มือ")} {player.handCount}　{t("Deck", "主卡组", "เด็ค")} {player.deckCount}</span>
        {timer}
      </p>
    </section>
  );
}

export function ActionCounter({ kind, limit, used }: { kind: "summon" | "deploy"; limit: number; used: number }) {
  const { t } = useLocale();
  const remaining = Math.max(0, limit - used);
  const summon = kind === "summon";
  const label = summon ? t("Calls left", "剩余号召次数", "เรียกได้อีก") : t("Base deployments left", "剩余基地部署次数", "วางฐานได้อีก");
  const caption = `${label} ${remaining}/${limit}`;
  return (
    <button type="button" aria-label={caption} data-counter={kind} onClick={event => event.currentTarget.focus()}
      className={`group relative flex min-h-11 flex-1 items-center justify-center gap-2 rounded-md tabular-nums hover:bg-slate-50 focus-visible:outline-2 ${!remaining ? "text-slate-400" : summon ? "text-teal-700" : "text-amber-700"}`}>
      <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {summon ? <path d="M7 8H5a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V9a1 1 0 0 0-1-1h-2M12 15V2m-4 4 4-4 4 4M8 17.5h8" />
          : <path d="m12 3 10 5-10 5L2 8zM2 12l10 5 10-5M2 16l10 5 10-5" />}
      </svg>
      <span className="text-lg font-extrabold">{remaining}<span className="text-[13px] font-medium text-slate-500"> / {limit}</span></span>
      <span aria-hidden="true" className={`pointer-events-none absolute bottom-full z-10 hidden w-max max-w-52 rounded bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-white shadow group-hover:block group-focus:block ${summon ? "left-0" : "right-0"}`}>{caption}</span>
    </button>
  );
}

export type PhaseRailStepV2 = {
  label: string;
  role?: "phase" | "reminder";
};

export function PhaseRailV2({ view, steps, selfSeat }: { view: BattleViewV2; steps: readonly PhaseRailStepV2[]; selfSeat: PlayerIndex }) {
  const { t } = useLocale();
  const kind = view.flow.kind;
  const current = kind === "BATTLE_ADJUST" ? "调整" : kind === "ACTION" ? "行动"
    : kind === "BATTLE_RESPONSE" || kind.startsWith("TURN_RESPONSE") ? "应对"
    : kind.startsWith("BATTLE_") ? "战斗" : flowLabel(kind);
  const activeSide = view.activePlayer === selfSeat ? "self" : "opponent";
  return (
    <section className="min-h-0 flex-1 overflow-y-auto px-4 py-4 scrollbar-thin" data-active-side={activeSide} data-ui-contract="hero-rush-v2-vertical-phase-rail">
      <h2 className="mb-3 flex items-center justify-between gap-1 font-semibold">
        <span className="text-xs text-slate-500">{t("Turn", "回合", "เทิร์น")} {view.turnNumber}</span>
        <span className={activeSide === "self" ? "text-red-700" : "text-blue-700"}>{battleLabel(flowLabel(kind), t)}</span>
      </h2>
      <ol className="relative grid gap-1 before:absolute before:inset-y-4 before:left-3 before:w-px before:bg-slate-200">
        {steps.map((step) => {
          const active = current === step.label;
          const reminder = step.role === "reminder";
          return (
            <li key={step.label} aria-current={active ? "step" : undefined}
              data-phase-role={step.role ?? "phase"}
              title={reminder ? t("Formation reminder", "战区调整提醒", "เตือนให้จัดทัพ") : undefined}
              className={`relative flex min-h-8 items-center gap-3 rounded-md pl-2 text-[13px] ${active ? activeSide === "self" ? "bg-red-50 font-bold text-red-700" : "bg-blue-50 font-bold text-blue-700" : "text-slate-500"}`}>
              <span aria-hidden="true" className={`size-[9px] rotate-45 ${active ? "bg-current" : reminder ? "border border-slate-300 bg-white" : "bg-slate-200"}`} />
              {battleLabel(step.label, t)}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
