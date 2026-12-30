import { cardControllerV2, getEffectForCardInstanceV2, cardSignalV2, effectNumberV2, type GameCommandV2, type GameEventV2, type GameStateV2, type PlayerIndex } from "@hero-rush/game-core";

export type CardTally = {
  counts: Record<string, number>;
  first: Record<string, [number, number]>;
};
export interface CardStudy {
  version: 1;
  revision: number;
  opening: number;
  incomplete?: true;
  seats: [Record<string, CardTally>, Record<string, CardTally>];
}

// Only accepted commands reach this collector. No instance ids or hand order are retained.
export class StudyTracker {
  data: CardStudy;
  constructor(revision = 0, saved?: CardStudy) {
    this.data = saved?.version === 1 && saved.revision === revision ? structuredClone(saved)
      : {version:1, revision, opening:0, seats:[{},{}], ...(revision ? {incomplete:true} : {})};
  }
  accept(before: GameStateV2, next: GameStateV2, events: GameEventV2[], command: GameCommandV2) {
    const data=this.data;
    if (next.revision<=data.revision) return;
    if (before.revision!==data.revision) data.incomplete=true;
    data.revision=next.revision;
    try {
      const entered=new Set<string>();
      const tick=(id:string,key:string,actor?:PlayerIndex)=>{
        if(handKeys.includes(key))entered.add(id);
        const card=before.cards[id]??next.cards[id];
        if(!card) return;
        const seat=actor??card.owner;
        const no=effectNumberV2(card.cardNo);
        const entry=data.seats[seat][no]??={counts:{},first:{}};
        const metric=seat===card.owner ? key : "foreign/"+key;
        entry.counts[metric]=(entry.counts[metric]??0)+1;
        entry.first[metric]??=[next.turnNumber,next.revision];
      };
      for(const e of events){
        const signal=cardSignalV2(e);
        if(signal && "drawn" in signal){
          for(const id of signal.returned??[]) tick(id,"returned");
          for(const id of signal.retained??[]) tick(id,"kept");
          for(const id of signal.drawn) tick(id,e.type==="MULLIGAN_SUBMITTED"?"replacement":
            e.type==="BASE_DEPLOYED"?"deployDraw":e.type==="TURN_CARDS_DRAWN"&&e.sourceCardId?"effectDraw":"draw");
        }else if(signal && "effect" in signal){
          const {effect,result,quantity}=signal;
          const prefix="effect/"+effect.effectId+"/";
          // A legal capacity limit can reduce the generated operation list before execution.
          const contract=quantity!==undefined&&getEffectForCardInstanceV2(before,effect.sourceCardId,effect.effectId)?.contract;
          const requested=!contract?0:contract.target==="own-top-three"?3:
            contract.cost==="cover-deck-top-two"||contract.target==="own-top-two"||contract.target==="own-deck-top-two"?2:0;
          const limited=result==="complete"&&requested>0&&quantity!==undefined&&quantity<requested&&
            (quantity>0||contract&&contract.resolution==="cover-three-in-base-after-banish");
          tick(effect.sourceCardId,prefix+(limited?"partial":result),effect.controller);
          if(quantity) tick(effect.sourceCardId,prefix+"base"+quantity,effect.controller);
        }else if(["MULLIGAN_SUBMITTED","TURN_CARDS_DRAWN","BASE_DEPLOYED"].includes(e.type)) data.incomplete=true;
        switch(e.type){
          case "MULLIGAN_SUBMITTED": data.opening|=1<<e.actor;break;
          case "BASE_DEPLOYED": tick(e.cardId,"deploy",e.actor);break;
          case "CARDS_PLACED_IN_BASE": if(e.face==="down") for(const id of e.cardIds) tick(id,"faceDown",e.actor);break;
          case "BASE_CARD_FLIPPED":tick(e.cardId,"flip",e.actor);break;
          case "CARDS_COVERED":for(const id of e.cardIds) tick(id,"cover",cardControllerV2(before,id)??undefined);break;
          case "CARDS_RETURNED_TO_HAND":for(const id of e.cardIds) tick(id,"toHand");break;
          case "CHARACTER_PLACED":tick(e.cardId,"placed",e.actor);break;
          case "CHARACTER_SUMMONED":tick(e.cardId,"summon",e.actor);break;
          case "ATTACK_DECLARED":tick(e.attackerId,"attack",e.actor);break;
          case "BATTLE_BASE_MOVED":tick(e.cardId,command.type==="MOVE_BATTLE_BASE"&&command.cardId===e.cardId&&!e.sourceCardId?"move":"effectMove",e.actor);break;
          case "CARD_ATTACHED":tick(e.cardId,"attach",e.enteredFor??cardControllerV2(next,e.hostCardId)??undefined);break;
          case "CARD_DETACHED":tick(e.cardId,"detach",cardControllerV2(before,e.cardId)??undefined);break;
          case "CARDS_DISCARDED":case "CARDS_DISCARDED_TO_LIMIT":for(const id of e.cardIds)tick(id,"discard");break;
          case "CARDS_RETREATED":case "CARDS_BANISHED":
            for(const id of e.cardIds)tick(id,e.type==="CARDS_RETREATED"?"retreat":"banish",e.previousControllers?.[id]??cardControllerV2(before,id)??undefined);break;
          case "EFFECT_PRESENTED":
            if(before.effectCopies?.length||next.effectCopies?.length){
              const definition=getEffectForCardInstanceV2(before,e.sourceCardId,e.effectId)??getEffectForCardInstanceV2(next,e.sourceCardId,e.effectId);
              const original=before.cards[e.sourceCardId]??next.cards[e.sourceCardId];
              if(definition&&effectNumberV2(definition.cardNo)!==effectNumberV2(original.cardNo))
                tick(e.sourceCardId,"copy/"+definition.cardNo+"/"+e.effectId,e.actor);
            }
            tick(e.sourceCardId,"presented",e.actor);
            tick(e.sourceCardId,"effect/"+e.effectId+"/"+e.activation,e.actor);break;
        }
      }
      // Include explicit transfers without a draw event, e.g. an attachment following its host.
      for(const seat of [0,1] as const){
        for(const id of next.players[seat].hand){
          if(before.players[seat].hand.includes(id))continue;
          if(!entered.has(id)) tick(id,"toHand");
        }
      }
    } catch { data.incomplete=true; }
  }
}
export const handKeys=["kept","replacement","deployDraw","effectDraw","draw","toHand"];
