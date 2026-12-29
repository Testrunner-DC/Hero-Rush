import type { MatchPersistencePortV2 } from "../ports/matchPersistencePortV2.js";
export type Decision={match_id:string;actor:string;action:"appeal"|"hold"|"void"|"restore"|"confirm";
  state:"hold"|"void"|"valid";version:number;reason:string;created_at:string};
export interface RankReviews {
  list(ids?:string[]):Promise<Decision[]>;
  append(row:Decision):Promise<void>;
}
export async function review(store:MatchPersistencePortV2,actor:string,staff:boolean,input:Record<string,unknown>){
  const {matchId,action,version}=input;
  if(typeof matchId!=="string" || !/^[a-zA-Z0-9-]{1,80}$/.test(matchId))throw Error();
  const [fact]=await store.loadMatchFacts({limit:1,archive:{matchId}});
  if(!fact || fact.mode!=="ranked" || (!staff && !fact.players.some(p=>p.userId===actor)))throw Error();
  const rows=await store.reviews.list([matchId]);
  const current=rows[0];
  if(action!=="read"){
    const reason=typeof input.reason==="string"?input.reason.trim():"";
    if(version!==(current?.version??0) || !reason || reason.length>300)throw Error();
    if(staff){
      if(action!=="hold" && action!=="void" && action!=="restore" && action!=="confirm") throw Error();
      if(action==="confirm" && current?.action!=="appeal")throw Error();
    }else if(action!=="appeal" || current?.action==="appeal" ||
      rows.some(row=>row.action==="appeal" && row.actor===actor))throw Error();
    const row:Decision={match_id:matchId,actor,version:Number(version)+1,reason,
      action:action as Decision["action"],created_at:new Date().toISOString(),
      state:action==="hold"||action==="void"?action:action==="restore"?"valid":current?.state??"valid"};
    await store.reviews.append(row);
    rows.unshift(row);
  }
  return staff?rows:rows.map(({action,created_at,version,state})=>({action,created_at,version,state}));
}
