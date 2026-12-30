import { CardStatus } from "./CardStatus";
import { cardKeywords, cardMarks } from "../../features/battle/presentation/cardStatus";
import { abilityCaption } from "../../features/battle/presentation/abilityCaption";
import LocalizedCardFace from "../LocalizedCardFace";
import CompactCard from "../CompactCard";
import { useLocale } from "../../i18n/locale";
import { battleLabel, moveRestrictionText } from "../../i18n/battle";
import { useCardText } from "../../i18n/cardText";
import type { Card, VisibleCardV2 } from "@hero-rush/game-core";
import { type ZoneEffectAction } from "../../features/battle/presentation/decisionPresentationV2";

export const RUSH_CARD_BACK_URL = "/assets/battle/card-back-rush.png";
export const MAIN_CARD_BACK_URL = "/assets/battle/card-back-main.png";
const BATTLE_CARD_WIDTH = 64;
const ATTACHMENT_OFFSET = 18;


export type CardEmphasisV2 = "attacker" | "battle-target" | "effect-target" | "adjustable" | "guide" | "response" | { paymentValue: number; exact?: boolean };

type CardActionsV2 = ZoneEffectAction & {
  canDeploy: boolean;
  canSummon: boolean;
  onDeploy: () => void;
  onSummon: () => void;
};

export interface SharedCardProps {
  narrow: boolean;
  compactBattleCards: boolean;
  cardByDefinitionId: ReadonlyMap<string, Card>;
  selectedCardIds: ReadonlySet<string>;
  selectableCardIds: ReadonlySet<string>;
  cardEmphasis: ReadonlyMap<string, CardEmphasisV2>;
  fieldPower?: (id: string) => (() => void) | undefined;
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
      {actions.effectIds.map((effectId, index) => <button key={effectId} data-ability={index} aria-label={actions.effectIds.length === 1 ? battleLabel(actions.effectLabel ?? "起动效果", t) : undefined} type="button" onClick={(event) => { event.stopPropagation(); actions.onActivateEffect(effectId); }} className="whitespace-nowrap rounded bg-emerald-600 px-3 py-2 text-xs font-bold text-white">{abilityCaption(effectId, t) ?? (actions.effectIds.length === 1 ? battleLabel(actions.effectLabel ?? "起动效果", t) : `${battleLabel(actions.effectLabel ?? "效果", t)} ${index + 1}`)}</button>)}
    </div>
  );
}

