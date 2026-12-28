import { ThinkingTime } from "./ThinkingTime";
import type { SessionClock } from "../../battle-v2/onlineBattleV2Session";
import { useLocale } from "../../i18n/locale";
import { useCardText } from "../../i18n/cardText";
import { battleLabel, moveRestrictionText } from "../../i18n/battle";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { BattleBaseLocationV2, BattleViewV2, CardDatabase, FieldZoneV2, PlayerIndex, PlayerViewV2, VisibleCardV2 } from "@hero-rush/game-core";
import type { GameCommandV2Message } from "@hero-rush/protocol";
import CardDetailSidebar from "../CardDetailSidebar";
import ActionPanelV2 from "./ActionPanelV2";
import BattlePanelV2 from "./BattlePanelV2";
import EffectPresentationV2 from "./EffectPresentationV2";
import ArenaFeedback, { SoundToggle } from "./ArenaFeedback";
import { MusicToggle } from "../../features/music/Music";
import { useBattleFeedback } from "../../hooks/useBattleFeedback";
import GameResultOverlayV2 from "./GameResultOverlayV2";
import MulliganPanelV2 from "./MulliganPanelV2";
import PlayerBoardV2, { CardActionMenu, type CardEmphasisV2 } from "./PlayerBoardV2";
import "./formation.css";
import { ThemeToggle } from "../../design/theme";
import "../../design/arena.css";
import { effectDestinations, toggleEffectSelection, visibleCards, zoneEffectActions } from "../../features/battle/presentation/decisionPresentationV2";
import { companionChoices, unavailableHint } from "../../features/battle/presentation/selectionFeedbackV2";
import { allowBoardMotion } from "../../features/battle/presentation/battleMotion";
import { formatBattleLog } from "../../features/battle/presentation/battleLogV2";

const STAGE_WIDTH = 1440;
const STAGE_HEIGHT = 900;
const MOBILE_STAGE_WIDTH = 510;
const DETAIL_INSET_CSS_VAR = "--hero-rush-v2-detail-inset";

interface BattleScreenV2Props {
  view: BattleViewV2;
  db: CardDatabase;
  submitting?: boolean;
  omniscient?: boolean;
  guide?: (selected: ReadonlySet<string>) => { cards: string[]; content: React.ReactNode } | null;
  orientationSeat?: PlayerIndex;
  events?: readonly unknown[];
  onSubmitMulligan: (cardIds: string[]) => void;
  onSubmitGameCommand: (command: GameCommandV2Message) => void;
  onReturnToLobby?: () => void;
  resultActions?: React.ReactNode;
  clock?: SessionClock | null;
}

