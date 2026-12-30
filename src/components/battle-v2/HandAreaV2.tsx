import LocalizedCardFace from "../LocalizedCardFace";
import {useState} from "react";
import {createPortal} from "react-dom";
import {useBattleOverlay} from "./BattleOverlayV2";
import { useLocale } from "../../i18n/locale";
import { battleLabel } from "../../i18n/battle";
import type { PlayerViewV2 } from "@hero-rush/game-core";
import {back} from "../../utils/outfit";
import { CardPowerButton, CardTile, type SharedCardProps, MAIN_CARD_BACK_URL } from "./BattleCardV2";

function fanTransform(index: number, count: number, mirrored: boolean, narrow: boolean) {
  const middle = (count - 1) / 2;
  const offset = index - middle;
  const normalized = middle === 0 ? 0 : offset / middle;
  const spread = Math.min(narrow ? 80 : 68, (narrow ? 248 : 448) / Math.max(1, count - 1));
  const angle = normalized * Math.min(8, 2 + count * 0.55) * (mirrored ? -1 : 1);
  const depth = Math.pow(Math.abs(normalized), 1.55) * Math.min(7, 2 + count * 0.45);
  // The next card covers the inner edge of each half of the fan.
  const powerLeft = offset < 0 ? Math.max(0, spread - 34) + "px" : undefined;
  return { powerLeft, transform: `translateX(calc(-50% + ${offset * spread}px)) translateY(${mirrored ? -depth : depth}px) rotate(${angle}deg)`, zIndex: Math.round(40 - Math.abs(offset) * 2 + index * 0.01) };
}

export function HandArea({ player, hidden, openingPending, edge, inspect, play, ...common }: SharedCardProps & {
  inspect?: (card: PlayerViewV2["hand"][number])=>void;
  play?: (id:string)=>void;
  player: PlayerViewV2; hidden: boolean; openingPending: boolean; edge: "top" | "bottom";
}) {
  const { t } = useLocale();
  const cardCount = openingPending ? 0 : hidden ? Math.min(player.handCount, 14) : player.hand.length;
  const mirrored = edge === "top";
  const [open,setOpen]=useState(false);
  const expanded=open && common.narrow && !hidden && cardCount>0;
  const panel=useBattleOverlay<HTMLDivElement>("zone",expanded,()=>setOpen(false));
  const expandLabel=t("Expand hand","展开手牌","ขยายการ์ดบนมือ");
  function handCard(card: PlayerViewV2["hand"][number]) {
    const { instanceId: id } = card;
    const definition = common.cardByDefinitionId.get(card.definitionId);
    const selectable = common.selectableCardIds.has(id);
    const start = common.fieldPower?.(id);
    return <>
      <CardTile card={card} definition={definition} preview={common.narrow} handEdge={common.narrow ? undefined : edge}
        useShortFace={common.compactBattleCards} selected={common.selectedCardIds.has(id)} selectable={selectable}
        dimmed={!selectable} emphasis={common.cardEmphasis.get(id)}
        onClick={() => common.onCardClick?.(id)} onFocus={() => common.onCardFocus?.(card)} />
      {start && <CardPowerButton definition={definition} onClick={start} />}
    </>;
  }
  if (common.narrow && !hidden) {
    return (
      <div className="hra-touch-hand">
      <section aria-label={battleLabel("手牌", t)} data-ui-contract="hero-rush-v2-touch-hand" data-hand-edge={edge}
        className="relative z-[80] flex h-full min-w-0 snap-x snap-proximity scroll-px-1 items-center gap-1.5 overflow-x-auto overflow-y-hidden overscroll-x-contain px-1 scrollbar-thin">
        {!openingPending && player.hand.map(card => (
          <div key={card.instanceId} className="relative w-[78px] shrink-0 snap-start first:ml-auto last:mr-auto last:snap-end">
            {handCard(card)}
          </div>
        ))}
      </section>
      <button className="hra-expand-hand" type="button" disabled={!cardCount} aria-label={expandLabel}
        aria-expanded={expanded} aria-haspopup="dialog" onClick={()=>setOpen(true)}>
        <svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M3 9V3h6M15 3h6v6M21 15v6h-6M9 21H3v-6M8 8h8v8H8z"/>
        </svg>
        <b>{cardCount}</b>
      </button>
      {expanded&&createPortal(<div className="hra-hand-shade" onClick={e=>{if(e.target===e.currentTarget)setOpen(false);}}>
        <div className="hra-hand-sheet" ref={panel} role="dialog" aria-modal="true" aria-label={expandLabel} tabIndex={-1}>
          <header><strong>{battleLabel("手牌",t)} · {cardCount}</strong>
            <button type="button" onClick={()=>setOpen(false)} aria-label={t("Collapse hand","收起手牌","ย่อการ์ดบนมือ")}>×</button>
          </header>
          <div className="hra-hand-gallery">{player.hand.map(card=>{
            const id=card.instanceId;
            const definition=common.cardByDefinitionId.get(card.definitionId);
            const playable=!!play && (common.selectableCardIds.has(id)||!!common.fieldPower?.(id));
            return <div key={id} data-hand-print={id}>
              {definition && <LocalizedCardFace card={definition} intent="detail" className="w-full aspect-[746/1041]"/>}
              <div className="hra-hand-actions">
                <button type="button" onClick={()=>inspect?.(card)}>{t("View","查看","ดู")}</button>
                <button type="button" disabled={!playable} onClick={()=>{setOpen(false);play?.(id);}}>{t("Play","打出","เล่น")}</button>
              </div>
            </div>;
          })}</div>
        </div>
      </div>,document.body)}
      </div>
    );
  }
  return (
    <section className="relative z-[80] h-[110px] shrink-0 overflow-visible" data-ui-contract="hero-rush-v2-hand-fan" data-hand-edge={edge} data-compact={common.compactBattleCards || undefined}>
      <div className={`absolute inset-x-0 h-[106px] overflow-visible ${mirrored ? "top-1" : "bottom-1"}`}>
        {Array.from({ length: cardCount }, (_, index) => {
          const placement = fanTransform(index, cardCount, mirrored, common.narrow);
          const card = hidden ? undefined : player.hand[index];
          const selected = !!card && common.selectedCardIds.has(card.instanceId);
          return (
            <div key={card?.instanceId ?? index}
              className={`absolute left-1/2 overflow-visible transition-transform ${card ? "hover:!z-[95] focus-within:!z-[95]" : ""} ${mirrored ? "top-0 origin-top" : "bottom-0 origin-bottom"}`}
              style={{ "--power-left": placement.powerLeft, transform: placement.transform, zIndex: selected ? 90 : placement.zIndex } as React.CSSProperties}>
              {card ? handCard(card) : <img src={back(player.appearance?.main,"main")??MAIN_CARD_BACK_URL} alt={t("Hidden card", "隐藏手牌", "การ์ดที่ซ่อน")} className="aspect-[746/1041] w-[76px] shrink-0 rounded-[5px] bg-stone-900 object-contain shadow-md" />}
            </div>
          );
        })}
      </div>
    </section>
  );
}
