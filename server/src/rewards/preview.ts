import type {MatchFactV2} from "../facts/matchFactsV2.js";
import {pool,type Catalog,type Play,type Quest} from "./pool.js";

// Pure calculation shared by the shadow service and the offline simulator.
export const draftPrices = {standard:80,premium:120,randomAvatar:200,pack:600,rushPack:180,rushLow:80,rushHigh:120,backPair:1200,randomBack:1800,MR:200,SEC:400} as const;

const dayMs=86400000;
const offset=8*3600000;
const isoDay=(ms:number)=>new Date(ms).toISOString().slice(0,10);
export function periodOf(ms:number){
  const local=ms+offset;
  const day=Math.floor(local/dayMs)*dayMs;
  const monday=day-((new Date(local).getUTCDay()+6)%7)*dayMs;
  return {day:isoDay(day),week:isoDay(monday),weekStart:monday-offset,weekEnd:monday-offset+7*dayMs};
}

type Fact=Pick<MatchFactV2,"matchId"|"mode"|"finishReason"|"turnCount"|"winnerSeat"|"finishedAt"|"cardUsage">&{
  players:readonly [Pick<MatchFactV2["players"][0],"userId"|"seat">,Pick<MatchFactV2["players"][1],"userId"|"seat">];
};
export type ReviewedMatch={fact:Fact;state:"valid"|"hold"|"void"};
const account=(id:string)=>!!id.trim()&&!id.startsWith("guest:");
function contribution(f:Fact,user:string){
  if((f.mode!=="casual"&&f.mode!=="ranked")||!f.matchId||!account(user))return;
  const seat=f.players.findIndex(p=>p.userId===user);
  if(seat<0||f.players.some((p,i)=>!account(p.userId)||p.seat!==i)||f.players[0].userId===f.players[1].userId)return;
  const playedOut=f.finishReason==="game_rule";
  const opponentConceded=f.finishReason==="surrender"&&f.winnerSeat===seat&&f.turnCount>=4;
  if(!playedOut&&!opponentConceded)return;
  const actions=f.cardUsage.filter(c=>c.seat===seat&&Number.isSafeInteger(c.count)&&c.count>0);
  return {opponent:f.players[1-seat].userId,actions};
}

export interface Assignment{
  slot:string;quest:Quest;start:number;end:number;replacedAt?:number;
}
export type Journal={owner:string;items:Assignment[];ticks:string[]};

function pick(seed:string,options:Quest[]){
  if(!options.length)throw Error("没有可选任务");
  let n=0;
  for(const c of seed)n=(Math.imul(n,31)+c.charCodeAt(0))>>>0;
  return options[n%options.length];
}
function draw(log:Journal,lane:Quest["lane"],at:number,active:Assignment[],slot:string,old?:Quest){
  const period=periodOf(at);
  const same=active.filter(i=>(i.quest.lane==="day")===(lane==="day"));
  const used=new Set(same.map(i=>i.quest.family));
  const options=pool.filter(q=>q.lane===lane&&!used.has(q.family)&&(!old||q.points===old.points));
  const last=log.items.filter(i=>i.quest.lane===lane).slice(-2);
  const fresh=options.filter(q=>!last.some(i=>i.quest.id===q.id));
  const candidates=fresh.length?fresh:options;
  // Prefer a broadly playable reroll over the recency filter.
  const easy=new Set(["contact","attack","base","summon","setup","journey","initiative","assault","support","build","lineup","speed"]);
  const simple=options.filter(q=>easy.has(q.id));
  const quest=pick([log.owner,period.day,slot,old?.id??"new"].join("/"),
    old&&simple.length?simple:candidates);
  return {slot,quest,start:at,end:lane==="day"?Infinity:period.weekEnd};
}

