import type {MatchFactV2} from "../facts/matchFactsV2.js";
import type {MatchPersistencePortV2} from "../ports/matchPersistencePortV2.js";
import type {EventDoc,EventStore} from "./event.js";

function pending(d:EventDoc,t:EventDoc["tables"][number]){
  return d.phase==="playing"&&t.round===d.round&&t.match&&t.players.length===2
    &&!t.paused&&!t.appeal&&!t.winner&&!t.needsRuling;
}

// Only committed match facts enter this path, never a player or judge request.
export function recordFinish(d:EventDoc,fact:MatchFactV2){
  const table=d.tables.find(t=>t.match===fact.matchId);
  if(!table||!pending(d,table)||fact.mode!=="private")return false;
  if(!table.players.every((id,seat)=>fact.players.some(p=>p.seat===seat&&p.userId===id)))return false;
  const winner=fact.winnerSeat===null?undefined:table.players[fact.winnerSeat];
  if(winner)table.winner=winner;
  else table.needsRuling=true;
  d.version++;
  d.log.push({at:Date.parse(fact.finishedAt),by:"system",action:winner?"result":"review",no:table.no});
  return true;
}

export async function settleTable(store:EventStore,id:string,fact:MatchFactV2,initial?:EventDoc){
  for(let attempt=0;attempt<5;attempt++){
    const d=initial??(await store.list(fact.players[0].userId)).find(x=>x.id===id);
    if(!d||d.id!==id||!recordFinish(d,fact))return d;
    if(await store.save(d))return d;
    initial=undefined;
  }
  throw Error("Tournament result write conflict");
}

// Recover the gap between durable match completion and tournament persistence.
export async function recoverResults(port:MatchPersistencePortV2,docs:EventDoc[],live:(id:string)=>boolean){
  for(const [index,d] of docs.entries()){
    for(const table of d.tables){
      if(!pending(d,table)||!table.match||live(table.match))continue;
      const [fact]=await port.loadMatchFacts({archive:{matchId:table.match},limit:1});
      if(!fact)continue;
      const saved=await settleTable(port.tournaments,d.id,fact,docs[index]);
      if(saved)docs[index]=saved;
    }
  }
}