function flowLabel(kind: BattleViewV2["flow"]["kind"]): string {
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

function PlayerScore({ player, side, active, timer }: { timer?: React.ReactNode; player: PlayerViewV2; side: "self" | "opponent"; active: boolean }) {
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

function CombatSummary({ combat, view }: { combat: NonNullable<BattleViewV2["combat"]>; view: BattleViewV2 }) {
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

const fieldZones: FieldZoneV2[] = ["vanguard", "flankLeft", "flankRight", "rear"];

function CombatOverlayV2({ view, selfSeat }: { view: BattleViewV2; selfSeat: PlayerIndex }) {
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

type PhaseRailStepV2 = {
  label: string;
  role?: "phase" | "reminder";
};

function PhaseRailV2({ view, steps, selfSeat }: { view: BattleViewV2; steps: readonly PhaseRailStepV2[]; selfSeat: PlayerIndex }) {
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


export default function BattleScreenV2({ view, db, submitting = false, omniscient = false, guide, orientationSeat, events = [], onSubmitMulligan, onSubmitGameCommand, onReturnToLobby, resultActions, clock }: BattleScreenV2Props) {
  const { locale, t } = useLocale();
  const cardText = useCardText();
  const viewportRef = useRef<HTMLDivElement>(null);
  const motion = allowBoardMotion(useBattleFeedback().motion);
  const [scale, setScale] = useState(1);
  const [wideWidth, setWideWidth] = useState(STAGE_WIDTH);
  const [compactViewport, setCompactViewport] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [summonPlacementCardId, setSummonPlacementCardId] = useState<string | null>(null);
  const [baseChoiceCardId, setBaseChoiceCardId] = useState<string | null>(null);
  const [baseChoiceMinimized, setBaseChoiceMinimized] = useState(false);
  const [battleLayout, setBattleLayout] = useState<Record<FieldZoneV2, string | null>>(() => Object.fromEntries(fieldZones.map((zone) => [zone, view.players[view.viewer].field[zone][0]?.instanceId ?? null])) as Record<FieldZoneV2, string | null>);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [logOpen, setLogOpen] = useState(false);
  const [detailOpen, setDetailOpen] = useState(false);
  const focusCard = (card: VisibleCardV2) => { setLogOpen(false); setFocusedId(card.instanceId); };
  const visible = useMemo(() => visibleCards(view), [view.players]);
  const focusedCard = focusedId ? visible.find(card => card.instanceId === focusedId) : undefined;
  const decisionId = view.pendingDecision?.id;
  const cardByDefinitionId = useMemo(() => new Map(db.cards.map((card) => [card.id, card])), [db]);
  const actor = view.viewer;
  const bottomSeat = orientationSeat ?? actor;
  const topSeat: PlayerIndex = bottomSeat === 0 ? 1 : 0;
  const focusedDefinition = focusedCard ? cardByDefinitionId.get(focusedCard.definitionId) : undefined;
  const eventLines = useMemo(
    () => formatBattleLog(events, view, visible, cardByDefinitionId, cardText, { locale, t }),
    [events, view, visible, cardByDefinitionId, cardText, locale, t],
  );
  const attackAction = view.legalActions.find((action) => action.type === "DECLARE_ATTACK");
  const legalSourceIds = useMemo(() => new Set(view.legalActions.flatMap((action) => {
    if (action.type === "DEPLOY_BASE" || action.type === "SUMMON_CHARACTER" || action.type === "MOVE_BATTLE_BASE") return [action.cardId];
    if (action.type === "ACTIVATE_EFFECT") return [action.sourceCardId];
    if (action.type === "ACTIVATE_KEYWORD") return [action.sourceCardId];
    return [];
  })), [view.legalActions]);
  const attackTargetCardIds = useMemo(() => new Set(attackAction?.targets.flatMap((target) => target.kind === "character" ? [target.cardId] : []) ?? []), [attackAction]);
  const selectable = useMemo(() => {
    if (view.pendingDecision?.kind === "MULLIGAN") return new Set<string>();
    if (view.pendingDecision) return new Set(view.pendingDecision.choices);
    if (view.flow.kind === "BATTLE_ADJUST" && view.activePlayer === actor) return new Set(Object.values(view.players[actor].field).flat().map((card) => card.instanceId));
    if (view.flow.kind === "BATTLE_FLANK_CHOICE" && view.activePlayer === actor) return new Set(view.flow.choices.flatMap((zone) => view.players[actor].field[zone].map((card) => card.instanceId)));
    return new Set([...legalSourceIds, ...attackTargetCardIds]);
  }, [actor, attackTargetCardIds, legalSourceIds, view.activePlayer, view.flow.kind, view.pendingDecision, view.players]);
  const suggestion = useMemo(() => guide?.(selected) ?? null, [guide, selected]);
  const inlineGuide = view.pendingDecision ? null : suggestion?.content;
  const responsePriority = view.flow.kind === "BATTLE_RESPONSE" || view.flow.kind === "TURN_RESPONSE" ? view.flow.priority : null;
  const cardEmphasis = useMemo(() => {
    const emphasis = new Map<string, CardEmphasisV2>();
    for (const id of suggestion?.cards ?? []) {
      if (selectable.has(id) && !selected.has(id)) emphasis.set(id, "guide");
    }
    if (view.flow.kind === "BATTLE_ADJUST" && view.activePlayer === actor) {
      for (const card of Object.values(view.players[actor].field).flat()) emphasis.set(card.instanceId, "adjustable");
    }
    if (view.combat?.attacker.cardId) emphasis.set(view.combat.attacker.cardId, "attacker");
    if (view.combat?.target?.kind === "character") emphasis.set(view.combat.target.cardId, "battle-target");
    if (view.flow.kind === "BATTLE_FLANK_CHOICE" && view.activePlayer === actor) {
      for (const zone of view.flow.choices) for (const card of view.players[actor].field[zone]) emphasis.set(card.instanceId, "attacker");
    }
    if (view.pendingDecision?.kind === "EFFECT_TARGETS") {
      const targets = companionChoices(view, selected) ?? view.pendingDecision.choices;
      for (const id of targets) emphasis.set(id, "effect-target");
    } else if (view.pendingDecision?.kind === "SUMMON_PAYMENT") {
      for (const card of view.decisionCards) {
        if (selectable.has(card.instanceId) && card.paymentValue !== undefined)
          emphasis.set(card.instanceId, { paymentValue: card.paymentValue });
      }
    } else if (!view.pendingDecision) {
      for (const id of attackTargetCardIds) emphasis.set(id, "battle-target");
      if (responsePriority === actor) {
        for (const id of legalSourceIds) if (emphasis.get(id) !== "guide") emphasis.set(id, "response");
      }
    }
    return emphasis;
  }, [actor, view, selected, selectable, suggestion, responsePriority, legalSourceIds, attackTargetCardIds]);
  const focusedHint = focusedCard && (moveRestrictionText(focusedCard, t)
    ?? (!omniscient && unavailableHint(view, focusedCard.instanceId, selectable, t)));
  const adjustingBattleLayout = !view.pendingDecision && view.flow.kind === "BATTLE_ADJUST" && view.activePlayer === actor;

  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const update = () => {
      const { width, height } = (viewport.parentElement ?? viewport).getBoundingClientRect();
      const compact = width < 1024 || height < 610;
      const nextScale = compact
        ? Math.max(0.62, Math.min(1.14, width / MOBILE_STAGE_WIDTH, (height - 96) / STAGE_HEIGHT))
        : Math.min(width / STAGE_WIDTH, height / STAGE_HEIGHT);
      const fittedWidth = compact ? STAGE_WIDTH : Math.min(1800, width / nextScale);
      const stageLeft = compact ? 8 : Math.max(0, (width - fittedWidth * nextScale) / 2);
      const detailRight = stageLeft + 252 * nextScale;
      setWideWidth(fittedWidth);
      setCompactViewport(compact);
      setScale(nextScale);
      document.documentElement.style.setProperty(DETAIL_INSET_CSS_VAR, compact ? "0px" : `${Math.round(detailRight)}px`);
    };
    const observer = new ResizeObserver(update);
    observer.observe(viewport.parentElement ?? viewport);
    update();
    return () => {
      observer.disconnect();
      document.documentElement.style.removeProperty(DETAIL_INSET_CSS_VAR);
    };
  }, []);

  const anchorHand = compactViewport && view.flow.kind === "ACTION" && actor === bottomSeat;
  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const left = compactViewport ? (viewport.scrollWidth - viewport.clientWidth) / 2 : 0;
    const maxScroll = () => Math.max(0, viewport.scrollHeight - viewport.clientHeight);
    let previousBottom = maxScroll();
    viewport.scrollTo({ top: anchorHand ? previousBottom : 0, left });
    if (window.scrollX !== 0 || window.scrollY !== 0) window.scrollTo({ top: 0, left: 0 });
    if (!anchorHand) return;
    // A wrapping toolbar or device rotation can hide the entire bottom hand.
    // Follow the bottom only when the player hasn't scrolled up to inspect the board.
    const observer = new ResizeObserver(() => {
      const bottom = maxScroll();
      if (viewport.scrollTop >= previousBottom - 1) viewport.scrollTop = bottom;
      previousBottom = bottom;
    });
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [compactViewport, scale, view.matchId, anchorHand]);

  useEffect(() => {
    setSelected(new Set());
    setSummonPlacementCardId(null);
    setBaseChoiceCardId(null);
  }, [decisionId, view.revision]);
  useEffect(() => { setFocusedId(null); setDetailOpen(false); }, [decisionId, view.matchId]);
  useEffect(() => setBaseChoiceMinimized(false), [baseChoiceCardId]);
  useEffect(() => {
    if (!adjustingBattleLayout) return;
    setBattleLayout(Object.fromEntries(fieldZones.map((zone) => [zone, view.players[actor].field[zone][0]?.instanceId ?? null])) as Record<FieldZoneV2, string | null>);
  }, [actor, adjustingBattleLayout, view.revision]);
  const closeDetail = () => {
    setFocusedId(null);
    setDetailOpen(false);
  };
  useEffect(() => {
    if (!focusedCard) {
      setFocusedId(null);
      setDetailOpen(false);
      return;
    }
    const dismiss = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeDetail();
    };
    window.addEventListener("keydown", dismiss);
    return () => window.removeEventListener("keydown", dismiss);
  }, [focusedCard]);

  const toggleSelection = (instanceId: string) => {
    if (submitting) return;
    if (!view.pendingDecision) {
      const deselecting = selected.has(instanceId);
      setSelected(deselecting ? new Set() : new Set([instanceId]));
      const directSummon = view.legalActions.some(action =>
        action.type === "SUMMON_CHARACTER" && action.cardId === instanceId && !action.requiresPayment);
      setSummonPlacementCardId(!deselecting && directSummon ? instanceId : null);
      setBaseChoiceCardId(null);
      return;
    }
    setSummonPlacementCardId(null);
    setSelected((current) => {
      if (view.pendingDecision?.kind === "EFFECT_TARGETS") return toggleEffectSelection(view, current, instanceId);
      const next = new Set(current);
      if (!next.delete(instanceId) && next.size < (view.pendingDecision?.max ?? 1)) next.add(instanceId);
      return next;
    });
  };

  const toggleCard = (instanceId: string) => {
    if (!selectable.has(instanceId) || submitting) return;
    // Effect target selection always owns the card click. This keeps a legal
    // field/base target from being intercepted by attack, response or card
    // action handlers that may still be present in the surrounding flow.
    if (view.pendingDecision?.kind === "EFFECT_TARGETS" && view.pendingDecision.choices.includes(instanceId)) {
      toggleSelection(instanceId);
      return;
    }
    const directResponse = responsePriority === actor && view.players[actor].hand.some((card) => card.instanceId === instanceId)
      ? view.legalActions.find((action) => action.type === "ACTIVATE_EFFECT" && action.sourceCardId === instanceId)
      : undefined;
    if (!compactViewport && directResponse?.type === "ACTIVATE_EFFECT" && directResponse.effectIds.length === 1) {
      onSubmitGameCommand({ type: "ACTIVATE_EFFECT", sourceCardId: instanceId, effectId: directResponse.effectIds[0] });
      return;
    }
    if (view.flow.kind === "BATTLE_FLANK_CHOICE" && view.activePlayer === actor) {
      const zone = view.flow.choices.find((choice) => view.players[actor].field[choice].some((card) => card.instanceId === instanceId));
      if (zone) onSubmitGameCommand({ type: "CHOOSE_FLANK_ATTACKER", zone });
      return;
    }
    if (adjustingBattleLayout) {
      const first = selected.size === 1 ? [...selected][0] : null;
      if (!first || first === instanceId) {
        setSelected(first === instanceId ? new Set() : new Set([instanceId]));
        return;
      }
      const firstZone = fieldZones.find((zone) => battleLayout[zone] === first);
      const secondZone = fieldZones.find((zone) => battleLayout[zone] === instanceId);
      if (firstZone && secondZone) {
        setBattleLayout((current) => ({ ...current, [firstZone]: current[secondZone], [secondZone]: current[firstZone] }));
      }
      setSelected(new Set());
      return;
    }
    const directTarget = attackAction?.targets.find((target) => target.kind === "character" && target.cardId === instanceId);
    if (directTarget && attackAction) {
      onSubmitGameCommand({ type: "DECLARE_ATTACK", attackerId: attackAction.attackerId, target: directTarget });
      return;
    }
    toggleSelection(instanceId);
  };

  const selectedId = !view.pendingDecision && selected.size === 1 ? [...selected][0] : null;
  const selectedSummon = (selectedId ? view.legalActions.find((action) => action.type === "SUMMON_CHARACTER" && action.cardId === selectedId) : undefined) as Extract<BattleViewV2["legalActions"][number], { type: "SUMMON_CHARACTER" }> | undefined;
  const selectedDeploy = (selectedId ? view.legalActions.find((action) => action.type === "DEPLOY_BASE" && action.cardId === selectedId) : undefined) as Extract<BattleViewV2["legalActions"][number], { type: "DEPLOY_BASE" }> | undefined;
  const selectedMove = (selectedId ? view.legalActions.find((action) => action.type === "MOVE_BATTLE_BASE" && action.cardId === selectedId) : undefined) as Extract<BattleViewV2["legalActions"][number], { type: "MOVE_BATTLE_BASE" }> | undefined;
  const selectedEffect = (selectedId ? view.legalActions.find((action) => action.type === "ACTIVATE_EFFECT" && action.sourceCardId === selectedId) : undefined) as Extract<BattleViewV2["legalActions"][number], { type: "ACTIVATE_EFFECT" }> | undefined;
  const activeSummon = selectedSummon && !selectedSummon.requiresPayment && selectedSummon.cardId === summonPlacementCardId ? selectedSummon : undefined;
  const pendingSummonDestinationChoices = view.pendingDecision?.kind === "SUMMON_DESTINATION"
    ? view.pendingDecision.choices.map((choice) => choice.replace(/^zone:/, "") as BattleBaseLocationV2)
    : [];
  const effectTargetableDestinations = effectDestinations(view, selected);
  const targetableDestinations = new Set<BattleBaseLocationV2>([
    ...(activeSummon?.destinations ?? []),
    ...(selectedMove?.destinations ?? []),
    ...(selectedDeploy ? ["base" as const] : []),
    ...effectTargetableDestinations,
    ...pendingSummonDestinationChoices,
    ...(adjustingBattleLayout && selectedId ? fieldZones : []),
  ]);
  const targetableBreachZones = new Set<FieldZoneV2>(attackAction?.targets.flatMap((target) => target.kind === "breach" ? [target.zone] : []) ?? []);
  const displayedSelection = new Set(selected);
  if (attackAction) displayedSelection.add(attackAction.attackerId);
  const canShowSelectedCardActions = view.flow.kind === "ACTION" || responsePriority === actor;
  const zoneActions = useMemo(() => zoneEffectActions(view, submitting, onSubmitGameCommand), [view, submitting, onSubmitGameCommand]);
  const cardActions = canShowSelectedCardActions && selectedId && (selectedDeploy || selectedSummon || selectedEffect) ? {
    cardId: selectedId,
    canDeploy: Boolean(selectedDeploy),
    canSummon: Boolean(selectedSummon),
    effectIds: selectedEffect?.effectIds ?? [],
    effectLabel: responsePriority === actor ? "应对·起动" : "起动效果",
    onDeploy: () => onSubmitGameCommand({ type: "DEPLOY_BASE", cardId: selectedId }),
    onSummon: () => selectedSummon?.requiresPayment
      ? onSubmitGameCommand({ type: "SUMMON_CHARACTER", cardId: selectedId })
      : setSummonPlacementCardId(selectedId),
    onActivateEffect: (effectId: string) => onSubmitGameCommand({ type: "ACTIVATE_EFFECT", sourceCardId: selectedId, effectId }),
  } : undefined;
  const submitDestination = (destination: BattleBaseLocationV2) => {
    if (submitting) return;
    const effectChoice = `zone:${destination}`;
    if (adjustingBattleLayout && destination !== "base" && selectedId) {
      const sourceZone = fieldZones.find((zone) => battleLayout[zone] === selectedId);
      if (!sourceZone || sourceZone === destination) {
        setSelected(new Set());
        return;
      }
      setBattleLayout((current) => ({
        ...current,
        [sourceZone]: current[destination],
        [destination]: selectedId,
      }));
      setSelected(new Set());
    }
    else if (view.pendingDecision?.kind === "SUMMON_DESTINATION" && view.pendingDecision.choices.includes(effectChoice)) {
      onSubmitGameCommand({ type: "ANSWER_DECISION", decisionId: view.pendingDecision.id, cardIds: [effectChoice] });
    }
    else if (view.pendingDecision?.kind === "EFFECT_TARGETS" && view.pendingDecision.choices.includes(effectChoice) && view.pendingDecision.choiceKind === "field_location") {
      onSubmitGameCommand({ type: "ANSWER_DECISION", decisionId: view.pendingDecision.id, cardIds: [effectChoice] });
    }
    else if (view.pendingDecision?.kind === "EFFECT_TARGETS" && view.pendingDecision.choices.includes(effectChoice)) toggleSelection(effectChoice);
    else if (destination === "base" && activeSummon && selectedDeploy) setBaseChoiceCardId(activeSummon.cardId);
    else if (activeSummon) onSubmitGameCommand({ type: "SUMMON_CHARACTER", cardId: activeSummon.cardId, destination });
    else if (destination === "base" && selectedDeploy && selectedId) onSubmitGameCommand({ type: "DEPLOY_BASE", cardId: selectedId });
    else if (selectedMove) onSubmitGameCommand({ type: "MOVE_BATTLE_BASE", cardId: selectedMove.cardId, from: selectedMove.from, destination });
  };
  const submitBreach = (zone: FieldZoneV2) => {
    if (attackAction?.targets.some((target) => target.kind === "breach" && target.zone === zone)) {
      onSubmitGameCommand({ type: "DECLARE_ATTACK", attackerId: attackAction.attackerId, target: { kind: "breach", zone } });
    }
  };

  const boardPlayers: [PlayerViewV2, PlayerViewV2] = (() => {
    if (!adjustingBattleLayout) return view.players;
    const cards = new Map(Object.values(view.players[actor].field).flat().map((card) => [card.instanceId, card]));
    const adjustedPlayer: PlayerViewV2 = {
      ...view.players[actor],
      field: Object.fromEntries(fieldZones.map((zone) => {
        const card = battleLayout[zone] ? cards.get(battleLayout[zone]!) : undefined;
        return [zone, card ? [card] : []];
      })) as PlayerViewV2["field"],
    };
    return actor === 0 ? [adjustedPlayer, view.players[1]] : [view.players[0], adjustedPlayer];
  })();
  const layoutConfirmControl = adjustingBattleLayout ? (
    <button
      type="button"
      onClick={(event) => {
        event.stopPropagation();
        setSelected(new Set());
        onSubmitGameCommand({ type: "SUBMIT_BATTLE_LAYOUT", layout: battleLayout });
      }}
      disabled={submitting}
      className="whitespace-nowrap rounded-md border-0 bg-violet-600 px-3 py-2 text-[10px] font-black text-white shadow-[0_5px_15px_rgba(91,33,182,.38)] transition hover:bg-violet-500 disabled:cursor-wait disabled:opacity-55"
      data-ui-contract="hero-rush-v2-confirm-layout"
    >{submitting ? t("Confirming…", "确认中…", "กำลังยืนยัน…") : t("Confirm", "确认布局", "ยืนยัน")}</button>
  ) : undefined;

  const phaseSteps: readonly PhaseRailStepV2[] = [
    { label: "回合开始" },
    { label: "抽卡" },
    { label: "行动" },
    { label: "调整", role: "reminder" },
    { label: "战斗" },
    { label: "应对" },
    { label: "回合结束" },
  ];
  const log = (
    <ol className="hra-feed min-h-0 flex-1 divide-y divide-slate-100 overflow-y-auto px-4 text-[13px] leading-5 text-slate-600 scrollbar-thin">
      {eventLines.length ? eventLines.map((line, index) => (
        <li key={`${line}-${index}`} className="py-3 first:font-semibold first:text-slate-900">{line}</li>
      )) : <li className="py-3">{t("Waiting for a move", "等待对局操作", "กำลังรอการเล่น")}</li>}
    </ol>
  );
  const actions = (<>
    {cardActions && <CardActionMenu cardId={cardActions.cardId} actions={cardActions} />}
    {view.flow.kind === "ACTION" && !(compactViewport && cardActions) && (
      <div className={compactViewport ? "flex min-w-[148px] items-center gap-1" : "mx-3 flex items-center gap-1 border-t border-slate-100 py-1"} data-ui-contract="hero-rush-v2-action-info-lane">
        <ActionCounter kind="summon" used={view.actionUsage.summonsUsed} limit={view.actionUsage.summonLimit} />
        <span className="h-5 w-px bg-slate-200" />
        <ActionCounter kind="deploy" used={view.actionUsage.baseDeploymentsUsed} limit={view.actionUsage.baseDeploymentLimit} />
      </div>
    )}
    <ActionPanelV2 view={view} narrow={compactViewport} cardByDefinitionId={cardByDefinitionId} selectedCardIds={selected} onToggleCard={toggleCard} onClear={() => { setSelected(new Set()); setSummonPlacementCardId(null); }} onSubmit={onSubmitGameCommand} />
  </>);
  const stageWidth = compactViewport ? MOBILE_STAGE_WIDTH : wideWidth;
  return (
    <div data-arena-motion={motion ? "on" : "off"} className="hra-match relative flex h-full min-h-0 flex-col bg-white text-slate-900">
      {compactViewport && <div className="hra-match-bar flex min-h-12 shrink-0 items-center gap-2 pl-2 pr-36 text-xs font-bold">
        <button type="button" className="flex min-h-10 items-center gap-1" aria-label={battleLabel("对局记录", t)} onClick={() => setLogOpen(!logOpen)}>
          <svg aria-hidden="true" className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 10a9 9 0 1 1 1 7M3 4v6h6m3-4v7l4 2"/></svg>
          {view.turnNumber}
        </button>
        <span className={`min-w-0 truncate ${view.activePlayer === bottomSeat ? "text-red-700" : "text-blue-700"}`}>{battleLabel(flowLabel(view.flow.kind), t)}</span>
        {clock && <div className="grid shrink-0 gap-0.5 text-[11px]">
          <ThinkingTime clock={clock} seat={topSeat} />
          <ThinkingTime clock={clock} seat={bottomSeat} />
        </div>}
        <span className="whitespace-nowrap tabular-nums"><b className="text-blue-700">{view.players[topSeat].timeline.length}</b> / <b className="text-red-700">{view.players[bottomSeat].timeline.length}</b></span>
      </div>}
      {compactViewport && inlineGuide}
      {compactViewport && logOpen && <aside className="hra-match-log absolute inset-y-0 left-0 z-[84] flex w-[min(300px,80vw)] flex-col bg-white shadow-xl">
        <div className="flex items-center px-3">
          <button type="button" className="flex min-h-12 flex-1 items-center gap-2 font-semibold" onClick={() => setLogOpen(false)}><span>×</span>{battleLabel("对局记录", t)}</button>
          <SoundToggle />
          <MusicToggle />
          <ThemeToggle />
        </div>
        <PlayerScore player={view.players[topSeat]} timer={clock && <ThinkingTime clock={clock} seat={topSeat} />} side="opponent" active={topSeat === view.activePlayer} />
        <PlayerScore player={view.players[bottomSeat]} timer={clock && <ThinkingTime clock={clock} seat={bottomSeat} />} side="self" active={bottomSeat === view.activePlayer} />
        {log}
      </aside>}
      <div ref={viewportRef} className={`relative min-h-0 flex-1 bg-slate-100 ${compactViewport ? "flex overflow-auto overscroll-contain" : "overflow-hidden"}`} data-ui-contract="hero-rush-v2-fit-viewport">
      <div className={compactViewport ? "relative m-auto shrink-0 overflow-clip" : "absolute left-1/2 top-1/2"} style={{ width: stageWidth * scale, height: STAGE_HEIGHT * scale, transform: compactViewport ? undefined : "translate(-50%, -50%)" }}>
      <div style={{ width: stageWidth, height: STAGE_HEIGHT, transform: `scale(${scale})`, transformOrigin: "top left" }} data-ui-contract="hero-rush-v2-1440x900-stage">
        <div className={compactViewport ? "grid h-full" : "grid h-full grid-cols-[252px_minmax(0,1fr)_244px]"}>
          {!compactViewport && <aside className="hra-match-log flex min-h-0 flex-col bg-white" data-ui-contract="hero-rush-v2-card-detail-reserved-column">
            <header className="flex items-center gap-1 px-2 py-3 text-sm font-black italic tracking-tight">
              <img src="/hra.svg" alt="HeroRushArena" width="83" height="36" />
              <SoundToggle />
              <MusicToggle />
              <ThemeToggle />
            </header>
            <h2 className="flex items-center gap-2 border-y border-slate-100 px-4 py-3 text-sm font-bold">
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="size-4 text-slate-500"><path d="M3 10a9 9 0 1 1 1 7M3 4v6h6m3-4v7l4 2"/></svg>
              {battleLabel("对局记录", t)}
            </h2>
            {log}
            <p className="px-4 py-4 text-xs leading-5 text-slate-500">{t("Point to a card for details.", "悬停或点选卡牌查看详情", "แตะหรือชี้การ์ดเพื่อดูรายละเอียด")}</p>
          </aside>}
          <main data-wide-arena={!compactViewport || undefined} className="hra-pitch relative grid min-h-0 grid-rows-2 gap-1 overflow-visible" data-ui-contract="hero-rush-v2-battlefield">
            <PlayerBoardV2 narrow={compactViewport} player={boardPlayers[topSeat]} db={db} playerSeat={topSeat} viewerOwnsBoard={omniscient || topSeat === actor} perspective="opponent" activeTurn={topSeat === view.activePlayer} cardByDefinitionId={cardByDefinitionId} attachments={view.attachments} selectedCardIds={displayedSelection} selectableCardIds={selectable} cardEmphasis={cardEmphasis} onCardClick={toggleCard} onCardFocus={focusCard} targetableDestinations={topSeat === actor ? targetableDestinations : undefined} targetableBreachZones={topSeat !== actor ? targetableBreachZones : undefined} onZoneClick={submitDestination} onBreachClick={submitBreach} zoneActions={topSeat === actor ? zoneActions : undefined} voidLeftControl={!compactViewport && topSeat === actor ? layoutConfirmControl : undefined} />
            <PlayerBoardV2 narrow={compactViewport} player={boardPlayers[bottomSeat]} db={db} playerSeat={bottomSeat} viewerOwnsBoard={omniscient || bottomSeat === actor} perspective="self" activeTurn={bottomSeat === view.activePlayer} cardByDefinitionId={cardByDefinitionId} attachments={view.attachments} selectedCardIds={displayedSelection} selectableCardIds={selectable} cardEmphasis={cardEmphasis} onCardClick={toggleCard} onCardFocus={focusCard} targetableDestinations={bottomSeat === actor ? targetableDestinations : undefined} targetableBreachZones={bottomSeat !== actor ? targetableBreachZones : undefined} onZoneClick={submitDestination} onBreachClick={submitBreach} zoneActions={bottomSeat === actor ? zoneActions : undefined} voidLeftControl={!compactViewport && bottomSeat === actor ? layoutConfirmControl : undefined} />
            <div className="pointer-events-none absolute inset-x-0 top-1/2 z-20 h-[2px] -translate-y-1/2 bg-gradient-to-b from-blue-500/75 to-red-500/75" data-ui-contract="hero-rush-v2-battle-divider" />
            <CombatOverlayV2 view={view} selfSeat={bottomSeat} />
            <ArenaFeedback view={view} events={events} neutral={omniscient} bottomSeat={bottomSeat} motion={motion} />
          </main>
          {!compactViewport && <aside className="relative flex min-h-0 flex-col bg-white pt-14" data-ui-contract="hero-rush-v2-match-controls">
            <PlayerScore player={view.players[topSeat]} timer={clock && <ThinkingTime clock={clock} seat={topSeat} />} side="opponent" active={topSeat === view.activePlayer} />
            <div className="mx-4 h-px bg-slate-100" />
            <PlayerScore player={view.players[bottomSeat]} timer={clock && <ThinkingTime clock={clock} seat={bottomSeat} />} side="self" active={bottomSeat === view.activePlayer} />
            <div className="relative border-t border-slate-100">
              <EffectPresentationV2 key={view.matchId} events={events} db={db} />
            </div>
            <PhaseRailV2 view={view} steps={phaseSteps} selfSeat={bottomSeat} />
            {inlineGuide}
            <BattlePanelV2 view={view} />
            {view.combat?.target && <CombatSummary combat={view.combat} view={view} />}
            {!view.combat && responsePriority !== null && <p className="px-3 py-2 text-sm font-semibold text-amber-800" data-ui-contract="hero-rush-v2-priority">{t("Priority", "优先权", "สิทธิ์เล่น")} · {view.players[responsePriority].name}</p>}
            {view.pendingDecision?.kind === "EFFECT_TARGETS" && view.pendingDecision.choiceKind !== "field_location" && view.decisionCards.length > 0 && <p className="px-3 py-2 text-[13px] font-semibold text-cyan-800" data-ui-contract="hero-rush-v2-effect-targets">{t("Choose a target", "选择目标", "เลือกเป้าหมาย")} · {selected.size}/{view.pendingDecision.max}</p>}
            {actions}
          </aside>}
        </div>
      </div>
      </div>
      </div>
      {compactViewport && (
        <div className="relative flex shrink-0 flex-wrap items-center justify-around gap-x-1 bg-white px-1" data-ui-contract="hero-rush-v2-mobile-controls">
          <div className="absolute inset-x-0 top-0 -translate-y-[140px]">
            <EffectPresentationV2 key={view.matchId} events={events} db={db} />
          </div>
          {adjustingBattleLayout && layoutConfirmControl}
          <BattlePanelV2 view={view} />
          {view.combat?.target && <CombatSummary combat={view.combat} view={view} />}
          {actions}
        </div>
      )}

      <MulliganPanelV2 guide={suggestion?.content} view={view} cardByDefinitionId={cardByDefinitionId} selectedCardIds={selected} submitting={submitting} onToggle={toggleSelection} onCardFocus={focusCard} onShowDetail={compactViewport && focusedDefinition ? () => setDetailOpen(true) : undefined} onClear={() => setSelected(new Set())} onSubmit={onSubmitMulligan} />
      {focusedDefinition && compactViewport && !detailOpen && view.pendingDecision?.kind !== "MULLIGAN" && createPortal(
        <button type="button" className="fixed left-1 top-[calc(50%-18px)] z-[126] min-h-9 rounded-md bg-slate-900 px-2 text-xs font-bold text-white shadow" onClick={() => setDetailOpen(true)}>
          {t("Card details", "查看卡牌", "ดูการ์ด")}
        </button>, document.body,
      )}
      {focusedDefinition && (!compactViewport || detailOpen) && createPortal(
        <aside className="fixed inset-y-0 left-0 z-[128] flex flex-col overflow-hidden bg-white text-slate-900 shadow-[5px_0_20px_rgba(30,41,59,.08)]"
          style={{ width: compactViewport ? "min(88vw, 340px)" : `var(${DETAIL_INSET_CSS_VAR}, 252px)`, maxWidth: 420 }}
          data-ui-contract="hero-rush-v2-floating-card-detail">
          <button type="button" aria-keyshortcuts="Escape" onClick={closeDetail}
            className="flex min-h-10 items-center justify-between px-3 text-[13px] font-semibold text-slate-600 hover:bg-slate-50">
            <span>{compactViewport ? t("Close", "关闭", "ปิด") : t("Match log", "对局记录", "บันทึกเกม")}</span>
            <span aria-hidden="true" className="text-xl">×</span>
          </button>
          {focusedHint && <p role="status" className="shrink-0 bg-amber-50 px-3 py-2 text-sm font-bold text-amber-800">
            {focusedHint}
          </p>}
          <CardDetailSidebar key={focusedId} card={focusedDefinition} db={db} compact showAddButton={false}
            effectiveStats={focusedCard ? { level: focusedCard.effectiveLevel, power: focusedCard.effectivePower, range: focusedCard.effectiveRange } : null} />
        </aside>, document.body,
      )}
      {baseChoiceCardId && baseChoiceMinimized && createPortal(<button type="button" onClick={() => setBaseChoiceMinimized(false)} className="fixed bottom-5 right-5 z-[120] rounded-full border border-amber-200 bg-slate-900 px-4 py-2 text-xs font-bold text-white shadow-2xl" data-ui-contract="hero-rush-v2-restore-decision">{t("Resume base action", "恢复：选择基地操作", "กลับไปเลือกการเล่นฐาน")}</button>, document.body)}
      {baseChoiceCardId && !baseChoiceMinimized && createPortal(
        <div className="hra-match-modal fixed inset-0 z-[106] grid place-items-center bg-slate-950/35 py-5 pr-5" style={{ paddingLeft: `calc(var(${DETAIL_INSET_CSS_VAR}, 232px) + 16px)` }} role="dialog" aria-modal="true" aria-label={t("Choose base action", "选择基地操作", "เลือกคำสั่งฐาน")} onMouseDown={(event) => { if (event.currentTarget === event.target) setBaseChoiceCardId(null); }}>
          <section className="w-full max-w-sm rounded-xl bg-white p-4 text-slate-900 shadow-xl">
            <div className="flex items-center justify-between gap-3"><strong className="text-lg">{t("Choose base action", "选择基地操作", "เลือกคำสั่งฐาน")}</strong><button type="button" onClick={() => setBaseChoiceMinimized(true)} className="px-2 py-1 text-sm text-slate-600">{t("Minimize", "最小化", "ย่อ")}</button></div>
            <p className="mt-1 text-[13px] leading-5 text-slate-600">{t("Call this card to your base or deploy it face down.", "这张手牌既可以号召到基地区，也可以背面进行基地部署。", "เรียกการ์ดใบนี้ลงฐานหรือวางคว่ำที่ฐาน")}</p>
            <div className="mt-4 grid gap-2">
              <button type="button" onClick={() => { setBaseChoiceCardId(null); onSubmitGameCommand({ type: "SUMMON_CHARACTER", cardId: baseChoiceCardId, destination: "base" }); }} className="rounded-lg bg-[#d73723] px-4 py-2.5 text-sm font-bold">{t("Call to base", "号召到基地区", "เรียกลงฐาน")}</button>
              <button type="button" onClick={() => { setBaseChoiceCardId(null); onSubmitGameCommand({ type: "DEPLOY_BASE", cardId: baseChoiceCardId }); }} className="rounded-lg bg-slate-100 px-4 py-2.5 text-sm font-bold text-stone-950">{t("Deploy face down", "基地部署", "วางคว่ำที่ฐาน")}</button>
              <button type="button" onClick={() => setBaseChoiceCardId(null)} className="rounded-lg px-4 py-2 text-sm text-slate-600">{t("Cancel", "取消", "ยกเลิก")}</button>
            </div>
          </section>
        </div>,
        document.body,
      )}
      <GameResultOverlayV2 key={`${view.matchId}:${view.status}`} view={view} events={events} omniscient={omniscient} onReturnToLobby={onReturnToLobby} resultActions={resultActions} />
    </div>
  );
}
