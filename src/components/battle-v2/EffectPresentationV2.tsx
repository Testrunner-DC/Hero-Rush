import { useLocale } from "../../i18n/locale";
import { useCardText } from "../../i18n/cardText";
import { battleLabel } from "../../i18n/battle";
import { useEffect, useRef, useState } from "react";
import { type CardDatabase, type GameEventV2 } from "@hero-rush/game-core";
import LocalizedCardFace from "../LocalizedCardFace";
import { newBattleEvents } from "../../features/battle/presentation/newBattleEvents";

type EffectPresentedEventV2 = Extract<GameEventV2, { type: "EFFECT_PRESENTED" }>;

const activationLabels: Record<EffectPresentedEventV2["activation"], string> = {
  action: "起动效果",
  response: "应对起动",
  trigger: "触发效果",
};

function isEffectPresentedEvent(event: unknown): event is EffectPresentedEventV2 {
  return Boolean(event && typeof event === "object" && (event as { type?: unknown }).type === "EFFECT_PRESENTED");
}

export default function EffectPresentationV2({ events, db }: { events: readonly unknown[]; db: CardDatabase }) {
  const { locale, t } = useLocale();
  const cardText = useCardText();
  const cursorRef = useRef(events);
  const [queue, setQueue] = useState<EffectPresentedEventV2[]>([]);
  const [active, setActive] = useState<EffectPresentedEventV2 | null>(null);

  useEffect(() => {
    function dropHiddenEffects() {
      if (!document.hidden) return;
      setQueue([]);
      setActive(null);
    }
    document.addEventListener("visibilitychange", dropHiddenEffects);
    return () => document.removeEventListener("visibilitychange", dropHiddenEffects);
  }, []);

  useEffect(() => {
    const previous = cursorRef.current;
    cursorRef.current = events;
    if (document.hidden) return;
    const incoming = newBattleEvents(previous, events).filter(isEffectPresentedEvent);
    if (incoming.length > 0) setQueue(current => [...current, ...incoming].slice(-4));
  }, [events]);

  useEffect(() => {
    if (active || queue.length === 0 || document.hidden) return;
    setActive(queue[0]);
    setQueue((current) => current.slice(1));
  }, [active, queue]);

  const duration = queue.length ? 1200 : 3000;
  useEffect(() => {
    if (!active) return;
    const timer = window.setTimeout(() => setActive(null), duration);
    return () => window.clearTimeout(timer);
  }, [active, duration]);

  if (!active) return null;
  const card = db.cards.find((item) => item.id === active.definitionId);
  const display = card && cardText(card);
  const effectText = display?.effect.trim() || t("Resolving effect…", "卡牌效果正在处理。", "กำลังใช้เอฟเฟกต์…");

  return (
    <div
      key={`${active.sourceCardId}:${active.effectId}`}
      style={{ animationDuration: duration + "ms" }}
      data-activation={active.activation}
      className="hero-effect-presentation pointer-events-none absolute inset-x-1 top-1 z-10 overflow-hidden rounded-lg bg-slate-950/95 p-2 text-white shadow-lg"
      data-ui-contract="hero-rush-v2-effect-presentation"
      aria-live="polite"
    >
      <div className="flex gap-2">
        <div className="relative h-[74px] w-[53px] shrink-0 overflow-hidden rounded-[5px] bg-stone-800 shadow-lg">
          {card ? <LocalizedCardFace card={card} intent="board" className="h-full w-full object-contain" /> : <span className="grid h-full place-items-center px-1 text-center text-[11px] text-white/55">{t("Card", "效果卡牌", "การ์ด")}</span>}
          <span className="hero-effect-presentation-shine absolute inset-0" />
        </div>
        <div className="min-w-0 flex-1 py-0.5">
          <span className="hra-effect-tag text-[11px] font-black tracking-wide">{battleLabel(activationLabels[active.activation], t)}</span>
          <strong className="mt-0.5 block truncate text-[13px] text-white">{display?.name ?? t("Card effect", "卡牌效果", "เอฟเฟกต์การ์ด")}</strong>
          {locale === "zh" && <p className="mt-0.5 text-xs font-bold leading-4 text-amber-100">{active.effectLabel}</p>}
          <p className="mt-1 text-[11px] leading-4 text-white/65" style={{ display: "-webkit-box", WebkitLineClamp: 3, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{effectText}</p>
        </div>
      </div>
      <div style={{ animationDuration: duration + "ms" }} className="hero-effect-presentation-progress absolute inset-x-0 bottom-0 h-[2px]" />
    </div>
  );
}
