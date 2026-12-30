import { useEffect, useMemo, useRef, useState, type RefObject, type ReactNode } from "react";
import type { BattleViewV2, CardDatabase } from "@hero-rush/game-core";
import { useLocale } from "../../i18n/locale";
import { useCardText } from "../../i18n/cardText";
import { battleLabel } from "../../i18n/battle";
import LocalizedCardFace from "../LocalizedCardFace";
import { effectExcerpt } from "../../features/battle/presentation/effectExcerpt";
import { playEffectSound } from "../../features/battle/presentation/battleSound";
import { useBattleFeedback, useBattleMotion } from "../../hooks/useBattleFeedback";
import { effectOrigin, useEffectEntrance } from "./useEffectEntrance";
import { effectBeats, selectionOnly, presentationEvents, openPrints, pendingEffect, type EffectBeat } from "../../features/battle/presentation/effectHistory";
import { newBattleEvents } from "../../features/battle/presentation/newBattleEvents";
import { KEYWORD_LABELS } from "../../features/battle/presentation/cardStatus";
import "./effectTrace.css";

const activationLabels = { action: "起动效果", response: "应对·起动", trigger: "触发效果" };

// This queue is only a presentation cursor over events already received.
// Decisions are shown immediately, independently of animation or playback.
function useEffectPlayback(watching:boolean, events: readonly unknown[], view: BattleViewV2) {
  const cursor = useRef({ events, revision: view.revision });
  const [beats, setBeats] = useState<EffectBeat[]>([]);
  const waiting = useMemo(() => pendingEffect(view), [view]);
  const active = waiting ?? beats[0];
  const duration = beats.length > 8 ? 380 : beats.length > 1 ? 830 : 2200;
  const sequence = useRef(0);

  useEffect(() => {
    function hide() { if (document.hidden) setBeats([]); }
    document.addEventListener("visibilitychange", hide);
    return () => document.removeEventListener("visibilitychange", hide);
  }, []);

  useEffect(() => {
    const previous = cursor.current;
    cursor.current = { events, revision: view.revision };
    if (document.hidden || view.revision < previous.revision || view.status !== "playing" || !events.length) {
      setBeats(current => current.length ? [] : current);
      return;
    }
    const incoming = effectBeats(presentationEvents(newBattleEvents(previous.events, events), view, watching));
    if (!incoming.length) return;
    setBeats(current => {
      // Obsolete events already evicted from the rolling log must not extend
      // playback indefinitely, especially during a replay fast-forward.
      const next = [...current, ...incoming];
      return next.length > events.length ? next.slice(-events.length) : next;
    });
  }, [watching, events, view]);

  useEffect(() => {
    if (!active || waiting) return;
    const timer = window.setTimeout(() => {
      sequence.current++;
      setBeats(current => current[0] === active ? current.slice(1) : current);
    }, duration);
    return () => window.clearTimeout(timer);
  }, [active, duration, waiting]);

  return { active, duration, waiting: !!waiting, following: waiting ? [] : beats.slice(1), sequence: sequence.current };
}

function Playback({ children, pitch, origin, fast, compact }: {
  children: ReactNode; pitch: RefObject<HTMLElement>; origin?: string; fast: boolean; compact: boolean;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const { motion } = useBattleMotion();
  useEffectEntrance(panel, pitch, origin, motion, false, fast);
  return <div className="hra-playback" data-compact={compact || undefined}>
    <div ref={panel} className="hra-cast">{children}</div>
  </div>;
}

export default function EffectPresentationV2({ watching=false, events, db, view, hidden, pitch, compact = false }: {
  pitch: RefObject<HTMLElement>;
  events: readonly unknown[]; db: CardDatabase; view: BattleViewV2; compact?: boolean; hidden?: boolean; watching?:boolean;
}) {
  const { t } = useLocale();
  const cardText = useCardText();
  const { active, duration, waiting, following, sequence } = useEffectPlayback(watching, events, view);
  const { sound, volume } = useBattleFeedback();
  const heard = useRef<EffectBeat>();
  useEffect(() => {
    if (!active || waiting || heard.current === active) return;
    heard.current = active;
    if (sound) void playEffectSound(active.activation, volume);
  }, [active, waiting, sound, volume]);
  if (!active || hidden || (waiting && !watching && selectionOnly(view))) return null;

  const card = db.cards.find(item => item.id === active.definitionId);
  const display = card && cardText(card);
  const excerpt = effectExcerpt(display?.effect ?? "", active.effectId, t);
  const label = waiting
    ? active.activation === "trigger" ? t("Trigger · Choose", "触发 · 选择目标", "ทริกเกอร์ · เลือก") : t("Choose", "选择中", "กำลังเลือก")
    : battleLabel(activationLabels[active.activation], t);

  const result = active.results[0];
  const targetId = result && ("targetCardId" in result ? result.targetCardId
    : "cardId" in result ? result.cardId : "cardIds" in result ? result.cardIds[0] : null);
  const print = targetId && openPrints(view).get(targetId);
  const target = print && db.cards.find(item => item.id === print);
  const value = result?.type === "CARD_VALUE_CHANGED" ? battleLabel(result.valueType, t) + " " + (result.delta > 0 ? "+" : "") + result.delta
    : result?.type === "KEYWORD_GRANTED" ? "+ " + battleLabel(KEYWORD_LABELS[result.keyword], t)
    : result?.type === "TURN_CARDS_DRAWN" ? t("Draw", "抽卡", "จั่ว") + " ×" + result.count
    : result?.type === "BATTLE_BASE_MOVED" ? "→ " + battleLabel(result.destination, t)
    : result ? battleLabel(result.type, t) + " ×" + result.cardIds.length : "";

  const copy = <section className="hero-effect-presentation hra-fx-history hra-cast-copy"
    data-compact={compact || undefined} data-waiting={waiting || undefined}
    data-ui-contract="hero-rush-v2-effect-presentation" data-activation={active.activation}
    aria-live="polite" aria-atomic="true">
    <div className="hra-fx-lead">
      <span className="hra-effect-tag">{label}</span>
      <strong>{display?.name ?? t("Card effect", "卡牌效果", "เอฟเฟกต์การ์ด")}</strong>
      {following.length > 0 && <b>› {following.length}</b>}
    </div>
    {(!waiting || (!compact && active.activation === "trigger")) && excerpt && <p>{excerpt}</p>}
    {result && <div className="hra-fx-result">
      <span>{target ? cardText(target).name : t("Result", "结算", "ผล")}</span>
      <b>{value}{active.results.length > 1 && " · +" + (active.results.length - 1)}</b>
    </div>}
    {!waiting && <div key={duration} style={{ animationDuration: duration + "ms" }}
      className="hero-effect-presentation-progress absolute inset-x-0 bottom-0 h-[2px]" />}
  </section>;

  // Compact layouts keep the short cue so hand and field targets stay visible.
  // A field choice can keep the trigger on the side without intercepting clicks.
  if (waiting && (active.activation !== "trigger" || compact)) return copy;
  return <Playback key={waiting ? view.pendingDecision?.id : sequence} pitch={pitch} compact={compact} fast={duration < 900}
    origin={effectOrigin(view, active.sourceCardId)}>
    {card && <div className="hra-cast-face"><LocalizedCardFace card={card} intent="detail" loading="eager" /></div>}
    {copy}
  </Playback>;
}
