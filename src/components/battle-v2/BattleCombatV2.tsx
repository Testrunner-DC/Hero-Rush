import { useLocale } from "../../i18n/locale";
import { useLayoutEffect, useRef, useState } from "react";
import type { BattleViewV2, PlayerIndex } from "@hero-rush/game-core";

export function CombatSummary({ combat, view }: { combat: NonNullable<BattleViewV2["combat"]>; view: BattleViewV2 }) {
  const { t } = useLocale();
  if (!combat.target) return null;
  const priorityName = combat.priorityPlayer === null ? null : view.players[combat.priorityPlayer].name;
  return (
      <div className="mx-3 mb-2 rounded-lg bg-slate-900 p-3 text-center text-white" data-ui-contract="hero-rush-v2-battle-notice-lane">
        <div className="grid gap-0.5 text-sm font-black">
          <span className="text-amber-200">{t("ATK", "攻击", "โจมตี")} {combat.attacker.power}</span>
          <span className="text-rose-100">→ {combat.target.kind === "character" ? `${t("DEF", "防守", "ป้องกัน")} ${combat.target.power}` : t("Breach", "破绽", "ช่องว่าง")}</span>
        </div>
        <div className="mt-1 text-xs leading-5 text-white/80">R{combat.attacker.range}{combat.distance === null ? "" : ` · ${t("Distance", "距离", "ระยะ")} ${combat.distance}`}{priorityName ? <><br />{t("Priority", "优先权", "สิทธิ์เล่น")} · {priorityName}</> : null}{combat.consecutivePasses ? <><br />{t("Passes", "连续放弃", "ผ่านต่อเนื่อง")} {combat.consecutivePasses}</> : null}</div>
      </div>
  );
}


export function CombatOverlayV2({ view, selfSeat }: { view: BattleViewV2; selfSeat: PlayerIndex }) {
  const combat = view.combat;
  const overlayRef = useRef<HTMLDivElement>(null);
  const [line, setLine] = useState<{ x1: number; y1: number; x2: number; y2: number; width: number; height: number } | null>(null);
  useLayoutEffect(() => {
    const overlay = overlayRef.current;
    const battlefield = overlay?.parentElement;
    const target = combat?.target;
    if (!overlay || !battlefield || !target) {
      setLine(null);
      return;
    }
    const update = () => {
      const cardElements = [...battlefield.querySelectorAll<HTMLElement>("[data-card-instance]")];
      const attackerElement = cardElements.find((element) => element.dataset.cardInstance === combat.attacker.cardId);
      const targetElement = target.kind === "character"
        ? cardElements.find((element) => element.dataset.cardInstance === target.cardId)
        : battlefield.querySelector<HTMLElement>(`[data-seat="${target.seat}"]`)?.querySelector<HTMLElement>(`[data-zone="${target.zone}"]`);
      if (!attackerElement || !targetElement) {
        setLine(null);
        return;
      }
      const battlefieldRect = battlefield.getBoundingClientRect();
      const attackerRect = attackerElement.getBoundingClientRect();
      const targetRect = targetElement.getBoundingClientRect();
      setLine({
        x1: attackerRect.left + attackerRect.width / 2 - battlefieldRect.left,
        y1: attackerRect.top + attackerRect.height / 2 - battlefieldRect.top,
        x2: targetRect.left + targetRect.width / 2 - battlefieldRect.left,
        y2: targetRect.top + targetRect.height / 2 - battlefieldRect.top,
        width: battlefieldRect.width,
        height: battlefieldRect.height,
      });
    };
    const frame = requestAnimationFrame(update);
    const observer = new ResizeObserver(update);
    observer.observe(battlefield);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [combat?.attacker.cardId, combat?.target]);

  if (!combat) return null;
  const attackerColor = combat.attacker.seat === selfSeat ? "#dc2626" : "#2563eb";
  const targetColor = combat.attacker.seat === selfSeat ? "#2563eb" : "#dc2626";
  const curve = line ? (() => {
    const dx = line.x2 - line.x1;
    const dy = line.y2 - line.y1;
    const distance = Math.max(1, Math.hypot(dx, dy));
    const bend = Math.min(38, distance * 0.1);
    return {
      x: (line.x1 + line.x2) / 2 - (dy / distance) * bend,
      y: (line.y1 + line.y2) / 2 + (dx / distance) * bend,
    };
  })() : null;
  return (
    <div ref={overlayRef} className="pointer-events-none absolute inset-0 z-30" data-ui-contract="hero-rush-v2-combat-presentation">
      {line && (
        <svg className="absolute inset-0 h-full w-full overflow-visible" viewBox={`0 0 ${line.width} ${line.height}`} preserveAspectRatio="none" aria-hidden="true" data-ui-contract="hero-rush-v2-accurate-attack-line">
          <defs>
            <linearGradient id="battle-line-gradient-v2" x1={line.x1} y1={line.y1} x2={line.x2} y2={line.y2} gradientUnits="userSpaceOnUse"><stop offset="0%" stopColor={attackerColor} /><stop offset="100%" stopColor={targetColor} /></linearGradient>
            <marker id="battle-arrow-v2" markerWidth="9" markerHeight="9" refX="8" refY="4.5" orient="auto" markerUnits="userSpaceOnUse"><path d="M0,0 L9,4.5 L0,9 z" fill={targetColor} /></marker>
          </defs>
          {curve && <g key={combat.attacker.cardId + ":" + (combat.target?.kind === "character" ? combat.target.cardId : combat.target?.zone)}>
            <path id="hra-attack-arc" d={`M ${line.x1} ${line.y1} Q ${curve.x} ${curve.y} ${line.x2} ${line.y2}`}
              pathLength="100" stroke="white" strokeOpacity=".85" strokeWidth="6" strokeLinecap="round" fill="none" />
            <path d={`M ${line.x1} ${line.y1} Q ${curve.x} ${curve.y} ${line.x2} ${line.y2}`} fill="none" stroke="url(#battle-line-gradient-v2)" strokeWidth="3" strokeLinecap="round" markerEnd="url(#battle-arrow-v2)" />
            <circle className="hra-tracer" r="4" fill="white" stroke={attackerColor} strokeWidth="2">
              <animateMotion dur=".4s" begin="0s" fill="freeze"><mpath href="#hra-attack-arc" /></animateMotion>
            </circle>
          </g>}
        </svg>
      )}
    </div>
  );
}
