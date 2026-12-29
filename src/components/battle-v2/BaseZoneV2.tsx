import LocalizedCardFace from "../LocalizedCardFace";
import CompactCard from "../CompactCard";
import { useLocale } from "../../i18n/locale";
import { useCardText } from "../../i18n/cardText";
import type { BattleBaseLocationV2, PlayerViewV2, VisibleCardV2 } from "@hero-rush/game-core";
import { hiddenBaseChoices } from "../../features/battle/presentation/decisionPresentationV2";
import {back} from "../../utils/outfit";
import { CardWithAttachments, type SharedCardProps, MAIN_CARD_BACK_URL } from "./BattleCardV2";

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
      data-exact-cost={typeof marker === "object" && marker.exact || undefined}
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

export function HiddenBaseChoiceButton({ cover,position, selected, onSelect, compact = false }: {
  cover?:string;position: number; selected: boolean; onSelect: () => void; compact?: boolean;
}) {
  const { t } = useLocale();
  return (
    <button type="button" aria-pressed={selected} onClick={onSelect}
      aria-label={t(`Opponent’s face-down Base card ${position}`, `对方基地第 ${position} 张盖卡`, `การ์ดคว่ำในฐานฝ่ายตรงข้ามใบที่ ${position}`)}
      className={`relative aspect-[746/1041] shrink-0 rounded-[5px] bg-slate-900 p-0 ring-2 transition hover:brightness-110 focus-visible:outline-offset-4 ${compact ? "w-11" : "w-[64px]"} ${selected ? "-translate-y-1 ring-[#d73723]" : "ring-amber-400"}`}>
      <img src={cover??MAIN_CARD_BACK_URL} alt="" className="pointer-events-none block h-full w-full select-none rounded-[5px] object-contain" draggable={false} />
      <span aria-hidden className={`absolute inset-x-0 bottom-1 mx-auto w-fit rounded px-1.5 text-xs font-bold leading-5 tabular-nums text-white ${selected ? "bg-[#d73723]" : "bg-slate-950/90"}`}>{selected && "✓ "}{position}</span>
    </button>
  );
}

export function BaseZone({ player, viewerOwnsBoard, mirrored, attachments, attachedById, targetable, onZoneClick, ...common }: SharedCardProps & {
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
            ? <HiddenBaseChoiceButton cover={back(player.appearance?.main,"main")} key={choice.id} position={choice.position} selected={common.selectedCardIds.has(choice.id)} onSelect={() => common.onCardClick?.(choice.id)} />
            : <img key={index} src={back(player.appearance?.main,"main")??MAIN_CARD_BACK_URL} alt={t("Face-down base card", "背面向上的基地卡", "การ์ดฐานคว่ำ")} data-ui-contract="hero-rush-v2-hidden-base-resource" className="pointer-events-none aspect-[746/1041] w-[64px] shrink-0 select-none rounded-[5px] bg-stone-900 object-contain shadow-[0_5px_13px_rgba(40,25,18,.22)]" draggable={false} />;
        })}
      </div>
    </section>
  );
}
