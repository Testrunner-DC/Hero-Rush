import type {MatchFactV2} from "../facts/matchFactsV2.js";
import type {MatchPersistencePortV2} from "../ports/matchPersistencePortV2.js";
import {classifyRankedDeckV2,rankedArchetypeLabelV2,rankedPrintsV2} from "../matchmaking/rankedArchetypesV2.js";
import {effectNumberV2,type CardDatabase} from "@hero-rush/game-core";

export function analyze(facts:MatchFactV2[],catalog:CardDatabase){
  const prints=rankedPrintsV2(catalog);
  const byKey=new Map<string,MatchFactV2[]>();
  const seen=new Set<string>();
  for(const fact of facts){
    if(!["ranked","casual","private"].includes(fact.mode)||seen.has(fact.matchId))continue;
    seen.add(fact.matchId);
    const key=[fact.mode,fact.engineVersion,fact.rulesetVersion,fact.cardDataVersion].join(" · ");
    const items=byKey.get(key)??[];
    items.push(fact);byKey.set(key,items);
  }
  return [...byKey].map(([key,items])=>{
    const dates=new Map<string,Set<string>>();
    const waits:number[]=[];
    const totals=new Map<string,number>();
    const cards=new Map<string,{name:string;no:string;carried:number;placed:number;presented:number;observed:number}>();
    const opponents=new Map<string,{name:string;games:number;wins:number;draws:number}>();
    let first=0,second=0,complete=0,turns=0,known=0,dropped=0,tracked=0;
    for(const f of items){
      if(f.finishReason==="surrender" || f.finishReason==="game_rule")complete++;
      if(f.disconnected!==undefined){tracked++;if(f.disconnected)dropped++;}
      if(f.waitMs)waits.push(...f.waitMs);
      turns+=f.turnCount;
      const types=f.players.map(p=>p.rankedDeck?.id??classifyRankedDeckV2(p.deckSnapshot.mainDeck,prints)?.id??"unknown");
      const labels=types.map(id=>rankedArchetypeLabelV2(id)?.zh??"未识别");
      for(const p of f.players){
        const days=dates.get(p.userId)??new Set<string>();
        days.add(f.finishedAt.slice(0,10));dates.set(p.userId,days);
        const win=f.winnerSeat===p.seat;
        if(win){if(p.firstPlayer)first++;else second++;}
        const name=labels[p.seat],pair=name+" → "+labels[1-p.seat];
        const cell=opponents.get(pair)??{name:pair,games:0,wins:0,draws:0};
        cell.games++;
        if(win)cell.wins++;
        if(f.winnerSeat===null)cell.draws++;
        opponents.set(pair,cell);
        const deck=p.deckSnapshot.mainDeck.map(id=>prints.get(id)?.number);
        if(deck.length!==50||deck.some(no=>!no))continue;
        known++;
        for(const label of ["全部",name])totals.set(label,(totals.get(label)??0)+1);
        for(const no of new Set(deck)){
          if(!no)continue;
          for(const label of ["全部",name]){
            const id=label+":"+no;
            const row=cards.get(id)??{name:label,no,carried:0,placed:0,presented:0,observed:0};
            row.carried++;
            if(f.study?.version===1&&!f.study.incomplete&&f.study.revision===f.finalRevision){
              row.observed++;
              const counts=f.study.seats[p.seat][no]?.counts;
              if(counts?.placed)row.placed++;
              if(counts?.presented)row.presented++;
            }else if(f.observed){
              row.observed++;
              const actions=f.observed.filter(a=>a.seat===p.seat && effectNumberV2(a.no)===no);
              if(actions.some(a=>a.kind==="placed"))row.placed++;
              if(actions.some(a=>a.kind==="effect"))row.presented++;
            }
            cards.set(id,row);
          }
        }
      }
    }
    return {key,games:items.length,participants:dates.size,returning:[...dates.values()].filter(d=>d.size>1).length,
      complete,tracked,dropped,first,second,turns,known,waitSeats:waits.length,waitMs:waits.reduce((a,b)=>a+b,0),
      matrix:[...opponents.values()],cards:[...cards.values()].map(row=>({...row,total:totals.get(row.name)!})).sort((a,b)=>b.carried-a.carried)};
  });
}

export async function operationSample(store:MatchPersistencePortV2,catalog:CardDatabase){
  const page=await store.loadMatchFacts({limit:501});
  const facts=page.slice(0,500);
  const excluded=new Set<string>();
  for(let start=0;start<facts.length;start+=100){
    const ids=facts.slice(start,start+100).filter(f=>f.mode==="ranked").map(f=>f.matchId);
    if(!ids.length)continue;
    const latest=new Map((await store.reviews.list(ids)).reverse().map(d=>[d.match_id,d.state]));
    for(const [id,state] of latest)if(state!=="valid")excluded.add(id);
  }
  return {sample:facts.length,truncated:page.length>500,excluded:excluded.size,
    groups:analyze(facts.filter(f=>!excluded.has(f.matchId)),catalog)};
}
