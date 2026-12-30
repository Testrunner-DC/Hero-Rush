import type {PlayerViewV2} from "@hero-rush/game-core";
import {DeckPile} from "./BoardPilesV2";
import {MAIN_CARD_BACK_URL,RUSH_CARD_BACK_URL} from "./BattleCardV2";
import {avatar,back} from "../../utils/outfit";
import {useLocale} from "../../i18n/locale";
import {battleLabel} from "../../i18n/battle";

export function MobileDeckCounts({player,timer,hidden,children}:{
  player:PlayerViewV2; timer?:React.ReactNode; hidden:boolean;
  children:React.ReactNode;
}){
  const {t}=useLocale();
  return <div className="hra-touch-strip">
    <div className="hra-touch-player">
      {avatar(player.appearance?.avatar)&&<img alt="" src={avatar(player.appearance?.avatar)}/>}
      <bdi>{player.name}</bdi>
      {hidden&&<span>{battleLabel("手牌",t)} {player.handCount}</span>}
      {timer}
    </div>
    {children}
  </div>;
}

export function MobileDeckEnds({player,seat}:{player:PlayerViewV2;seat:number}){
  return <div className="hra-dock-ends" data-deck-seat={seat}>
    <DeckPile label="冲击卡组" count={player.rushDeckCount} backUrl={back(player.appearance?.rush,"rush")??RUSH_CARD_BACK_URL}/>
    <DeckPile label="主卡组" count={player.deckCount} backUrl={back(player.appearance?.main,"main")??MAIN_CARD_BACK_URL}/>
  </div>;
}
