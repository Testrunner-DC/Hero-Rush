import type { ZoneEffectAction } from "../../features/battle/presentation/decisionPresentationV2";
import LocalizedCardFace from "../LocalizedCardFace";
import { useLocale } from "../../i18n/locale";
import { battleLabel } from "../../i18n/battle";
import { useCardText } from "../../i18n/cardText";
import { useState, type ReactNode } from "react";
import { useBattleOverlay } from "./BattleOverlayV2";
import { createPortal } from "react-dom";
import type { Card, VisibleCardV2 } from "@hero-rush/game-core";
import { CardActionMenu, CardTile, type SharedCardProps } from "./BattleCardV2";

export function WideTimeline({ cards, cardByDefinitionId, onOpen }: {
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

export function TimelineZone({ cards, ...common }: SharedCardProps & { cards: VisibleCardV2[] }) {
  const { t } = useLocale();
  return (
    <section className="relative h-full min-h-0 overflow-visible bg-slate-900/[.035] p-1" data-ui-contract="hero-rush-v2-timeline-stack">
      <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600"><span>{t("Timeline", "时间线", "ไทม์ไลน์")}</span><b className="text-[13px] tabular-nums text-slate-800">{cards.length}</b></div>
      {cards.map((card, index) => <div key={card.instanceId} className="absolute left-1/2 origin-center overflow-visible" style={{ top: 30 + index * 18, transform: common.narrow ? "translateX(-50%) rotate(90deg) scale(.73)" : "translateX(-50%) rotate(90deg)", zIndex: index + 1 }} data-timeline-index={index}><CardTile card={card} definition={common.cardByDefinitionId.get(card.definitionId)} selected={common.selectedCardIds.has(card.instanceId)} selectable={common.selectableCardIds.has(card.instanceId)} emphasis={common.cardEmphasis.get(card.instanceId)} onClick={() => common.onCardClick?.(card.instanceId)} onFocus={() => common.onCardFocus?.(card)} /></div>)}
    </section>
  );
}

export function InspectableZone({ label, cards, mirrored, cardByDefinitionId, onOpen, leftControl, zoneActions }: { label: string; cards: VisibleCardV2[]; mirrored: boolean; cardByDefinitionId: ReadonlyMap<string, Card>; onOpen: () => void; leftControl?: ReactNode; zoneActions?: ReadonlyMap<string, ZoneEffectAction> }) {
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
  zoneActions?: ReadonlyMap<string, ZoneEffectAction>;
}) {
  const { t } = useLocale();
  const cardText = useCardText();
  const dialog = useBattleOverlay<HTMLDivElement>("zone", true, onClose);
  const [selectedCardId, setSelectedCardId] = useState(cards[cards.length - 1]?.instanceId ?? "");
  const selectedCard = cards.find((card) => card.instanceId === selectedCardId) ?? cards[cards.length - 1];
  return createPortal(
    <div ref={dialog} tabIndex={-1} className="hra-match-modal fixed inset-0 z-[107] grid place-items-center bg-slate-950/35 py-4 pr-4" style={{ paddingLeft: "calc(var(--hero-rush-v2-detail-inset, 232px) + 16px)" }} role="dialog" aria-modal="true" aria-label={`${battleLabel(label, t)} · ${t("Card details", "卡牌明细", "รายละเอียดการ์ด")}`} onMouseDown={(event) => { if (event.currentTarget === event.target) onClose(); }}>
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

export function DeckPile({ label, count, backUrl, mirrored = false }: { label: string; count: number; backUrl: string; mirrored?: boolean }) {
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
