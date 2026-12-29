import { useLocale } from "../../i18n/locale";
import { battleLabel } from "../../i18n/battle";
import { useState } from "react";
import { LandingButton } from "./GmLanding";
import type { BattleBaseLocationV2, Card, CardDatabase, FieldZoneV2, PlayerIndex, PlayerViewV2, VisibleCardV2 } from "@hero-rush/game-core";
import { FieldInk, Formation, PositionMark } from "./Formation";
import { useBattleCompactCards } from "../../hooks/useBattleCompactCards";
import { type ZoneEffectAction } from "../../features/battle/presentation/decisionPresentationV2";
import {back} from "../../utils/outfit";
import { CardWithAttachments, type SharedCardProps, type CardEmphasisV2, MAIN_CARD_BACK_URL, RUSH_CARD_BACK_URL } from "./BattleCardV2";
import { BaseZone } from "./BaseZoneV2";
import { ZoneContentsModal, TimelineZone, InspectableZone, DeckPile, WideTimeline } from "./BoardPilesV2";
import { HandArea } from "./HandAreaV2";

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
  fieldPower?: SharedCardProps["fieldPower"];
  onCardClick?: (instanceId: string) => void;
  onCardFocus?: (card: VisibleCardV2) => void;
  targetableDestinations?: ReadonlySet<BattleBaseLocationV2>;
  targetableBreachZones?: ReadonlySet<FieldZoneV2>;
  onZoneClick?: (destination: BattleBaseLocationV2) => void;
  onBreachClick?: (zone: FieldZoneV2) => void;
  zoneActions?: ReadonlyMap<string, ZoneEffectAction>;
  narrow?: boolean;
  openingHandPending?: boolean;
}

function Zone({ zone, label, cards, attachments, attachedById, mirrored = false, className = "", destinationTargetable = false, breachTargetable = false, onZoneClick, onBreachClick, ...common }: SharedCardProps & {
  zone: FieldZoneV2;
  landingSeat: PlayerIndex;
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
      {!cards.length && <LandingButton seat={common.landingSeat} zone={zone} />}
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
       {cards.length ? <><div className="flex max-h-full max-w-full flex-wrap items-center justify-center gap-1">{cards.map((card) => <CardWithAttachments key={card.instanceId} card={card} attachmentIds={attachments[card.instanceId] ?? []} attachedById={attachedById} {...common} />)}</div>{breachTargetable && <button type="button" data-breach-hit onClick={() => onBreachClick?.(zone)} className={`absolute right-1 z-40 rounded bg-sky-600 px-1.5 py-0.5 text-[10px] font-black text-white shadow ${mirrored ? "bottom-1" : "top-1"}`} aria-label={`${battleLabel(label, t)} · ${t("AIR STRIKE target", "空袭破绽目标", "เป้าโจมตีทางอากาศ")}`}>{t("AIR STRIKE", "空袭破绽", "โจมตีทางอากาศ")}</button>}</> : emptyTargetable ? (
        <button type="button" data-breach-hit={breachTargetable || undefined} onClick={() => breachTargetable ? onBreachClick?.(zone) : onZoneClick?.(zone)}
          aria-pressed={offeredDestination ? selectedDestination : undefined}
          className="absolute inset-0 z-20 text-[13px] font-bold text-red-700"
          aria-label={`${battleLabel(label, t)} · ${breachTargetable ? t("Breach", "破绽目标", "ช่องว่าง") : t("Destination", "合法落点", "จุดวาง")}`}>
          {breachTargetable ? t("Hit breach", "攻击破绽", "โจมตีช่องว่าง") : selectedDestination ? "✓" : t("Place", "放置到这里", "วาง")}
        </button>
      ) : null}
    </section>
  );
}

export default function PlayerBoardV2({ player, playerSeat, viewerOwnsBoard, perspective, activeTurn, cardByDefinitionId, attachments = {}, selectedCardIds = new Set(), selectableCardIds = new Set(), cardEmphasis = new Map(), onCardClick, onCardFocus, fieldPower, targetableDestinations = new Set(), targetableBreachZones = new Set(), onZoneClick, onBreachClick, zoneActions, narrow = false, openingHandPending = false }: PlayerBoardV2Props) {
  const { t } = useLocale();
  const compactBattleCards = useBattleCompactCards();
  const common = { landingSeat: playerSeat, narrow, compactBattleCards, cardByDefinitionId, selectedCardIds, selectableCardIds, cardEmphasis, onCardClick, onCardFocus, fieldPower, exhaustedCardIds: new Set(player.exhaustedCardIds) };
  const [inspectedZone, setInspectedZone] = useState<"retreat" | "void" | "timeline" | null>(null);
  const attachedById = new Map(player.attached.map((card) => [card.instanceId, card]));
  const mirrored = perspective === "opponent";
  const hand = <HandArea player={player} hidden={!viewerOwnsBoard} openingPending={openingHandPending} edge={mirrored ? "top" : "bottom"} {...common} />;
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
      zoneActions={zoneActions} />
  );
  const mainDeck = <DeckPile label="主卡组" count={player.deckCount} backUrl={back(player.appearance?.main,"main")??MAIN_CARD_BACK_URL} mirrored={mirrored} />;
  const rushDeck = <DeckPile label="冲击卡组" count={player.rushDeckCount} backUrl={back(player.appearance?.rush,"rush")??RUSH_CARD_BACK_URL} mirrored={mirrored} />;
  const decks = <div className="hra-decks">{mainDeck}{rushDeck}</div>;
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
