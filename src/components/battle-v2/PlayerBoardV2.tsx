import { useLocale } from "../../i18n/locale";
import { battleLabel, moveRestrictionText } from "../../i18n/battle";
import { useCardText } from "../../i18n/cardText";
import { useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { BattleBaseLocationV2, Card, CardDatabase, FieldZoneV2, OfficialKeywordV2, PlayerIndex, PlayerViewV2, VisibleCardV2 } from "@hero-rush/game-core";
import LocalizedCardFace from "../LocalizedCardFace";
import CompactCard from "../CompactCard";
import { FieldInk, Formation, PositionMark } from "./Formation";
import { useBattleCompactCards } from "../../hooks/useBattleCompactCards";
import { hiddenBaseChoices, type ZoneEffectAction } from "../../features/battle/presentation/decisionPresentationV2";

const MAIN_CARD_BACK_URL = "/assets/battle/card-back-main.png";
const RUSH_CARD_BACK_URL = "/assets/battle/card-back-rush.png";
const BATTLE_CARD_WIDTH = 64;
const ATTACHMENT_OFFSET = 18;
const KEYWORD_LABELS: Record<OfficialKeywordV2, string> = {
  counter: "应对",
  intercept: "拦截",
  combo: "连击",
  assault: "强袭",
  airRaid: "空袭",
  unique: "唯一", quickAttack: "速攻", onslaught: "猛袭",
};

export type CardEmphasisV2 = "attacker" | "battle-target" | "effect-target" | "adjustable" | "guide" | "response" | { paymentValue: number };

interface PlayerBoardV2Props {
  player: PlayerViewV2;
  db: CardDatabase;
  playerSeat: PlayerIndex;
  viewerOwnsBoard: boolean;
  perspective: "self" | "opponent";
  activeTurn: boolean;
  cardByDefinitionId: ReadonlyMap<string, Card>;
  attachments?: Readonly<Record<string, readonly string[]>>;
  selectedCardIds?: ReadonlySet<string>;
  selectableCardIds?: ReadonlySet<string>;
  cardEmphasis?: ReadonlyMap<string, CardEmphasisV2>;
  onCardClick?: (instanceId: string) => void;
  onCardFocus?: (card: VisibleCardV2) => void;
  targetableDestinations?: ReadonlySet<BattleBaseLocationV2>;
  targetableBreachZones?: ReadonlySet<FieldZoneV2>;
  onZoneClick?: (destination: BattleBaseLocationV2) => void;
  onBreachClick?: (zone: FieldZoneV2) => void;
  zoneActions?: ReadonlyMap<string, ZoneEffectAction>;
  voidLeftControl?: ReactNode;
  narrow?: boolean;
}

type CardActionsV2 = ZoneEffectAction & {
  canDeploy: boolean;
  canSummon: boolean;
  onDeploy: () => void;
  onSummon: () => void;
};

interface SharedCardProps {
  narrow: boolean;
  compactBattleCards: boolean;
  cardByDefinitionId: ReadonlyMap<string, Card>;
  selectedCardIds: ReadonlySet<string>;
  selectableCardIds: ReadonlySet<string>;
  cardEmphasis: ReadonlyMap<string, CardEmphasisV2>;
  onCardClick?: (instanceId: string) => void;
  onCardFocus?: (card: VisibleCardV2) => void;
  exhaustedCardIds: ReadonlySet<string>;
}

type EffectOnlyActions = ZoneEffectAction & { canDeploy?: false; canSummon?: false };

export function CardActionMenu({ cardId, actions }: { cardId: string; actions: CardActionsV2 | EffectOnlyActions }) {
  const { t } = useLocale();
  if (!actions || actions.cardId !== cardId) return null;
  if (!actions.canDeploy && !actions.canSummon && actions.effectIds.length === 0) return null;
  return (
    <div className="flex max-w-full flex-wrap justify-center gap-1 py-1 [&>button]:min-h-11 [&>button]:min-w-11"
      data-ui-contract="hero-rush-v2-card-actions">
      {actions.canDeploy && <button type="button" onClick={(event) => { event.stopPropagation(); actions.onDeploy(); }} className="whitespace-nowrap rounded bg-amber-300 px-3 py-2 text-xs font-bold text-stone-950">{t("Deploy", "基地部署", "วางฐาน")}</button>}
      {actions.canSummon && <button type="button" onClick={(event) => { event.stopPropagation(); actions.onSummon(); }} className="whitespace-nowrap rounded bg-cyan-600 px-3 py-2 text-xs font-bold text-white">{t("Call", "号召", "เรียก")}</button>}
      {actions.effectIds.map((effectId, index) => <button key={effectId} type="button" onClick={(event) => { event.stopPropagation(); actions.onActivateEffect(effectId); }} className="whitespace-nowrap rounded bg-emerald-600 px-3 py-2 text-xs font-bold text-white">{actions.effectIds.length === 1 ? battleLabel(actions.effectLabel ?? "起动效果", t) : `${battleLabel(actions.effectLabel ?? "效果", t)} ${index + 1}`}</button>)}
    </div>
  );
}

function CardTile({ card, definition, selected, selectable, emphasis: marker, onClick, onFocus, useShortFace = false, handEdge, preview = false, dimmed = false, exhausted = false }: {
  card: VisibleCardV2;
  definition?: Card;
  selected?: boolean;
  selectable?: boolean;
  emphasis?: CardEmphasisV2;
  onClick?: () => void;
  onFocus?: () => void;
  useShortFace?: boolean;
  handEdge?: "top" | "bottom";
  preview?: boolean;
  dimmed?: boolean;
  exhausted?: boolean;
}) {
  const { t } = useLocale();
  const cardText = useCardText();
  const emphasis = typeof marker === "object" ? "payment" : marker;
  const badge = typeof marker === "object" ? t(`Pay ${marker.paymentValue}`, `支付 ${marker.paymentValue}`, `จ่าย ${marker.paymentValue}`)
    : emphasis === "response" ? t("Counter", "应对", "โต้กลับ")
    : emphasis === "attacker" ? t("Attack", "攻击", "โจมตี")
    : emphasis === "battle-target" ? t("Target", "目标", "เป้าหมาย")
    : emphasis === "adjustable" ? t("Move", "调整", "ย้าย")
    : emphasis === "effect-target" ? t("Effect", "效果", "เอฟเฟกต์") : undefined;
  const emphasisClass = emphasis === "guide" ? "ring-[3px] ring-teal-500"
    : emphasis === "attacker"
    ? "ring-2 ring-amber-300 shadow-[0_0_18px_rgba(251,191,36,.8)]"
    : emphasis === "battle-target"
      ? "ring-2 ring-rose-400 shadow-[0_0_18px_rgba(244,63,94,.75)]"
      : emphasis === "effect-target"
        ? "ring-2 ring-cyan-300 shadow-[0_0_18px_rgba(34,211,238,.75)]"
        : emphasis === "adjustable"
          ? "ring-[3px] ring-violet-400 brightness-110 shadow-[0_0_22px_rgba(167,139,250,.95)]"
        : "";
  const statTone = (effective: number, original: number) => effective > original
    ? "border-emerald-300/70 bg-emerald-800 text-white"
    : effective < original
      ? "border-red-300/70 bg-red-800 text-white"
      : "border-white/45 bg-black/90 text-white";
  const showCharacterStats = definition?.card_type !== 2;
  const compact = useShortFace && definition?.card_type === 1;
  const name = definition ? cardText(definition).name : t("Card", "卡牌", "การ์ด");
  const keywords = card.gainedKeywords.map((keyword) => battleLabel(KEYWORD_LABELS[keyword], t));
  const restriction = moveRestrictionText(card, t);
  const badges = compact && keywords.length > 2 ? [keywords[0], `+${keywords.length - 1}`] : keywords;
  return (
    <button
      type="button"
      aria-disabled={!selectable}
      data-card-id={card.instanceId}
      data-emphasis={emphasis}
      aria-pressed={selectable ? selected : undefined}
      data-move-restriction={card.moveRestriction}
      title={restriction}
      aria-description={emphasis === "guide" ? t("Suggested move", "引导推荐", "ตัวเลือกแนะนำ") : restriction ?? badge}
      onClick={selectable ? onClick : undefined}
      onPointerDown={event => { if (event.pointerType === "touch") onFocus?.(); }}
      onMouseEnter={onFocus}
      onFocus={onFocus}
      className={`relative ${preview ? "w-full" : handEdge ? "w-[76px]" : compact ? "w-[86px]" : "w-[64px]"} shrink-0 overflow-visible rounded-[5px] border-0 bg-transparent p-0 shadow-md transition duration-150 ${exhausted ? "rotate-[10deg] brightness-[.7]" : dimmed ? "brightness-[.86] hover:brightness-100" : ""} ${emphasisClass} ${selected ? "z-30 ring-2 ring-red-500" : selectable ? "cursor-pointer hover:z-20 hover:shadow-lg" : "cursor-default"} ${preview ? "" : handEdge === "top" ? selected ? "translate-y-2" : "hover:translate-y-1" : selected ? "-translate-y-2" : "hover:-translate-y-1"}`}
      data-card-instance={card.instanceId}
      data-selected={selected || undefined}
      data-short={compact || undefined}
      data-exhausted={exhausted || undefined}
      aria-label={[`${name} · ${t("Power", "战力", "พลัง")} ${card.effectivePower} · ${t("Range", "射程", "ระยะ")} ${card.effectiveRange}`, ...keywords].join(" · ")}
    >
      <span data-card-face className={`relative block ${compact ? "aspect-[746/759]" : "aspect-[746/1041]"} w-full rounded-[5px] bg-stone-900 shadow-[0_0_0_1px_rgba(87,74,64,.35)]`}>
        {compact ? (
          <CompactCard card={definition} alt={name} intent="board"
            effectivePower={card.effectivePower} effectiveRange={card.effectiveRange} level={card.effectiveLevel} />
        ) : definition ? (
          <LocalizedCardFace card={definition} intent="board" className="h-full w-full rounded-[5px] object-contain" />
        ) : <span className="absolute inset-0 grid place-items-center rounded-[5px] px-1 text-[7px] text-white/65">{t("Card", "卡牌", "การ์ด")}</span>}
        {!compact && showCharacterStats && <>
          <span className={`absolute left-1 top-1 grid min-h-[18px] min-w-[20px] place-items-center rounded-[2px] border px-1 font-mono text-[12px] font-black leading-none shadow ${statTone(card.effectiveLevel, card.level)}`}>{card.effectiveLevel}</span>
          <span className={`absolute bottom-1 left-0.5 rounded-[2px] border px-1 py-0.5 font-mono text-[10px] font-black leading-none shadow ${statTone(card.effectivePower, card.power)}`}>{card.effectivePower}</span>
          <span className={`absolute bottom-1 right-0.5 rounded-[2px] border px-1 py-0.5 font-mono text-[10px] font-black leading-none shadow ${statTone(card.effectiveRange, card.range)}`}>R{card.effectiveRange}</span>
        </>}
        {showCharacterStats && badges.length > 0 && <span className={`absolute inset-x-1 ${compact ? "top-[20px]" : "top-[24px]"} z-20 flex flex-col items-start gap-0.5`} data-ui-contract="hero-rush-v2-gained-keywords">
          {badges.map((badge) => <span key={badge} className="max-w-full truncate rounded-[2px] border border-white/65 bg-violet-800/95 px-1 py-0.5 text-[7px] font-black leading-[8px] text-white shadow">{badge}</span>)}
        </span>}
      </span>
      {restriction && <span className="hra-move-reason" aria-hidden="true">{moveRestrictionText(card, t, true)}</span>}
      {badge && <span aria-hidden="true" className={`absolute right-0 top-0 rounded-bl px-1 py-0.5 text-[9px] font-black text-stone-950 ${emphasis === "attacker" ? "bg-amber-300" : emphasis === "battle-target" ? "bg-rose-300" : emphasis === "adjustable" ? "bg-violet-300" : "bg-cyan-300"}`}>{badge}</span>}
    </button>
  );
}

function CardWithAttachments({ card, attachmentIds, attachedById, base = false, ...common }: SharedCardProps & {
  card: VisibleCardV2;
  attachmentIds: readonly string[];
  attachedById: ReadonlyMap<string, VisibleCardV2>;
  base?: boolean;
}) {
  const useShortFace = common.compactBattleCards;
  const width = useShortFace && !base ? 86 : BATTLE_CARD_WIDTH;
  const height = useShortFace ? Math.ceil(width * 759 / 746) : 92;
  const attachedCards = attachmentIds.map((id) => attachedById.get(id)).filter((item): item is VisibleCardV2 => Boolean(item));
  return (
    <div className="relative shrink-0 overflow-visible" data-attachment-host={card.instanceId} data-ui-contract="hero-rush-v2-horizontal-attachments" style={{ width: `calc(var(--unit-width, ${width}px) + ${attachedCards.length * ATTACHMENT_OFFSET}px)`, height: `var(--unit-height, ${height}px)` }}>
      {attachedCards.map((attached, index) => <div key={attached.instanceId} className="absolute left-0 top-0" style={{ transform: `translateX(${(index + 1) * ATTACHMENT_OFFSET}px)`, zIndex: index + 1 }} data-attached-to={card.instanceId}><CardTile card={attached} definition={common.cardByDefinitionId.get(attached.definitionId)} selected={common.selectedCardIds.has(attached.instanceId)} selectable={common.selectableCardIds.has(attached.instanceId)} emphasis={common.cardEmphasis.get(attached.instanceId)} onClick={() => common.onCardClick?.(attached.instanceId)} onFocus={() => common.onCardFocus?.(attached)} useShortFace={useShortFace} exhausted={common.exhaustedCardIds.has(attached.instanceId)} /></div>)}
      <div className="absolute left-0 top-0 z-40"><CardTile card={card} definition={common.cardByDefinitionId.get(card.definitionId)} selected={common.selectedCardIds.has(card.instanceId)} selectable={common.selectableCardIds.has(card.instanceId)} emphasis={common.cardEmphasis.get(card.instanceId)} onClick={() => common.onCardClick?.(card.instanceId)} onFocus={() => common.onCardFocus?.(card)} useShortFace={useShortFace} exhausted={common.exhaustedCardIds.has(card.instanceId)} /></div>
    </div>
  );
}

function Zone({ zone, label, cards, attachments, attachedById, mirrored = false, className = "", destinationTargetable = false, breachTargetable = false, onZoneClick, onBreachClick, ...common }: SharedCardProps & {
  zone: FieldZoneV2;
  label: string;
  cards: VisibleCardV2[];
  attachments: Readonly<Record<string, readonly string[]>>;
  attachedById: ReadonlyMap<string, VisibleCardV2>;
  mirrored?: boolean;
  className?: string;
  destinationTargetable?: boolean;
  breachTargetable?: boolean;
  onZoneClick?: (destination: BattleBaseLocationV2) => void;
  onBreachClick?: (zone: FieldZoneV2) => void;
}) {
  const { t } = useLocale();
  const emptyTargetable = cards.length === 0 && (destinationTargetable || breachTargetable);
  const targetable = emptyTargetable || breachTargetable;
  const selectedDestination = common.selectedCardIds.has(`zone:${zone}`);
  const offeredDestination = destinationTargetable && common.selectableCardIds.has(`zone:${zone}`);
  return (
    <section data-zone={zone} aria-label={battleLabel(label, t)} className={`relative grid min-h-0 place-items-center overflow-visible ${className}`}>
      {offeredDestination && cards.length > 0 && (
        <button type="button" onClick={() => onZoneClick?.(zone)} aria-pressed={selectedDestination}
          aria-label={`${battleLabel(label, t)} · ${t("Destination", "合法落点", "จุดวาง")}`}
          className="absolute bottom-1 right-0 z-[70] min-h-9 rounded-md bg-amber-100 px-2 text-xs font-bold text-amber-900 ring-2 ring-amber-500 aria-pressed:bg-[#d73723] aria-pressed:text-white">
          {selectedDestination ? "✓" : t("Place", "放置", "วาง")}
        </button>
      )}
      {!cards.length && <div aria-hidden="true" data-slot={targetable ? "target" : "open"} className={`pointer-events-none absolute inset-y-0 grid w-[86px] place-items-center rounded-lg text-center text-[11px] font-semibold transition-colors ${targetable ? "bg-red-100 text-red-700 ring-2 ring-red-500" : "bg-slate-900/[.045] text-slate-500"}`}>
        {!targetable && <PositionMark zone={zone} />}
        <span className={targetable ? "absolute top-2" : ""}>{battleLabel(label, t)}</span>
      </div>}
       {cards.length ? <><div className="flex max-h-full max-w-full flex-wrap items-center justify-center gap-1">{cards.map((card) => <CardWithAttachments key={card.instanceId} card={card} attachmentIds={attachments[card.instanceId] ?? []} attachedById={attachedById} {...common} />)}</div>{breachTargetable && <button type="button" onClick={() => onBreachClick?.(zone)} className={`absolute right-1 z-40 rounded bg-sky-600 px-1.5 py-0.5 text-[10px] font-black text-white shadow ${mirrored ? "bottom-1" : "top-1"}`} aria-label={`${battleLabel(label, t)} · ${t("AIR STRIKE target", "空袭破绽目标", "เป้าโจมตีทางอากาศ")}`}>{t("AIR STRIKE", "空袭破绽", "โจมตีทางอากาศ")}</button>}</> : emptyTargetable ? (
        <button type="button" onClick={() => breachTargetable ? onBreachClick?.(zone) : onZoneClick?.(zone)}
          aria-pressed={offeredDestination ? selectedDestination : undefined}
          className="absolute inset-0 z-20 text-[13px] font-bold text-red-700"
          aria-label={`${battleLabel(label, t)} · ${breachTargetable ? t("Breach", "破绽目标", "ช่องว่าง") : t("Destination", "合法落点", "จุดวาง")}`}>
          {breachTargetable ? t("Hit breach", "攻击破绽", "โจมตีช่องว่าง") : selectedDestination ? "✓" : t("Place", "放置到这里", "วาง")}
        </button>
      ) : null}
    </section>
  );
}

function WideTimeline({ cards, cardByDefinitionId, onOpen }: {
  cards: VisibleCardV2[];
  cardByDefinitionId: ReadonlyMap<string, Card>;
  onOpen: () => void;
}) {
  const { t } = useLocale();
  const label = battleLabel("时间线", t);
  return <button type="button" className="hra-timeline" data-timeline-count={cards.length}
    aria-label={`${t("View", "查看", "ดู")} ${label} · ${cards.length}/9`} onClick={onOpen}>
    <span className="flex justify-between text-xs font-semibold">{label}<b>{cards.length}/9</b></span>
    <span className="hra-timeline-stack" aria-hidden="true">
      {cards.map((card, i) => {
        const definition = cardByDefinitionId.get(card.definitionId);
        return <span key={card.instanceId} data-timeline-index={i}>
          {definition && <LocalizedCardFace card={definition} intent="board" className="h-full w-full rounded object-contain" />}
        </span>;
      })}
    </span>
  </button>;
}

function TimelineZone({ cards, ...common }: SharedCardProps & { cards: VisibleCardV2[] }) {
  const { t } = useLocale();
  return (
    <section className="relative h-full min-h-0 overflow-visible bg-slate-900/[.035] p-1" data-ui-contract="hero-rush-v2-timeline-stack">
      <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600"><span>{t("Timeline", "时间线", "ไทม์ไลน์")}</span><b className="text-[13px] tabular-nums text-slate-800">{cards.length}</b></div>
      {cards.map((card, index) => <div key={card.instanceId} className="absolute left-1/2 origin-center overflow-visible" style={{ top: 30 + index * 18, transform: common.narrow ? "translateX(-50%) rotate(90deg) scale(.73)" : "translateX(-50%) rotate(90deg)", zIndex: index + 1 }} data-timeline-index={index}><CardTile card={card} definition={common.cardByDefinitionId.get(card.definitionId)} selected={common.selectedCardIds.has(card.instanceId)} selectable={common.selectableCardIds.has(card.instanceId)} emphasis={common.cardEmphasis.get(card.instanceId)} onClick={() => common.onCardClick?.(card.instanceId)} onFocus={() => common.onCardFocus?.(card)} /></div>)}
    </section>
  );
}

function InspectableZone({ label, cards, mirrored, cardByDefinitionId, onOpen, leftControl, zoneActions }: { label: string; cards: VisibleCardV2[]; mirrored: boolean; cardByDefinitionId: ReadonlyMap<string, Card>; onOpen: () => void; leftControl?: ReactNode; zoneActions?: PlayerBoardV2Props["zoneActions"] }) {
  const { t } = useLocale();
  const actionable = zoneActions?.size ? cards.find(card => zoneActions.has(card.instanceId)) : undefined;
  const hint = actionable ? battleLabel(zoneActions?.get(actionable.instanceId)?.effectLabel ?? "起动效果", t) : undefined;
  const lastCard = cards[cards.length - 1];
  const definition = lastCard ? cardByDefinitionId.get(lastCard.definitionId) : undefined;
  return (
    <div className="relative h-full min-h-0 w-full">
    <button type="button" onClick={onOpen}
      className={`relative flex h-full min-h-0 min-w-0 w-full items-center justify-center gap-1 rounded-lg text-left transition hover:bg-white/65 ${mirrored ? "flex-col-reverse" : "flex-col"} ${hint ? "ring-2 ring-emerald-600" : ""}`}
      aria-label={`${t("View", "查看", "ดู")} ${battleLabel(label, t)}`} aria-description={hint}>
      <div className="flex w-full items-center justify-between gap-0.5 px-0.5 text-[11px] font-semibold text-slate-600">
        <span>{battleLabel(label, t)}</span><b className="text-[13px] tabular-nums text-slate-800">{cards.length}</b>
      </div>
      {lastCard && definition ? <LocalizedCardFace card={definition} intent="board" className="aspect-[746/1041] w-full max-w-[74px] rounded-[5px] object-contain shadow-sm" />
        : <span aria-hidden="true" className="aspect-[746/1041] w-full max-w-[74px] rounded-md bg-slate-900/[.045]" />}
      {hint && <span className="absolute rounded bg-emerald-700 px-1 py-0.5 text-[11px] font-bold text-white">{hint}</span>}
    </button>
    {leftControl && <div className="absolute right-[calc(100%+8px)] top-0 z-[75]" data-ui-contract="hero-rush-v2-void-left-control">{leftControl}</div>}
    </div>
  );
}

export function ZoneContentsModal({ label, cards, common, onClose, zoneActions }: {
  label: string;
  cards: VisibleCardV2[];
  common: Pick<SharedCardProps, "cardByDefinitionId" | "onCardFocus">;
  onClose: () => void;
  zoneActions?: PlayerBoardV2Props["zoneActions"];
}) {
  const { t } = useLocale();
  const cardText = useCardText();
  const [selectedCardId, setSelectedCardId] = useState(cards[cards.length - 1]?.instanceId ?? "");
  const selectedCard = cards.find((card) => card.instanceId === selectedCardId) ?? cards[cards.length - 1];
  return createPortal(
    <div className="hra-match-modal fixed inset-0 z-[107] grid place-items-center bg-slate-950/35 py-4 pr-4" style={{ paddingLeft: "calc(var(--hero-rush-v2-detail-inset, 232px) + 16px)" }} role="dialog" aria-modal="true" aria-label={`${battleLabel(label, t)} · ${t("Card details", "卡牌明细", "รายละเอียดการ์ด")}`} onMouseDown={(event) => { if (event.currentTarget === event.target) onClose(); }}>
      <section className="max-h-[85dvh] w-full max-w-3xl overflow-y-auto rounded-xl bg-white p-4 text-slate-900 shadow-xl scrollbar-thin">
        <div className="flex items-center justify-between gap-4">
          <h2 className="text-lg font-bold">{battleLabel(label, t)} · {cards.length}</h2>
          <button type="button" onClick={onClose} className="rounded-md px-3 py-2 text-sm text-slate-600 hover:bg-slate-100">{t("Close", "关闭", "ปิด")}</button>
        </div>
        {cards.length ? <div className="mt-4 grid grid-cols-[repeat(auto-fill,minmax(96px,1fr))] gap-3">{cards.map(card => {
          const definition = common.cardByDefinitionId.get(card.definitionId);
          const actions = zoneActions?.get(card.instanceId);
          return (
            <article key={card.instanceId} className="flex min-w-0 flex-col items-center gap-1">
              <CardTile card={card} preview definition={definition} selected={card.instanceId === selectedCard?.instanceId} selectable
                onClick={() => { setSelectedCardId(card.instanceId); common.onCardFocus?.(card); }} onFocus={() => common.onCardFocus?.(card)} />
              <span className="w-full truncate text-center text-xs text-slate-600" title={definition ? cardText(definition).name : undefined}>{definition ? cardText(definition).name : t("Card", "卡牌", "การ์ด")}</span>
              {actions && <CardActionMenu cardId={card.instanceId} actions={{
                ...actions,
                onActivateEffect: effectId => { onClose(); actions.onActivateEffect(effectId); },
              }} />}
            </article>
          );
        })}</div> : <p className="my-8 text-center text-sm text-slate-500">{t("This zone is empty", "当前区域为空", "โซนนี้ว่าง")}</p>}
      </section>
    </div>,
    document.body,
  );
}

function DeckPile({ label, count, backUrl, mirrored = false }: { label: string; count: number; backUrl: string; mirrored?: boolean }) {
  const { t } = useLocale();
  return (
    <section className={`relative flex h-full min-h-0 items-center justify-center gap-1 ${mirrored ? "flex-col-reverse" : "flex-col"}`}>
      <div className="flex w-full items-center justify-between gap-0.5 px-0.5 text-[11px] font-semibold text-slate-600">
        <span>{battleLabel(label, t)}</span><b className="text-[13px] tabular-nums text-slate-800">{count}</b>
      </div>
      {count > 0 && <img src={backUrl} alt={`${battleLabel(label, t)} · ${t("Card back", "卡背", "หลังการ์ด")}`} className="aspect-[746/1041] w-full max-w-[74px] rounded-[5px] bg-stone-900 object-contain shadow-[1px_2px_0_#fff,2px_3px_0_#64748b,3px_5px_6px_#0f172a30]" />}
    </section>
  );
}

function KnownBaseResource({ card, ...common }: SharedCardProps & { card: VisibleCardV2 }) {
  const { t } = useLocale();
  const cardText = useCardText();
  const definition = common.cardByDefinitionId.get(card.definitionId);
  const compact = common.compactBattleCards && definition?.card_type === 1;
  const selected = common.selectedCardIds.has(card.instanceId);
  const selectable = common.selectableCardIds.has(card.instanceId);
  const marker = common.cardEmphasis.get(card.instanceId);
  const cost = typeof marker === "object" ? marker.paymentValue : 1;
  return (
    <button
      type="button"
      aria-disabled={!selectable}
      aria-label={`${definition ? cardText(definition).name : t("Card", "卡牌", "การ์ด")} · ${t(`Face-down base, call cost ${cost}`, `背面基地卡，号召费用 ${cost}`, `ฐานคว่ำ ค่าร่าย ${cost}`)}`}
      data-card-id={card.instanceId}
      aria-pressed={selectable ? selected : undefined}
      data-selected={selected || undefined}
      data-emphasis={typeof marker === "object" ? "payment" : marker}
      data-short={compact || undefined}
      data-ui-contract="hero-rush-v2-known-base-resource"
      onClick={selectable ? () => common.onCardClick?.(card.instanceId) : undefined}
      onPointerDown={event => { if (event.pointerType === "touch") common.onCardFocus?.(card); }}
      onMouseEnter={() => common.onCardFocus?.(card)}
      onFocus={() => common.onCardFocus?.(card)}
      className={`relative ${compact ? "aspect-[746/759]" : "aspect-[746/1041]"} w-[64px] shrink-0 overflow-visible rounded-[5px] border-0 bg-stone-900 p-0 brightness-[.7] transition ${selected ? "z-30 -translate-y-2 ring-2 ring-amber-400" : selectable ? "cursor-pointer hover:z-20 hover:-translate-y-1 hover:brightness-90" : "cursor-default"}`}
    >
      <span data-card-face className="block h-full w-full">
        {compact ? <CompactCard card={definition} alt={cardText(definition).name} intent="board" effectivePower={card.effectivePower} effectiveRange={card.effectiveRange} level={card.effectiveLevel} />
          : definition ? <LocalizedCardFace card={definition} intent="board" className="h-full w-full rounded-[5px] object-contain" /> : <span className="absolute inset-0 grid place-items-center rounded-[5px] px-1 text-[7px] text-white/65">{t("Card", "卡牌", "การ์ด")}</span>}
      </span>
      <span className={`pointer-events-none absolute inset-x-1 ${compact ? "top-1/2 -translate-y-1/2" : "bottom-1"} rounded-sm bg-black/75 py-0.5 text-center text-[8px] font-black text-white`}>{typeof marker === "object" ? t(`Pay ${cost}`, `支付 ${cost}`, `จ่าย ${cost}`) : t("Base · 1", "基地 · 1", "ฐาน · 1")}</span>
    </button>
  );
}

export function HiddenBaseChoiceButton({ position, selected, onSelect, compact = false }: {
  position: number; selected: boolean; onSelect: () => void; compact?: boolean;
}) {
  const { t } = useLocale();
  return (
    <button type="button" aria-pressed={selected} onClick={onSelect}
      aria-label={t(`Opponent’s face-down Base card ${position}`, `对方基地第 ${position} 张盖卡`, `การ์ดคว่ำในฐานฝ่ายตรงข้ามใบที่ ${position}`)}
      className={`relative aspect-[746/1041] shrink-0 rounded-[5px] bg-slate-900 p-0 ring-2 transition hover:brightness-110 focus-visible:outline-offset-4 ${compact ? "w-11" : "w-[64px]"} ${selected ? "-translate-y-1 ring-[#d73723]" : "ring-amber-400"}`}>
      <img src={MAIN_CARD_BACK_URL} alt="" className="pointer-events-none block h-full w-full select-none rounded-[5px] object-contain" draggable={false} />
      <span aria-hidden className={`absolute inset-x-0 bottom-1 mx-auto w-fit rounded px-1.5 text-xs font-bold leading-5 tabular-nums text-white ${selected ? "bg-[#d73723]" : "bg-slate-950/90"}`}>{selected && "✓ "}{position}</span>
    </button>
  );
}

function BaseZone({ player, viewerOwnsBoard, mirrored, attachments, attachedById, targetable, onZoneClick, ...common }: SharedCardProps & {
  player: PlayerViewV2;
  viewerOwnsBoard: boolean;
  mirrored: boolean;
  attachments: Readonly<Record<string, readonly string[]>>;
  attachedById: ReadonlyMap<string, VisibleCardV2>;
  targetable: boolean;
  onZoneClick?: (destination: BattleBaseLocationV2) => void;
}) {
  const { t } = useLocale();
  const selectedDestination = common.selectedCardIds.has("zone:base");
  const hasCardChoices = common.selectableCardIds.has("zone:base") && [...player.baseCards, ...player.baseCovered]
    .some(card => common.selectableCardIds.has(card.instanceId));
  const hidden = !viewerOwnsBoard && player.baseCoveredCount > 0 ? hiddenBaseChoices(common.selectableCardIds) : [];
  return (
    <section data-zone="base" data-compact={common.compactBattleCards || undefined} data-mirror-edge={mirrored ? "top" : "bottom"}
      className={`relative grid grid-cols-1 place-items-center overflow-visible border-y transition ${hasCardChoices ? "pl-12" : ""} ${mirrored ? "border-blue-900/10 bg-blue-900/[.035] text-blue-900/75" : "border-red-900/10 bg-red-900/[.035] text-red-900/75"}`}>
      <div className={`pointer-events-none absolute inset-x-2 z-30 flex items-center justify-between text-[11px] font-semibold ${common.narrow && player.baseCards.length + player.baseCoveredCount > 4 ? "sr-only" : ""} ${mirrored ? "bottom-1" : "top-1"}`}>
        <span>{t("Base", "基地区", "ฐาน")}</span><b className="tabular-nums">{player.baseCards.length + player.baseCoveredCount}/6</b>
      </div>
      {targetable && (
        <button type="button" onClick={() => onZoneClick?.("base")} aria-pressed={selectedDestination} data-separate-choice={hasCardChoices || undefined}
          className={`absolute z-[70] cursor-pointer rounded-md text-xs font-bold ring-2 ring-inset transition ${hasCardChoices
            ? "left-0 top-1/2 min-h-10 min-w-11 -translate-y-1/2 bg-amber-100 text-amber-900 hover:bg-amber-200"
            : "inset-0 bg-amber-400/15 hover:bg-amber-400/25"} ${selectedDestination ? "ring-red-600" : "ring-amber-500"}`}
          aria-label={t("Place in base", "点击基地区作为合法落点", "วางที่ฐาน")} data-ui-contract="hero-rush-v2-base-destination-hit-layer">
          {selectedDestination ? <span className="rounded-md bg-[#d73723] px-2 py-1 text-white">✓</span> :
            <span className={hasCardChoices ? "" : "sr-only"}>{t("Base", "基地", "ฐาน")}</span>}
        </button>
      )}
      <div className={`flex min-w-0 max-h-full max-w-full items-center justify-center gap-1 overflow-visible ${common.narrow ? hasCardChoices ? "scale-[.72]" : "scale-[.80]" : ""}`}>
        {player.baseCards.map((card) => <CardWithAttachments base key={card.instanceId} card={card} attachmentIds={attachments[card.instanceId] ?? []} attachedById={attachedById} {...common} />)}
        {viewerOwnsBoard ? player.baseCovered.map((card) => <KnownBaseResource key={card.instanceId} card={card} {...common} />) : Array.from({ length: player.baseCoveredCount }, (_, index) => {
          const choice = hidden.find(item => item.position === index + 1);
          return choice
            ? <HiddenBaseChoiceButton key={choice.id} position={choice.position} selected={common.selectedCardIds.has(choice.id)} onSelect={() => common.onCardClick?.(choice.id)} />
            : <img key={index} src={MAIN_CARD_BACK_URL} alt={t("Face-down base card", "背面向上的基地卡", "การ์ดฐานคว่ำ")} data-ui-contract="hero-rush-v2-hidden-base-resource" className="pointer-events-none aspect-[746/1041] w-[64px] shrink-0 select-none rounded-[5px] bg-stone-900 object-contain shadow-[0_5px_13px_rgba(40,25,18,.22)]" draggable={false} />;
        })}
      </div>
    </section>
  );
}

function fanTransform(index: number, count: number, mirrored: boolean, narrow: boolean): { transform: string; zIndex: number } {
  const middle = (count - 1) / 2;
  const offset = index - middle;
  const normalized = middle === 0 ? 0 : offset / middle;
  const spread = Math.min(narrow ? 80 : 68, (narrow ? 248 : 448) / Math.max(1, count - 1));
  const angle = normalized * Math.min(8, 2 + count * 0.55) * (mirrored ? -1 : 1);
  const depth = Math.pow(Math.abs(normalized), 1.55) * Math.min(7, 2 + count * 0.45);
  return { transform: `translateX(calc(-50% + ${offset * spread}px)) translateY(${mirrored ? -depth : depth}px) rotate(${angle}deg)`, zIndex: Math.round(40 - Math.abs(offset) * 2 + index * 0.01) };
}

function HandArea({ player, hidden, edge, ...common }: SharedCardProps & { player: PlayerViewV2; hidden: boolean; edge: "top" | "bottom" }) {
  const { t } = useLocale();
  const cardCount = hidden ? Math.min(player.handCount, 14) : player.hand.length;
  const mirrored = edge === "top";
  if (common.narrow && !hidden) {
    return (
      <section aria-label={battleLabel("手牌", t)} data-ui-contract="hero-rush-v2-touch-hand" data-hand-edge={edge}
        className="relative z-[80] flex h-[110px] min-w-0 snap-x snap-proximity items-center gap-1.5 overflow-x-auto overflow-y-hidden overscroll-x-contain px-1 scrollbar-thin">
        {player.hand.map(card => {
          const selectable = common.selectableCardIds.has(card.instanceId);
          return (
            <div key={card.instanceId} className="w-[72px] shrink-0 snap-start first:ml-auto last:mr-auto">
              <CardTile card={card} definition={common.cardByDefinitionId.get(card.definitionId)} preview useShortFace={common.compactBattleCards}
                selected={common.selectedCardIds.has(card.instanceId)} selectable={selectable} dimmed={!selectable}
                emphasis={common.cardEmphasis.get(card.instanceId)} onClick={() => common.onCardClick?.(card.instanceId)}
                onFocus={() => common.onCardFocus?.(card)} />
            </div>
          );
        })}
      </section>
    );
  }
  return (
    <section className="relative z-[80] h-[110px] shrink-0 overflow-visible" data-ui-contract="hero-rush-v2-hand-fan" data-hand-edge={edge} data-compact={common.compactBattleCards || undefined}>
      <div className={`absolute inset-x-0 h-[106px] overflow-visible ${mirrored ? "top-1" : "bottom-1"}`}>
        {Array.from({ length: cardCount }, (_, index) => {
          const placement = fanTransform(index, cardCount, mirrored, common.narrow);
          const card = hidden ? undefined : player.hand[index];
          const selected = !!card && common.selectedCardIds.has(card.instanceId);
          const selectable = !!card && common.selectableCardIds.has(card.instanceId);
          return (
            <div key={card?.instanceId ?? index}
              className={`absolute left-1/2 overflow-visible transition-transform ${card ? "hover:!z-[95] focus-within:!z-[95]" : ""} ${mirrored ? "top-0 origin-top" : "bottom-0 origin-bottom"}`}
              style={{ transform: placement.transform, zIndex: selected ? 90 : placement.zIndex }}>
              {card ? <>
                <CardTile card={card} handEdge={edge} useShortFace={common.compactBattleCards} definition={common.cardByDefinitionId.get(card.definitionId)}
                  selected={selected} selectable={selectable} dimmed={!selectable} emphasis={common.cardEmphasis.get(card.instanceId)}
                  onClick={() => common.onCardClick?.(card.instanceId)} onFocus={() => common.onCardFocus?.(card)} />
              </> : <img src={MAIN_CARD_BACK_URL} alt={t("Hidden card", "隐藏手牌", "การ์ดที่ซ่อน")} className="aspect-[746/1041] w-[76px] shrink-0 rounded-[5px] bg-stone-900 object-contain shadow-md" />}
            </div>
          );
        })}
      </div>
    </section>
  );
}

export default function PlayerBoardV2({ player, playerSeat, viewerOwnsBoard, perspective, activeTurn, cardByDefinitionId, attachments = {}, selectedCardIds = new Set(), selectableCardIds = new Set(), cardEmphasis = new Map(), onCardClick, onCardFocus, targetableDestinations = new Set(), targetableBreachZones = new Set(), onZoneClick, onBreachClick, zoneActions, voidLeftControl, narrow = false }: PlayerBoardV2Props) {
  const { t } = useLocale();
  const compactBattleCards = useBattleCompactCards();
  const common = { narrow, compactBattleCards, cardByDefinitionId, selectedCardIds, selectableCardIds, cardEmphasis, onCardClick, onCardFocus, exhaustedCardIds: new Set(player.exhaustedCardIds) };
  const [inspectedZone, setInspectedZone] = useState<"retreat" | "void" | "timeline" | null>(null);
  const attachedById = new Map(player.attached.map((card) => [card.instanceId, card]));
  const mirrored = perspective === "opponent";
  const hand = <HandArea player={player} hidden={!viewerOwnsBoard} edge={mirrored ? "top" : "bottom"} {...common} />;
  const fieldZones = (
    <div className="grid min-h-0 grid-cols-[repeat(3,minmax(0,160px))] grid-rows-4 justify-center gap-1" data-compact={compactBattleCards || undefined} data-ui-contract="hero-rush-v2-mirrored-field">
      {!narrow && <Formation field={player.field} mirrored={mirrored} />}
      <Zone zone="flankLeft" label="侧翼区" cards={player.field.flankLeft} attachments={attachments} attachedById={attachedById} mirrored={mirrored} className="col-start-1 row-start-2 row-span-2" destinationTargetable={targetableDestinations.has("flankLeft")} breachTargetable={targetableBreachZones.has("flankLeft")} onZoneClick={onZoneClick} onBreachClick={onBreachClick} {...common} />
      <Zone zone={mirrored ? "rear" : "vanguard"} label={mirrored ? "后卫区" : "先锋区"} cards={mirrored ? player.field.rear : player.field.vanguard} attachments={attachments} attachedById={attachedById} mirrored={mirrored} className="col-start-2 row-start-1 row-span-2" destinationTargetable={targetableDestinations.has(mirrored ? "rear" : "vanguard")} breachTargetable={targetableBreachZones.has(mirrored ? "rear" : "vanguard")} onZoneClick={onZoneClick} onBreachClick={onBreachClick} {...common} />
      <Zone zone="flankRight" label="侧翼区" cards={player.field.flankRight} attachments={attachments} attachedById={attachedById} mirrored={mirrored} className="col-start-3 row-start-2 row-span-2" destinationTargetable={targetableDestinations.has("flankRight")} breachTargetable={targetableBreachZones.has("flankRight")} onZoneClick={onZoneClick} onBreachClick={onBreachClick} {...common} />
      <Zone zone={mirrored ? "vanguard" : "rear"} label={mirrored ? "先锋区" : "后卫区"} cards={mirrored ? player.field.vanguard : player.field.rear} attachments={attachments} attachedById={attachedById} mirrored={mirrored} className="col-start-2 row-start-3 row-span-2" destinationTargetable={targetableDestinations.has(mirrored ? "vanguard" : "rear")} breachTargetable={targetableBreachZones.has(mirrored ? "vanguard" : "rear")} onZoneClick={onZoneClick} onBreachClick={onBreachClick} {...common} />
    </div>
  );
  const baseZone = <BaseZone player={player} viewerOwnsBoard={viewerOwnsBoard} mirrored={mirrored} attachments={attachments} attachedById={attachedById} targetable={targetableDestinations.has("base")} onZoneClick={onZoneClick} {...common} />;
  const inspectedCards = inspectedZone ? player[inspectedZone] : [];
  const inspectedLabel = inspectedZone === "timeline" ? "时间线" : inspectedZone === "retreat" ? "撤退区" : "虚空区";
  const pile = (zone: "retreat" | "void") => (
    <InspectableZone label={zone === "retreat" ? "撤退区" : "虚空区"} cards={player[zone]} mirrored={mirrored}
      cardByDefinitionId={cardByDefinitionId} onOpen={() => setInspectedZone(zone)}
      leftControl={zone === "void" ? voidLeftControl : undefined} zoneActions={zoneActions} />
  );
  const mainDeck = <DeckPile label="主卡组" count={player.deckCount} backUrl={MAIN_CARD_BACK_URL} mirrored={mirrored} />;
  const rushDeck = <DeckPile label="冲击卡组" count={player.rushDeckCount} backUrl={RUSH_CARD_BACK_URL} mirrored={mirrored} />;
  const decks = <div className="hra-decks">{rushDeck}{mainDeck}</div>;
  return (
    <>
    <article aria-label={`${player.name} · ${perspective === "self" ? t("Your field", "我方战场", "สนามของคุณ") : t("Opponent field", "对手战场", "สนามคู่แข่ง")}`} data-perspective={perspective} data-seat={playerSeat} data-active-turn={activeTurn || undefined} data-board-layout={mirrored ? "mirrored-top" : "bottom"} className={`relative h-full min-h-0 overflow-visible transition-[filter] duration-200 ${activeTurn ? "brightness-100" : "brightness-[.96]"}`}>
      <FieldInk />
      {narrow ? <div className="grid h-full min-h-0 gap-1.5 p-1.5 grid-cols-[68px_minmax(0,1fr)_68px]">
        <div className="grid min-h-0 grid-rows-3 gap-1.5" data-layout-column="timeline-rush">
          {mirrored && rushDeck}
          <div className="row-span-2 min-h-0"><TimelineZone cards={player.timeline} {...common} /></div>
          {!mirrored && rushDeck}
        </div>
        <div className={`grid min-h-0 min-w-0 grid-cols-1 gap-1.5 ${mirrored ? "grid-rows-[110px_94px_minmax(0,1fr)]" : "grid-rows-[minmax(0,1fr)_94px_110px]"}`} data-layout-column="hand-field-base">
          {mirrored ? <>{hand}{baseZone}{fieldZones}</> : <>{fieldZones}{baseZone}{hand}</>}
        </div>
        <div className="grid min-h-0 min-w-0 grid-cols-1 grid-rows-3 gap-1.5" data-layout-column="void-retreat-deck">
          {mirrored ? <>{mainDeck}{pile("retreat")}{pile("void")}</> : <>{pile("void")}{pile("retreat")}{mainDeck}</>}
        </div>
      </div> : <div className="hra-wide-side">
        {baseZone}
        <div className="hra-squad">
          {mirrored ? <>{hand}{fieldZones}</> : <>{fieldZones}{hand}</>}
        </div>
        <div className="hra-reserves">
          {mirrored && decks}
          <div className="hra-piles">{pile("retreat")}{pile("void")}</div>
          <WideTimeline cards={player.timeline} cardByDefinitionId={cardByDefinitionId} onOpen={() => setInspectedZone("timeline")} />
          {!mirrored && decks}
        </div>
      </div>}
    </article>
    {inspectedZone && <ZoneContentsModal label={inspectedLabel} cards={inspectedCards} common={common} zoneActions={zoneActions} onClose={() => setInspectedZone(null)} />}
    </>
  );
}
