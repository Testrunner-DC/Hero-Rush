import { useLocale } from "../../i18n/locale";
import { battleLabel } from "../../i18n/battle";
import type { PlayerViewV2 } from "@hero-rush/game-core";
import {back} from "../../utils/outfit";
import { CardTile, type SharedCardProps, MAIN_CARD_BACK_URL } from "./BattleCardV2";

function fanTransform(index: number, count: number, mirrored: boolean, narrow: boolean): { transform: string; zIndex: number } {
  const middle = (count - 1) / 2;
  const offset = index - middle;
  const normalized = middle === 0 ? 0 : offset / middle;
  const spread = Math.min(narrow ? 80 : 68, (narrow ? 248 : 448) / Math.max(1, count - 1));
  const angle = normalized * Math.min(8, 2 + count * 0.55) * (mirrored ? -1 : 1);
  const depth = Math.pow(Math.abs(normalized), 1.55) * Math.min(7, 2 + count * 0.45);
  return { transform: `translateX(calc(-50% + ${offset * spread}px)) translateY(${mirrored ? -depth : depth}px) rotate(${angle}deg)`, zIndex: Math.round(40 - Math.abs(offset) * 2 + index * 0.01) };
}

export function HandArea({ player, hidden, openingPending, edge, ...common }: SharedCardProps & {
  player: PlayerViewV2; hidden: boolean; openingPending: boolean; edge: "top" | "bottom";
}) {
  const { t } = useLocale();
  const cardCount = openingPending ? 0 : hidden ? Math.min(player.handCount, 14) : player.hand.length;
  const mirrored = edge === "top";
  if (common.narrow && !hidden) {
    return (
      <section aria-label={battleLabel("手牌", t)} data-ui-contract="hero-rush-v2-touch-hand" data-hand-edge={edge}
        className="relative z-[80] flex h-[110px] min-w-0 snap-x snap-proximity items-center gap-1.5 overflow-x-auto overflow-y-hidden overscroll-x-contain px-1 scrollbar-thin">
        {!openingPending && player.hand.map(card => {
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
              </> : <img src={back(player.appearance?.main,"main")??MAIN_CARD_BACK_URL} alt={t("Hidden card", "隐藏手牌", "การ์ดที่ซ่อน")} className="aspect-[746/1041] w-[76px] shrink-0 rounded-[5px] bg-stone-900 object-contain shadow-md" />}
            </div>
          );
        })}
      </div>
    </section>
  );
}
