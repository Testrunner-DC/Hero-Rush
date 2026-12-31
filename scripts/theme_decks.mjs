import assert from "node:assert/strict";

// Ordinary constructed decks; no stacking the draw, changing rules or
// peeking at hidden information to make a rare trigger fire.
export function themeDecks(cards) {
  const pool = [...new Map(cards.filter(c => c.card_type === 1).map(c => [c.card_no,c])).values()];
  const rush = cards.filter(c=>c.card_type===2);
  const definitions = [
    ["SP01-021 SP01-014 SP01-015 SP01-024 SP01-027 SP01-037", /蛛网|机械/],
    ["SP01-021 SP01-064 SP01-070 SP01-069 SP01-027 SP01-037", /蛛网/],
    ["SP01-021 SP01-024 SP01-055 EB01-008 SP01-046", /机械|蛛网/],
    ["PB01-005 PB01-006 PB02-001 PB02-005 PB02-006 PB02-007 PB02-008 PB02-010", /银河护卫队/],
    ["BP02-063 BP02-057 BP02-001 BP02-002 SD01-017 BP02-051", /阿斯加德|人类/],
    ["BP02-027 BP02-064 BP01-072 BP01-074 BP02-022", /神奇四侠|人类/],
    ["BP02-077 BP02-094 BP02-093 BP02-092 BP02-083 BP01-052 BP01-053", /机器人|反浩克装甲|机械/],
    ["SP01-020 SP01-080 SP01-062 SP01-069 SP01-015", /人类|蛛网/],
    ["SP01-015 SP01-070 SP01-062 SD01-013 SD04-012 SP01-077 SP01-074 SP01-079", /蛛网|人类/],
    ["BP02-071 BP02-077 BP02-092 BP02-083 BP02-093 BP02-081 BP02-076 BP02-036", /毁灭机器人|机械/],
    ["BP02-057 BP02-061 BP02-049 SD05-003 SD05-007 SD05-008 SD02-012 PB02-005", /人类/],
    ["SP01-031 SP01-015 SP01-025 SP01-028 SP01-032 SP01-030 SD02-012", /蛛网/],
  ];
  return definitions.map(([picks,pattern],i)=>{
    const selected=picks.split(" ").map(no=>pool.find(c=>c.card_no===no));
    const colors=new Set(selected.map(c=>c.attribute));
    assert.ok(colors.size<=2);
    const support=pool.filter(c=>colors.has(c.attribute));
    const main=[];
    for (const c of [...selected,...support.filter(c=>c.cost<=3 && pattern.test(c.feature_text+c.name)),...support.filter(c=>c.cost<=3)]) {
      if(main.length===50) break;
      if(main.some(other=>other.name===c.name)) continue;
      for(let k=0;k<3 && main.length<50;k++) main.push(c);
    }
    assert.equal(main.length,50);
    return {name:"theme-"+i,mainDeck:main.map(c=>c.id),rushDeck:Array.from({length:9},(_,j)=>rush[i*9+j].id)};
  });
}

const base = new Set(["SP01-021","SP01-020","SP01-062","SP01-069","SP01-080","BP02-063","BP02-094","BP02-061","SD05-007","SD05-008"]);
const movers = new Set(["SP01-055","EB01-008"]);
export function exploreThemes(fallback,byId) {
  return (view,level)=>{
    const normal=fallback(view,level);
    if(!normal) return normal;
    const own=view.players[view.viewer];
    const no=c=>byId.get(c.definitionId).card_no;
    if(normal.type==="ACTIVATE_EFFECT"){
      if(normal.effectId!=="genius-burden" || view.activePlayer!==view.viewer) return normal;
      // Save Doom's response for the opposing turn.
      return fallback(view,level);
    }
    if(view.pendingDecision?.kind==="EFFECT_TARGETS"){
      const resume=view.pendingDecision.continuation;
      const effect=resume.effectId??resume.effect?.effectId;
      if(effect==="genius-burden" || effect==="hell-lord-mephisto-banish-draw"){
        const pick=view.decisionCards.find(c=>effect==="genius-burden" ? no(c)==="BP02-077" : no(c)==="SP01-015");
        if(pick) return {...normal,cardIds:[pick.instanceId]};
      }
    }
    if(view.pendingDecision?.kind==="SUMMON_DESTINATION"){
      const card=own.hand.find(c=>c.instanceId===view.pendingDecision.continuation.cardId);
      const zone=card && (base.has(no(card))?"zone:base":no(card)==="BP02-027"?"zone:rear":null);
      return zone && view.pendingDecision.choices.includes(zone) ? {...normal,cardIds:[zone]} : normal;
    }
    if(view.pendingDecision || view.flow.kind!=="ACTION") return normal;
    const calls=view.legalActions.filter(action=>action.type==="SUMMON_CHARACTER");
    const prefer=(number)=>calls.find(action=>own.hand.some(card=>card.instanceId===action.cardId && no(card)===number));
    for(const number of ["BP02-071","SP01-070","SP01-031","SD02-012","PB02-005"]){
      const action=prefer(number);
      const destination=action?.destinations.find(zone=>zone!=="base");
      if(destination && !action.requiresPayment) return {type:action.type,cardId:action.cardId,destination};
    }
    const shang=prefer("BP02-057");
    if(shang?.requiresPayment && own.baseCards.length && Object.values(view.players[1-view.viewer].field).flat().some(c=>c.effectiveRange>=4))
      return {type:shang.type,cardId:shang.cardId};
    for(const action of view.legalActions){
      const {type,cardId}=action;
      if(type==="MOVE_BATTLE_BASE"){
        const source=[...own.baseCards,...Object.values(own.field).flat()].find(c=>c.instanceId===cardId);
        if(source && movers.has(no(source))) return {type,cardId,from:action.from,destination:action.destinations[0]};
      }
      if(type!=="SUMMON_CHARACTER") continue;
      const card=own.hand.find(c=>c.instanceId===cardId);
      const destination=base.has(no(card))?"base":no(card)==="BP02-027"?"rear":null;
      if(!destination) continue;
      if(action.requiresPayment) return {type,cardId};
      if(action.destinations.includes(destination)) return {type,cardId,destination};
    }
    return normal;
  };
}