export function evaluate(log:Journal,asOf:number,rows:readonly ReviewedMatch[],cards:Catalog,trackedMatch?:string){
  const seen=new Set<string>(),pairs=new Map<string,number>();
  const plays:{at:number;match:string;play:Play}[]=[];
  const ordered=rows.map(row=>({...row,at:Date.parse(row.fact.finishedAt)}))
    .filter(r=>r.at<=asOf)
    .sort((x,y)=>x.at-y.at||x.fact.matchId.localeCompare(y.fact.matchId));
  for(const {fact,at,state} of ordered){
    if(state!=="valid"||seen.has(fact.matchId))continue;
    seen.add(fact.matchId);
    const c=contribution(fact,log.owner);
    if(!c)continue;
    const day=periodOf(at).day,key=day+"/"+c.opponent;
    const count=pairs.get(key)??0;
    if(count>=2)continue;
    pairs.set(key,count+1);
    plays.push({at,match:fact.matchId,play:{day,...c}});
  }
  return log.items.filter(i=>i.start<=asOf).map(item=>{
    const {quest,start,end,replacedAt}=item;
    const eligible=plays.filter(p=>p.at>=start&&p.at<end&&(replacedAt===undefined||p.at<replacedAt));
    const inputs=eligible.map(p=>p.play);
    const current=Math.min(quest.goal,quest.count(inputs,cards));
    const retired=replacedAt!==undefined&&replacedAt<=asOf;
    const earned=!retired&&current===quest.goal?quest.points:0;
    let match:string|undefined;
    if(earned){
      let lo=1,hi=inputs.length;
      while(lo<hi){
        const mid=Math.floor((lo+hi)/2);
        if(quest.count(inputs.slice(0,mid),cards)>=quest.goal)hi=mid;else lo=mid+1;
      }
      match=eligible[lo-1]?.match;
    }
    const playedHere=trackedMatch?eligible.findIndex(play=>play.match===trackedMatch):-1;
    let progress:{id:string;title:string;before:number;current:number;goal:number;points:number}|undefined;
    if(playedHere>=0){
      const before=Math.min(quest.goal,quest.count(inputs.slice(0,playedHere),cards));
      const after=Math.min(quest.goal,quest.count(inputs.slice(0,playedHere+1),cards));
      if(after>before)progress={id:quest.id,title:quest.title,before,current:after,goal:quest.goal,points:match===trackedMatch?earned:0};
    }
    return {item,current,earned,match,progress,active:!retired&&!earned&&asOf<end};
  });
}

// Call once per local midnight, including offline days. Never regenerate an issued slot on review.
export function issue(log:Journal,at:number,rows:readonly ReviewedMatch[],cards:Catalog):Journal{
  const {day,week}=periodOf(at);
  if(log.ticks.includes(day))return log;
  if(log.ticks.some(d=>d>day))throw Error("发放顺序错误");
  const previous=evaluate(log,at-1,rows,cards);
  const active=previous.filter(x=>x.active&&x.item.end>at).map(x=>x.item);
  const finished=new Set(previous.filter(x=>x.earned).map(x=>x.item));
  const items=log.items.map(i=>i.quest.lane==="day"&&i.end>at&&finished.has(i)?{...i,end:at}:i);
  const next={...log,items,ticks:[...log.ticks,day]};
  if(active.filter(i=>i.quest.lane==="day").length<3){
    next.items.push(draw(next,"day",at,active,"day/"+day));
  }
  for(const lane of ["campaign","tactics","explore"] as const){
    const slot=lane+"/"+week;
    if(next.items.some(i=>i.slot===slot))continue;
    const item=draw(next,lane,at,active,slot);
    next.items.push(item);active.push(item);
  }
  return next;
}

export function reroll(log:Journal,slot:string,at:number,rows:readonly ReviewedMatch[],cards:Catalog):Journal{
  const active=evaluate(log,at,rows,cards).filter(x=>x.active).map(x=>x.item);
  const item=active.find(i=>i.slot===slot);
  const day=periodOf(at).day;
  if(!item||log.ticks.at(-1)!==day)throw Error("任务不可替换");
  const daily=item.quest.lane==="day";
  if(log.items.some(i=>i.replacedAt!==undefined&&periodOf(i.replacedAt).day===day&&(i.quest.lane==="day")===daily)){
    throw Error("本日次数已用完");
  }
  const replacement=draw(log,item.quest.lane,at,active,slot,item.quest);
  return {...log,items:[...log.items.map(i=>i===item?{...i,replacedAt:at}:i),replacement]};
}
