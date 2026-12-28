import CardDetailSidebar from "../CardDetailSidebar";
import ActionPanelV2 from "./ActionPanelV2";
import BattlePanelV2 from "./BattlePanelV2";
import EffectPresentationV2 from "./EffectPresentationV2";
import ArenaFeedback, { SoundToggle } from "./ArenaFeedback";
import GameResultOverlayV2 from "./GameResultOverlayV2";
import MulliganPanelV2 from "./MulliganPanelV2";
import PlayerBoardV2 from "./PlayerBoardV2";
import "./formation.css";
import "../../design/arena.css";
import BaseChoiceV2 from "./BaseChoiceV2";
import { ThinkingTime } from "./ThinkingTime";
import type { SessionClock } from "../../battle-v2/onlineBattleV2Session";
import { useLocale } from "../../i18n/locale";
import { useCardText } from "../../i18n/cardText";
import { battleLabel, moveRestrictionText } from "../../i18n/battle";
import { useEffect, useLayoutEffect, useMemo, useState } from "react";
import { useBattleOverlay } from "./BattleOverlayV2";
import { createPortal } from "react-dom";
import type { BattleBaseLocationV2, BattleViewV2, CardDatabase, FieldZoneV2, PlayerIndex, VisibleCardV2 } from "@hero-rush/game-core";
import type { GameCommandV2Message } from "@hero-rush/protocol";
import { MusicToggle } from "../../features/music/Music";
import { useBattleFeedback } from "../../hooks/useBattleFeedback";
import { ThemeToggle } from "../../design/theme";
import { currentFormation, fieldZones, previewFormation, swapFormation } from "../../features/battle/presentation/formationV2";
import { cardPlacement } from "../../features/battle/presentation/cardPlacementV2";
import { boardInteraction } from "../../features/battle/presentation/boardInteractionV2";
import { canSendDecision, decisionDraftKey } from "../../features/battle/presentation/decisionBindingV2";
import { decisionDestinations, destinationIntent, toggleEffectSelection, visibleCards, zoneEffectActions } from "../../features/battle/presentation/decisionPresentationV2";
import { companionChoices, unavailableHint } from "../../features/battle/presentation/selectionFeedbackV2";
import { allowBoardMotion } from "../../features/battle/presentation/battleMotion";
import { formatBattleLog } from "../../features/battle/presentation/battleLogV2";
import { type PhaseRailStepV2, ActionCounter, PhaseRailV2, PlayerScore, flowLabel } from "./BattleStatusV2";
import { CombatSummary, CombatOverlayV2 } from "./BattleCombatV2";
import { useBattleViewport, STAGE_HEIGHT, DETAIL_INSET_CSS_VAR } from "./useBattleViewport";
import { CardActionMenu, type CardEmphasisV2 } from "./BattleCardV2";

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

