import BattleLink from "./BattleLink";
import { useLocale } from "../../i18n/locale";
import { useLayoutEffect, useRef, useState } from "react";
import type { BattleViewV2, PlayerIndex } from "@hero-rush/game-core";
import { currentCombatForecast, projectedOutcome } from "../../features/battle/presentation/battleAim";
export { BattleAimV2 } from "./BattleAimV2";

export function CombatSummary({ combat, view }: { combat: NonNullable<BattleViewV2["combat"]>; view: BattleViewV2 }) {
  const { t } = useLocale();
  if (!combat.target) return null;
  const priorityName = combat.priorityPlayer === null ? null : view.players[combat.priorityPlayer].name;
  const forecast = currentCombatForecast(view);
  return (
      <div className="hra-combat-score bg-slate-900 text-white" data-ui-contract="hero-rush-v2-battle-notice-lane">
        <div className="flex flex-wrap justify-center gap-1 text-sm font-black">
          <span className="text-amber-200">{t("ATK", "攻击", "โจมตี")} {combat.attacker.power}</span>
          <span className="text-rose-100">→ {combat.target.kind === "character" ? `${t("DEF", "防守", "ป้องกัน")} ${combat.target.power}` : t("Breach", "破绽", "ช่องว่าง")}</span>
        </div>
        {forecast && <b>{t("ATK forecast", "攻方预估", "คาดการณ์ฝ่ายบุก")} · {projectedOutcome(forecast, t)}</b>}
        <span>R{combat.attacker.range}{combat.distance === null ? "" : ` · ${t("Distance", "距离", "ระยะ")} ${combat.distance}`}</span>
        {priorityName && <span>{t("Priority", "优先权", "สิทธิ์เล่น")} · {priorityName}</span>}
        {combat.consecutivePasses > 0 && <span>{t("Passes", "连续放弃", "ผ่านต่อเนื่อง")} {combat.consecutivePasses}</span>}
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
      // Air Raid hits the occupied zone, not the character. Keep the arc
      // outside the portrait after the separate breach button disappears.
      const bypass = target.kind === "breach" && targetElement.querySelector<HTMLElement>("[data-card-instance]");
      const targetRect = (bypass || targetElement).getBoundingClientRect();
      setLine({
        x1: attackerRect.left + attackerRect.width / 2 - battlefieldRect.left,
        y1: attackerRect.top + attackerRect.height / 2 - battlefieldRect.top,
        x2: targetRect.left + targetRect.width * (bypass ? 1.04 : .5) - battlefieldRect.left,
        y2: targetRect.top + targetRect.height * (bypass ? target.seat === selfSeat ? .18 : .82 : .5) - battlefieldRect.top,
        width: battlefieldRect.width,
        height: battlefieldRect.height,
      });
    };
    let frame = requestAnimationFrame(update);
    function settle(event: TransitionEvent) {
      if (!(event.target as HTMLElement).hasAttribute("data-card-instance")) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(update);
    }
    battlefield.addEventListener("transitionend", settle);
    const observer = new ResizeObserver(update);
    observer.observe(battlefield);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      battlefield?.removeEventListener("transitionend", settle);
    };
  }, [combat?.attacker.cardId, combat?.target, selfSeat, view.revision]);

  if (!combat) return null;
  return (
    <div ref={overlayRef} className="pointer-events-none absolute inset-0 z-30" data-ui-contract="hero-rush-v2-combat-presentation">
      {line && <svg className="absolute inset-0 h-full w-full overflow-visible" viewBox={`0 0 ${line.width} ${line.height}`}
        preserveAspectRatio="none" aria-hidden="true" data-ui-contract="hero-rush-v2-accurate-attack-line">
        <BattleLink key={combat.attacker.cardId + ":" + (combat.target?.kind === "character" ? combat.target.cardId : combat.target?.zone)}
          locked from={{ x:line.x1, y:line.y1 }} to={{ x:line.x2, y:line.y2 }}
          color={combat.attacker.seat === selfSeat ? "#ff395a" : "#548dff"}/>
      </svg>}
    </div>
  );
}