export function CardTile({ card, board, definition, selected, selectable, emphasis: marker, onClick, onFocus, useShortFace = false, handEdge, preview = false, dimmed = false, exhausted = false }: {
  card: VisibleCardV2;
  definition?: Card;
  selected?: boolean;
  selectable?: boolean;
  emphasis?: CardEmphasisV2;
  onClick?: () => void;
  onFocus?: () => void;
  useShortFace?: boolean;
  board?: { small: boolean; linked: boolean };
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
  const status = board && showCharacterStats ? { words: cardKeywords(card,t), marks: cardMarks(card,t) } : undefined;
  const restriction = moveRestrictionText(card, t);
  const labels = status ? [...status.words, ...status.marks].map(item => item.label) : [];
  return (
    <button
      type="button"
      aria-disabled={!selectable}
      data-card-id={card.instanceId}
      data-emphasis={emphasis}
      data-exact-cost={typeof marker === "object" && marker.exact || undefined}
      aria-pressed={selectable ? selected : undefined}
      data-move-restriction={card.moveRestriction}
      title={[restriction, ...labels].filter(Boolean).join(" · ") || undefined}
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
      aria-label={[`${name} · ${t("Power", "战力", "พลัง")} ${card.effectivePower} · ${t("Range", "射程", "ระยะ")} ${card.effectiveRange}`, ...labels].join(" · ")}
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
        {board && status && <CardStatus {...status} {...board} />}
      </span>
      {restriction && <span className="hra-move-reason" aria-hidden="true">{moveRestrictionText(card, t, true)}</span>}
      {badge && emphasis !== "effect-target" && emphasis !== "response" && <span aria-hidden="true" className={`absolute right-0 top-0 rounded-bl px-1 py-0.5 text-[9px] font-black text-stone-950 ${emphasis === "attacker" ? "bg-amber-300" : emphasis === "battle-target" ? "bg-rose-300" : emphasis === "adjustable" ? "bg-violet-300" : "bg-cyan-300"}`}>{badge}</span>}
    </button>
  );
}

export function CardPowerButton({ definition, onClick }: { definition?: Card; onClick: () => void }) {
  const { t } = useLocale();
  const copy = useCardText();
  const label = [t("Activate", "发动效果", "ใช้เอฟเฟกต์"), definition && copy(definition).name].filter(Boolean).join(" · ");
  return (<button type="button" className="hra-power-button" title={label} aria-label={label}
    aria-haspopup="dialog" onClick={onClick}>
    <svg viewBox="0 0 32 32" aria-hidden="true">
      <path d="M8 1H31L27 23 20 31H1L4 8Z" fill="#101831" stroke="#fece46" strokeWidth="1.5"/>
      <path d="M17 5H25L18 14H24L9 28 13 18H7Z" fill="#ffdb59"/>
      <path d="M17 5H25L18 14H11Z" fill="#fff0a5"/>
    </svg>
  </button>);
}

export function CardWithAttachments({ card, attachmentIds, attachedById, base = false, ...common }: SharedCardProps & {
  card: VisibleCardV2;
  attachmentIds: readonly string[];
  attachedById: ReadonlyMap<string, VisibleCardV2>;
  base?: boolean;
}) {
  const start = common.fieldPower?.(card.instanceId);
  const definition = common.cardByDefinitionId.get(card.definitionId);
  const useShortFace = common.compactBattleCards;
  const width = useShortFace && !base ? 86 : BATTLE_CARD_WIDTH;
  const height = useShortFace ? Math.ceil(width * 759 / 746) : 92;
  const attachedCards = attachmentIds.map((id) => attachedById.get(id)).filter((item): item is VisibleCardV2 => Boolean(item));
  return (
    <div className="relative shrink-0 overflow-visible" data-attachment-host={card.instanceId} data-ui-contract="hero-rush-v2-horizontal-attachments" style={{ width: `calc(var(--unit-width, ${width}px) + ${attachedCards.length * ATTACHMENT_OFFSET}px)`, height: `var(--unit-height, ${height}px)` }}>
      {attachedCards.map((attached, index) => <div key={attached.instanceId} className="absolute left-0 top-0" style={{ transform: `translateX(${(index + 1) * ATTACHMENT_OFFSET}px)`, zIndex: index + 1, "--spread": Math.min(44, 95 / attachedCards.length)*(index+1)+"px" } as React.CSSProperties} data-ready-link={!!common.fieldPower?.(attached.instanceId) || undefined} data-attached-to={card.instanceId}><CardTile card={attached} definition={common.cardByDefinitionId.get(attached.definitionId)} selected={common.selectedCardIds.has(attached.instanceId)} selectable={common.selectableCardIds.has(attached.instanceId)} emphasis={common.cardEmphasis.get(attached.instanceId)} onClick={() => common.onCardClick?.(attached.instanceId)} onFocus={() => common.onCardFocus?.(attached)} useShortFace={useShortFace} exhausted={common.exhaustedCardIds.has(attached.instanceId)} /></div>)}
      {attachedCards.length > 0 && <span className="hra-link-total">+{attachedCards.length}</span>}
      <div className="absolute left-0 top-0 z-40"><CardTile card={card} board={{ small: base || common.narrow, linked: !!attachedCards.length }} definition={definition} selected={common.selectedCardIds.has(card.instanceId)} selectable={common.selectableCardIds.has(card.instanceId)} emphasis={common.cardEmphasis.get(card.instanceId)} onClick={() => common.onCardClick?.(card.instanceId)} onFocus={() => common.onCardFocus?.(card)} useShortFace={useShortFace} exhausted={common.exhaustedCardIds.has(card.instanceId)} />
        {start && <CardPowerButton definition={definition} onClick={start} />}
      </div>
    </div>
  );
}