export default function BattleScreenV2({ view, db, submitting = false, omniscient = false, guide, orientationSeat, events = [], onSubmitMulligan, onSubmitGameCommand, onReturnToLobby, resultActions, clock }: BattleScreenV2Props) {
  const { locale, t } = useLocale();
  const cardText = useCardText();
  const motion = allowBoardMotion(useBattleFeedback().motion);
  const [inlineHost, setInlineHost] = useState<HTMLDivElement | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [summonPlacementCardId, setSummonPlacementCardId] = useState<string | null>(null);
  const [baseChoiceCardId, setBaseChoiceCardId] = useState<string | null>(null);
  const [battleLayout, setBattleLayout] = useState(() => currentFormation(view));
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [logOpen, setLogOpen] = useState(false);
  const [detailOpen, setDetailOpen] = useState(false);
  const focusCard = (card: VisibleCardV2) => { setLogOpen(false); setFocusedId(card.instanceId); };
  const visible = useMemo(() => visibleCards(view), [view.players]);
  const focusedCard = focusedId ? visible.find(card => card.instanceId === focusedId) : undefined;
  const decisionId = view.pendingDecision?.id;
  const draftKey = useMemo(() => decisionDraftKey(view), [view]);
  const submitPanelCommand = (command: GameCommandV2Message) => {
    if (view.pendingDecision || "decisionId" in command) {
      if (!canSendDecision(view, command, submitting)) return;
    } else if (submitting) return;
    onSubmitGameCommand(command);
  };
  const submitMulligan = (cardIds: string[]) => {
    if (canSendDecision(view, { type: "SUBMIT_MULLIGAN", cardIds }, submitting)) onSubmitMulligan(cardIds);
  };
  const cardByDefinitionId = useMemo(() => new Map(db.cards.map((card) => [card.id, card])), [db]);
  const actor = view.viewer;
  const bottomSeat = orientationSeat ?? actor;
  const topSeat: PlayerIndex = bottomSeat === 0 ? 1 : 0;
  const focusedDefinition = focusedCard ? cardByDefinitionId.get(focusedCard.definitionId) : undefined;
  const eventLines = useMemo(
    () => formatBattleLog(events, view, visible, cardByDefinitionId, cardText, { locale, t }),
    [events, view, visible, cardByDefinitionId, cardText, locale, t],
  );
  const interaction = useMemo(() => boardInteraction(view), [view]);
  const { selectable, attackAction, attackTargetCardIds, legalSourceIds, adjustingBattleLayout, responsePriority } = interaction;
  const suggestion = useMemo(() => guide?.(selected) ?? null, [guide, selected]);
  const inlineGuide = view.pendingDecision ? null : suggestion?.content;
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

  const { viewportRef, compactViewport, scale, stageWidth } = useBattleViewport(view.matchId, view.flow.kind === "ACTION" && actor === bottomSeat);

  useLayoutEffect(() => {
    setSelected(new Set());
    setSummonPlacementCardId(null);
    setBaseChoiceCardId(null);
  }, [draftKey]);
  useEffect(() => { setFocusedId(null); setDetailOpen(false); }, [decisionId, view.matchId, actor]);
  useLayoutEffect(() => {
    if (!adjustingBattleLayout) return;
    setBattleLayout(currentFormation(view));
  }, [actor, adjustingBattleLayout, draftKey]);
  const closeDetail = () => {
    setFocusedId(null);
    setDetailOpen(false);
  };
  useEffect(() => { if (!focusedCard) closeDetail(); }, [focusedCard]);
  const detailRef = useBattleOverlay<HTMLElement>(compactViewport ? "detail" : "preview",
    !!focusedDefinition && (!compactViewport || detailOpen), closeDetail, compactViewport);
  const logRef = useBattleOverlay<HTMLElement>("log", compactViewport && logOpen, () => setLogOpen(false), false);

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
    if (submitting) return;
    const intent = interaction.click(instanceId, compactViewport);
    if (!intent) return;
    if (intent === "adjust") {
      const first = selected.size === 1 ? [...selected][0] : null;
      if (!first || first === instanceId) {
        setSelected(first === instanceId ? new Set() : new Set([instanceId]));
        return;
      }
      const destination = fieldZones.find(zone => battleLayout[zone] === instanceId);
      if (destination) setBattleLayout(current => swapFormation(current, first, destination));
      setSelected(new Set());
      return;
    }
    if (intent === "select") toggleSelection(instanceId);
    else onSubmitGameCommand(intent);
  };

  const selectedId = !view.pendingDecision && selected.size === 1 ? [...selected][0] : null;
  const placement = cardPlacement(view, selectedId, summonPlacementCardId);
  const { summon: selectedSummon, deploy: selectedDeploy, effect: selectedEffect } = placement;
  const baseChoice = baseChoiceCardId && baseChoiceCardId === selectedId ? placement.resolve("base") : null;
  const hasBaseChoice = !!baseChoice && "call" in baseChoice;
  useLayoutEffect(() => {
    if (!hasBaseChoice) setBaseChoiceCardId(null);
  }, [hasBaseChoice]);
  const targetableDestinations = new Set<BattleBaseLocationV2>([
    ...placement.destinations,
    ...decisionDestinations(view, selected),
    ...(adjustingBattleLayout && selectedId ? fieldZones : []),
  ]);
  const targetableBreachZones = new Set<FieldZoneV2>(attackAction?.targets.flatMap((target) => target.kind === "breach" ? [target.zone] : []) ?? []);
  const displayedSelection = new Set(selected);
  if (attackAction) displayedSelection.add(attackAction.attackerId);
  const canShowSelectedCardActions = view.flow.kind === "ACTION" || responsePriority === actor;
  const zoneActions = useMemo(() => zoneEffectActions(view, submitting, onSubmitGameCommand), [view, submitting, onSubmitGameCommand]);
  const cardActions = !submitting && canShowSelectedCardActions && selectedId && (selectedDeploy || selectedSummon || selectedEffect) ? {
    cardId: selectedId,
    canDeploy: Boolean(selectedDeploy),
    canSummon: Boolean(selectedSummon),
    effectIds: selectedEffect?.effectIds ?? [],
    effectLabel: responsePriority === actor ? "应对·起动" : "起动效果",
    onDeploy: () => submitPanelCommand({ type: "DEPLOY_BASE", cardId: selectedId }),
    onSummon: () => selectedSummon?.requiresPayment
      ? submitPanelCommand({ type: "SUMMON_CHARACTER", cardId: selectedId })
      : setSummonPlacementCardId(selectedId),
    onActivateEffect: (effectId: string) => submitPanelCommand({ type: "ACTIVATE_EFFECT", sourceCardId: selectedId, effectId }),
  } : undefined;
  const submitDestination = (destination: BattleBaseLocationV2) => {
    if (submitting) return;
    if (view.pendingDecision) {
      const intent = destinationIntent(view, selected, destination);
      if (intent?.type === "TOGGLE_CHOICE") toggleSelection(intent.choice);
      else if (intent) submitPanelCommand(intent);
      return;
    }
    if (adjustingBattleLayout && destination !== "base" && selectedId) {
      setBattleLayout(current => swapFormation(current, selectedId, destination));
      setSelected(new Set());
      return;
    }
    const intent = placement.resolve(destination);
    if (intent && "call" in intent) setBaseChoiceCardId(selectedId);
    else if (intent) submitPanelCommand(intent);
  };
  const submitBreach = (zone: FieldZoneV2) => {
    const command = interaction.breach(zone);
    if (command && !submitting) onSubmitGameCommand(command);
  };

  const boardPlayers = useMemo(() => adjustingBattleLayout ? previewFormation(view, battleLayout) : view.players,
    [view, adjustingBattleLayout, battleLayout]);
  const layoutConfirmControl = adjustingBattleLayout ? (
    <button
      type="button"
      onClick={(event) => {
        event.stopPropagation();
        setSelected(new Set());
        submitPanelCommand({ type: "SUBMIT_BATTLE_LAYOUT", layout: battleLayout });
      }}
      disabled={submitting}
      className="whitespace-nowrap rounded-md border-0 bg-violet-600 px-3 py-2 text-[10px] font-black text-white shadow-[0_5px_15px_rgba(91,33,182,.38)] transition hover:bg-violet-500 disabled:cursor-wait disabled:opacity-55"
      data-ui-contract="hero-rush-v2-confirm-layout"
    >{submitting ? t("Confirming…", "确认中…", "กำลังยืนยัน…") : t("Confirm", "确认布局", "ยืนยัน")}</button>
  ) : undefined;

  function renderBoard(seat: PlayerIndex, perspective: "opponent" | "self") {
    return (
      <PlayerBoardV2
        key={JSON.stringify([view.matchId, actor, seat])}
        narrow={compactViewport}
        player={boardPlayers[seat]}
        db={db}
        playerSeat={seat}
        viewerOwnsBoard={omniscient || seat === actor}
        perspective={perspective}
        activeTurn={seat === view.activePlayer}
        cardByDefinitionId={cardByDefinitionId}
        attachments={view.attachments}
        selectedCardIds={displayedSelection}
        selectableCardIds={selectable}
        cardEmphasis={cardEmphasis}
        onCardClick={toggleCard}
        onCardFocus={focusCard}
        targetableDestinations={seat === actor ? targetableDestinations : undefined}
        targetableBreachZones={seat !== actor ? targetableBreachZones : undefined}
        onZoneClick={submitDestination}
        onBreachClick={submitBreach}
        zoneActions={seat === actor ? zoneActions : undefined}
        voidLeftControl={!compactViewport && seat === actor ? layoutConfirmControl : undefined}
      />
    );
  }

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
    <div ref={setInlineHost} className="contents" />
  </>);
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
      {compactViewport && logOpen && <aside ref={logRef} className="hra-match-log absolute inset-y-0 left-0 z-[84] flex w-[min(300px,80vw)] flex-col bg-white shadow-xl">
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
            {renderBoard(topSeat, "opponent")}
            {renderBoard(bottomSeat, "self")}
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

      <ActionPanelV2 inlineHost={inlineHost} view={view} key={"action:" + draftKey} narrow={compactViewport} cardByDefinitionId={cardByDefinitionId} selectedCardIds={selected} onToggleCard={toggleCard} onClear={() => { setSelected(new Set()); setSummonPlacementCardId(null); setBaseChoiceCardId(null); }} onSubmit={submitPanelCommand} />
      {view.pendingDecision?.kind === "MULLIGAN" && <MulliganPanelV2 key={"mulligan:" + draftKey} guide={suggestion?.content} view={view} cardByDefinitionId={cardByDefinitionId} selectedCardIds={selected} submitting={submitting} onToggle={toggleSelection} onCardFocus={focusCard} onShowDetail={compactViewport && focusedDefinition ? () => setDetailOpen(true) : undefined} onClear={() => setSelected(new Set())} onSubmit={submitMulligan} />}
      {focusedDefinition && compactViewport && !detailOpen && view.pendingDecision?.kind !== "MULLIGAN" && createPortal(
        <button type="button" className="fixed left-1 top-[calc(50%-18px)] z-[126] min-h-9 rounded-md bg-slate-900 px-2 text-xs font-bold text-white shadow" onClick={() => setDetailOpen(true)}>
          {t("Card details", "查看卡牌", "ดูการ์ด")}
        </button>, document.body,
      )}
      {focusedDefinition && (!compactViewport || detailOpen) && createPortal(
        <aside ref={detailRef} tabIndex={-1} role={compactViewport ? "dialog" : undefined} aria-modal={compactViewport || undefined} aria-label={t("Card details", "卡牌详情", "รายละเอียดการ์ด")} className="fixed inset-y-0 left-0 z-[128] flex flex-col overflow-hidden bg-white text-slate-900 shadow-[5px_0_20px_rgba(30,41,59,.08)]"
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
      {hasBaseChoice && <BaseChoiceV2 key={"base:" + draftKey}
        choice={baseChoice} submitting={submitting} onCancel={() => setBaseChoiceCardId(null)}
        onChoose={command => { setBaseChoiceCardId(null); submitPanelCommand(command); }} />}
      <GameResultOverlayV2 key={`${view.matchId}:${view.status}`} view={view} events={events} omniscient={omniscient} onReturnToLobby={onReturnToLobby} resultActions={resultActions} />
    </div>
  );
}
