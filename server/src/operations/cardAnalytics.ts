import type { CardLine, Outcome, StudyDetail, StudyGroup, StudyReport } from "@hero-rush/protocol";
import { effectNumberV2, type CardDatabase } from "@hero-rush/game-core";
import { handKeys } from "../facts/cardStudy.js";
import { rankedArchetypeLabelV2 } from "../matchmaking/rankedArchetypesV2.js";
import type { MatchPersistencePortV2 } from "../ports/matchPersistencePortV2.js";
import { InvalidStudy, readScope, studySample, type SeatSample, type StudyScope } from "./studyScope.js";

export function outcome(rows:SeatSample[],threshold:number):Outcome {
  const n=rows.length,wins=rows.reduce((sum,r)=>sum+Number(r.win),0);
  if(n<threshold)return {n,wins,rate:null,interval:null};
  const rate=wins/n,z=1.96,mid=(rate+z*z/(2*n))/(1+z*z/n);
  const d=z*Math.sqrt(rate*(1-rate)/n+z*z/(4*n*n))/(1+z*z/n);
  return {n,wins,rate,interval:[Math.max(0,mid-d),Math.min(1,mid+d)]};
}
function groups(rows:SeatSample[],threshold:number,keys:(row:SeatSample)=>string[]):StudyGroup[]{
  const index=new Map<string,SeatSample[]>();
  for(const row of rows)for(const key of keys(row)){
    const bucket=index.get(key)??[];
    bucket.push(row);index.set(key,bucket);
  }
  return [...index].map(([key,members])=>({key,games:new Set(members.map(m=>m.fact.matchId)).size,...outcome(members,threshold)}))
    .sort((a,b)=>b.n-a.n||a.key.localeCompare(b.key));
}
const complete=({fact}:SeatSample)=>fact.study&&!fact.study.incomplete&&fact.study.revision===fact.finalRevision;
function hand(row:SeatSample,no:string){
  const data=row.fact.study;
  if(complete(row)&&data?.opening!==3)return "idle";
  const tally=data?.seats[row.seat][no];
  if(tally&&handKeys.some(k=>tally.counts[k]>0))return "seen";
  return complete(row)?"unseen":"unknown";
}
function line(no:string,rows:SeatSample[],threshold:number):CardLine{
  const seen:SeatSample[]=[],unseen:SeatSample[]=[];
  let unknown=0,idle=0,placed=0,presented=0,observed=0,tracked=0;
  for(const r of rows){
    const {fact,seat}=r;
    const status=hand(r,no);
    if(status==="seen")seen.push(r);
    else if(status==="unseen")unseen.push(r);
    else if(status==="idle")idle++;
    else unknown++;
    if(complete(r)){
      tracked++;observed++;
      const c=fact.study!.seats[seat][no]?.counts;
      if(c?.placed)placed++;
      if(c?.presented)presented++;
    }else if(fact.observed){
      observed++;
      const has=(kind:"placed"|"effect")=>fact.observed!.some(e=>e.seat===seat&&e.kind===kind&&effectNumberV2(e.no)===no);
      if(has("placed"))placed++;
      if(has("effect"))presented++;
    }
  }
  return {no,carried:outcome(rows,threshold),seen:outcome(seen,threshold),unseen:outcome(unseen,threshold),
    participants:new Set(rows.map(r=>r.fact.players[r.seat].userId)).size,unknown,idle,placed,presented,observed,tracked};
}
const pair=(r:SeatSample)=>[r.deck+"/"+r.opponent+"/"+(r.first?"first":"second")];
function details(card:CardLine,rows:SeatSample[],threshold:number,scope:StudyScope,authorized:boolean):StudyDetail {
  const no=card.no,usage=new Map<string,StudyDetail["usage"][number]>();
  const evidence=new Map<string,StudyDetail["evidence"][number]>();
  for(const row of rows){
    const {seat,fact}=row,tally=fact.study?.seats[seat][no];
    if(complete(row)&&tally)for(const [key,count] of Object.entries(tally.counts)){
      const u=usage.get(key)??{key,count:0,seats:0,firstTurn:0};
      u.seats++;u.count+=count;u.firstTurn+=tally.first[key][0];usage.set(key,u);
    }
    if(scope.evidence!=="1")continue;
    const status=hand(row,no);
    if(scope.hand!=="all"&&scope.hand!==status)continue;
    if(scope.metric&&(!complete(row)||!tally?.counts[scope.metric]))continue;
    const reason=fact.finishReason;
    const id=authorized?fact.matchId+"/"+seat:status+"/"+reason;
    const point=scope.metric?tally?.first[scope.metric]:handKeys.map(k=>tally?.first[k]).filter(Boolean).sort((a,b)=>a![1]-b![1])[0];
    const item=evidence.get(id)??{reason,status,n:0,...(authorized?{matchId:fact.matchId,seat,point}:{})};
    item.n++;evidence.set(id,item);
  }
  const offset=(+scope.evidencePage-1)*30;
  return {line:card,usage:[...usage.values()],evidence:[...evidence.values()].slice(offset,offset+30),evidenceTotal:evidence.size,
    copies:groups(rows,threshold,r=>[String(r.copies.get(no))]),decks:groups(rows,threshold,r=>[r.deck]),
    partners:groups(rows,threshold,r=>[...r.copies.keys()].filter(k=>k!==no).map(k=>r.deck+"/"+k)).slice(0,30),
    pairs:groups(rows,threshold,pair),
    history:groups(rows,threshold,r=>{
      const d=new Date(r.fact.finishedAt);
      if(scope.period==="week")d.setUTCDate(d.getUTCDate()-(d.getUTCDay()+6)%7);
      return [d.toISOString().slice(0,10)];
    }).sort((a,b)=>b.key.localeCompare(a.key))};
}
export async function cardReport(store:MatchPersistencePortV2,catalog:CardDatabase,params:URLSearchParams,
  target:"global"|"cards"|string,authorized=false,signal?:AbortSignal):Promise<StudyReport>{
  const scope=readScope(params),threshold=Math.max(30,+scope.min);
  const catalogByNo=new Map(catalog.cards.filter(c=>c.card_type===1).map(c=>[effectNumberV2(c.card_no),c]));
  const single=target!=="cards"&&target!=="global";
  if((scope.color&&!Object.hasOwn(catalog.attributes,scope.color))||(single&&!catalogByNo.has(target)))throw new InvalidStudy();
  const asOf=new Date().toISOString();
  const {samples,...stats}=await studySample(store,catalog,scope,signal);
  if(scope.export&&(!scope.snapshot||scope.snapshot!==stats.snapshot))throw new InvalidStudy();
  const byNo=new Map<string,SeatSample[]>(),games=new Map(samples.map(s=>[s.fact.matchId,s.fact]));
  const archetypes:StudyReport["archetypes"]={},endings:Record<string,number>={};
  const numbers=new Set(scope.numbers.split(","));
  for(const r of samples){
    for(const k of [r.deck,r.opponent])archetypes[k]=rankedArchetypeLabelV2(k)??{zh:"未识别",en:"Unknown",th:"ไม่ทราบ"};
    if(target==="global")continue;
    for(const no of r.copies.keys()){
      const c=catalogByNo.get(no)!;
      if(single?no!==target:(scope.numbers&&!numbers.has(no))||(scope.level&&+scope.level!==c.cost)||(scope.color&&+scope.color!==c.attribute))continue;
      const bucket=byNo.get(no)??[];
      bucket.push(r);byNo.set(no,bucket);
    }
  }
  const lines=[...byNo].filter(([,r])=>r.length>=+scope.min).map(([no,r])=>line(no,r,threshold));
  const score=(r:CardLine)=>scope.sort==="no"?0:scope.sort==="wins"?r.carried.rate??-1:
    scope.sort==="seen"?r.seen.n:scope.sort==="unseen"?r.unseen.n:r.carried.n;
  lines.sort((a,b)=>score(b)-score(a)||a.no.localeCompare(b.no));
  const offset=(+scope.page-1)*30;
  let turns=0,disconnected=0,monitored=0,waits=0,totalWait=0;
  for(const f of games.values()){
    turns+=f.turnCount;
    endings[f.finishReason]=(endings[f.finishReason]??0)+1;
    for(const w of f.waitMs??[]){waits++;totalWait+=w;}
    if(f.disconnected!==undefined){monitored++;if(f.disconnected)disconnected++;}
  }
  const selected=byNo.get(target)??[];
  return {...stats,appliedScope:scope,asOf,threshold,archetypes,turns:games.size?turns/games.size:null,
    games:games.size,seats:samples.length,tracked:samples.filter(complete).length,disconnected,monitored,endings,
    participants:new Set(samples.map(s=>s.fact.players[s.seat].userId)).size,waits,waitMs:waits?totalWait/waits:null,
    first:outcome(samples.filter(s=>s.first),threshold),second:outcome(samples.filter(s=>!s.first),threshold),
    groups:groups(samples,threshold,r=>[r.deck]),pairs:target==="global"?groups(samples,threshold,pair):[],
    total:lines.length,rows:scope.export?lines:lines.slice(offset,offset+30),
    ...(single?{detail:details(line(target,selected,threshold),selected,threshold,scope,authorized)}:{})};
}
