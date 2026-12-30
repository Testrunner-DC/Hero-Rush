import { createHash } from "node:crypto";
import { CARD_DATA_VERSION_V2, ENGINE_VERSION_V2, RULESET_VERSION_V2, type CardDatabase } from "@hero-rush/game-core";
import type { MatchFactV2 } from "../facts/matchFactsV2.js";
import type { MatchPersistencePortV2 } from "../ports/matchPersistencePortV2.js";
import { classifyRankedDeckV2, rankedArchetypeLabelV2, rankedPrintsV2, RANKED_ARCHETYPE_VERSION_V2 } from "../matchmaking/rankedArchetypesV2.js";

export class InvalidStudy extends Error {}
const current=[ENGINE_VERSION_V2,RULESET_VERSION_V2,CARD_DATA_VERSION_V2,RANKED_ARCHETYPE_VERSION_V2].join(" · ");
export function readScope(q:URLSearchParams) {
  const day=(shift:number)=>new Date(Date.now()+shift*86400000).toISOString().slice(0,10);
  const scope={mode:"ranked",from:day(-13),to:day(1),version:current,deck:"",seat:"all",mirror:"all",
    min:"10",page:"1",sort:"carried",period:"day",evidence:"0",metric:"",evidencePage:"1",hand:"all",color:"",level:"",numbers:"",export:"",snapshot:""};
  for(const [k,v] of q) {
    if(!Object.hasOwn(scope,k)||q.getAll(k).length!==1||v.length>(k==="numbers"?6000:160))throw new InvalidStudy();
    scope[k as keyof typeof scope]=v;
  }
  const {from,to,mode,deck,min,page,seat,mirror,sort,period,hand,color,level,evidencePage}=scope;
  const date=(v:string)=>/^\d{4}-\d\d-\d\d$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().startsWith(v);
  if(!["0","1"].includes(scope.evidence)||!date(from)||!date(to)||to<=from||Date.parse(to)-Date.parse(from)>90*86400000||
    !["ranked","private","casual","tournament"].includes(mode)||!["first","second","all"].includes(seat)||
    !["all","exclude"].includes(mirror)||!["carried","seen","unseen","wins","no"].includes(sort)||
    !["day","week"].includes(period)||!["all","seen","unseen","unknown","idle"].includes(hand)||
    (deck&&deck!=="unknown"&&!rankedArchetypeLabelV2(deck))||!/^\d{1,5}$/.test(min)||+min<1||
    ![page,evidencePage].every(p=>/^[1-9]\d{0,4}$/.test(p))||!/^\d{0,2}$/.test(color)||!/^([1-6])?$/.test(level)||
    !["","csv"].includes(scope.export)) throw new InvalidStudy();
  return scope;
}
export type StudyScope=ReturnType<typeof readScope>;
export interface SeatSample {
  fact:MatchFactV2; seat:0|1; deck:string; opponent:string; copies:Map<string,number>; win:boolean; first:boolean;
}

// Read in stable order. A capped range is always identified as a sample.
export async function studySample(store:MatchPersistencePortV2,catalog:CardDatabase,scope:StudyScope,signal?:AbortSignal){
  const mode=scope.mode==="tournament"?"private":scope.mode;
  const tables=mode==="private"?new Set((await store.tournaments.list()).flatMap(d=>d.tables.map(t=>t.match))):null;
  const archive={mode,from:new Date(scope.from).toISOString(),to:new Date(scope.to).toISOString()};
  const prints=rankedPrintsV2(catalog);
  const rush=new Set(catalog.cards.filter(c=>c.card_type===2).map(c=>c.id));
  const versions=new Set([current]),seen=new Set<string>(),excluded:Record<string,number>={};
  const hash=createHash("sha256");
  const {snapshot:_snapshot,export:_export,page:_page,...filters}=scope;
  hash.update(JSON.stringify(filters));
  const omit=(key:string)=>{excluded[key]=(excluded[key]??0)+1;};
  const samples:SeatSample[]=[];
  let before:{finishedAt:string;matchId:string}|undefined,scanned=0,truncated=false;
  for(;;){
    signal?.throwIfAborted();
    const page=await store.loadMatchFacts({archive,before,limit:100});
    signal?.throwIfAborted();
    if(!page.length)break;
    if(scanned>=5000){truncated=true;break;}
    const reviews=scope.mode==="ranked"?await store.reviews.list(page.map(f=>f.matchId)):[];
    signal?.throwIfAborted();
    const latest=new Map(reviews.reverse().map(r=>[r.match_id,r.state]));
    for(const fact of page){
      scanned++;
      const {matchId,players,winnerSeat,finishReason}=fact;
      hash.update(JSON.stringify([matchId,fact.finalStateHash,fact.finishedAt,latest.get(matchId),tables?.has(matchId)]));
      if(seen.has(matchId)){omit("duplicate");continue;}
      seen.add(matchId);
      if(fact.schemaVersion!==1||fact.mode!==mode||fact.finishedAt<archive.from||fact.finishedAt>=archive.to||
        (fact.study && fact.study.version!==1)){omit("invalid");continue;}
      if(tables&&(scope.mode==="tournament")!==tables.has(matchId)){omit("otherMode");continue;}
      if(!["game_rule","surrender"].includes(finishReason)){omit(finishReason);continue;}
      if(winnerSeat!==0&&winnerSeat!==1){omit("unsettled");continue;}
      if(latest.has(matchId)&&latest.get(matchId)!=="valid"){omit("review");continue;}
      if(players?.length!==2||players.some((p,i)=>p.seat!==i||!p.userId||p.deckSnapshot?.mainDeck?.length!==50||
         p.deckSnapshot.rushDeck?.length!==9||p.deckSnapshot.rushDeck.some(id=>!rush.has(id))||
         p.deckSnapshot.mainDeck.some(id=>!prints.has(id)))||players[0].firstPlayer===players[1].firstPlayer){omit("deck");continue;}
      const types=players.map(p=>p.rankedDeck??classifyRankedDeckV2(p.deckSnapshot.mainDeck,prints));
      const v=types.map(t=>t?.version??RANKED_ARCHETYPE_VERSION_V2);
      if(v[0]!==v[1]){omit("invalid");continue;}
      const version=[fact.engineVersion,fact.rulesetVersion,fact.cardDataVersion,v[0]].join(" · ");
      versions.add(version);
      if(version!==scope.version){omit("version");continue;}
      const decks=types.map(t=>t?.id??"unknown");
      if(scope.mirror==="exclude"&&decks[0]===decks[1]&&decks[0]!=="unknown"){omit("mirror");continue;}
      for(const {seat,firstPlayer,deckSnapshot} of players){
        if((scope.deck&&scope.deck!==decks[seat])||(scope.seat!=="all"&&firstPlayer!==(scope.seat==="first")))continue;
        const copies=new Map<string,number>();
        for(const id of deckSnapshot.mainDeck){
          const no=prints.get(id)!.number;
          copies.set(no,(copies.get(no)??0)+1);
        }
        samples.push({fact,seat,first:firstPlayer,win:seat===winnerSeat,deck:decks[seat],opponent:decks[1-seat],copies});
      }
    }
    if(page.length<100)break;
    const {finishedAt,matchId}=page[page.length-1];
    if(before?.matchId===matchId)throw Error("Non-advancing study cursor");
    before={finishedAt,matchId};
  }
  if(!versions.has(scope.version)&&!/^.{1,80} · .{1,40} · .{1,60} · [0-9]+$/.test(scope.version))throw new InvalidStudy();
  return {samples,scanned,excluded,versions:[...versions],truncated,snapshot:hash.digest("hex")};
}
