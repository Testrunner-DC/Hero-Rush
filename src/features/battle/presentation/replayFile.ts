import {avatar,back} from "../../../utils/outfit";
import { printNumber, visitReplayPoints, type ReplayBoardFrameV2 } from "@hero-rush/protocol";
import { RULESET_VERSION_V2, ENGINE_VERSION_V2, CARD_DATA_VERSION_V2 } from "@hero-rush/game-core/client";
import type { ReplayDocumentV2 } from "../../../transport/http/replayApi";

export const maxReplayBytes=4*1024*1024;
function check(ok:unknown):asserts ok {
  if(!ok) throw Error("录像文件损坏或格式不正确");
}
function number(value:unknown,max=1000000){
  check(typeof value==="number" && Number.isSafeInteger(value) && value>=0 && value<=max);
  return value;
}
function cleanFrame(frame:ReplayBoardFrameV2,index:number):ReplayBoardFrameV2{
  check(frame?.step===index && Array.isArray(frame.sides) && frame.sides.length===2);
  const cards=(faces:ReplayBoardFrameV2["sides"][number]["base"])=>{
    check(Array.isArray(faces) && faces.length<=59);
    return faces.map(face=>{
      const [id,power]=face;
      check(printNumber(id) && Number.isSafeInteger(power));
      return [id,power] as const;
    });
  };
  return {step:index,turn:number(frame.turn),active:number(frame.active,1) as 0|1,
    sides:frame.sides.map(side=>({
      ...(side.appearance&&{appearance:{
        ...(avatar(side.appearance.avatar)&&{avatar:side.appearance.avatar}),
        ...(back(side.appearance.main,"main")&&{main:side.appearance.main}),
        ...(back(side.appearance.rush,"rush")&&{rush:side.appearance.rush})
      }}),
      deck:number(side.deck),hand:number(side.hand),covered:number(side.covered),
      rush:number(side.rush),retreat:number(side.retreat),base:cards(side.base),rear:cards(side.rear),
      vanguard:cards(side.vanguard),flankLeft:cards(side.flankLeft),flankRight:cards(side.flankRight)
    }))};
}

// Rebuild every field: never copy finalView, instance handles, raw commands, private lists or opaque extras.
function publicRecord(doc:ReplayDocumentV2){
  const f=doc?.fact;
  if(doc?.replaySchemaVersion!==1 || f?.engineVersion!==ENGINE_VERSION_V2 ||
     f.rulesetVersion!==RULESET_VERSION_V2 || f.cardDataVersion!==CARD_DATA_VERSION_V2)
    throw Error("录像版本不符，请使用当前规则、引擎和卡牌版本的录像");
  check(typeof f.matchId==="string" && /^[a-zA-Z0-9_-]{1,160}$/.test(f.matchId) &&
    Array.isArray(f.players) && f.players.length===2 && ["casual","ranked","private"].includes(f.mode) &&
    ["game_rule","surrender","disconnect_timeout","action_timeout","recovery_timeout"].includes(f.finishReason));
  const fact={
    matchId:f.matchId,mode:f.mode,finishReason:f.finishReason,viewerSeat:null,
    finishedAt:new Date(f.finishedAt).toISOString(),engineVersion:f.engineVersion,
    rulesetVersion:f.rulesetVersion,cardDataVersion:f.cardDataVersion,finalRevision:number(f.finalRevision),
    winnerSeat:f.winnerSeat===null?null:number(f.winnerSeat,1) as 0|1,turnCount:number(f.turnCount),
    players:f.players.map((p,i)=>{
      check(p.seat===i && typeof p.displayName==="string" && p.displayName.length<=128);
      return {seat:p.seat,displayName:p.displayName,firstPlayer:p.firstPlayer===true};
    })
  };
  check(Array.isArray(doc.events) && doc.events.length<=20000 && doc.events.every(Array.isArray));
  const events:ReplayDocumentV2["events"]=doc.events.map(()=>[]);
  visitReplayPoints(doc.events,({type,step},raw)=>{
    const row:Record<string,unknown>={type};
    for(const key of ["actor","firstPlayer","attacker","nextActor","winner"])
      if(raw[key]===0||raw[key]===1) row[key]=raw[key];
    for(const key of ["drawnCount","replacedCount","rushCount"])
      if(raw[key]!=null)row[key]=number(raw[key]);
    for(const key of ["from","destination"])
      if(["rear","vanguard","flankLeft","flankRight","base"].includes(raw[key] as string))row[key]=raw[key];
    if(raw.tied===true)row.tied=true;
    if(type==="EFFECT_PRESENTED" && printNumber(raw.definitionId))row.definitionId=raw.definitionId;
    if(type==="CARDS_REVEALED" && Array.isArray(raw.cards))
      row.cards=raw.cards.filter(c=>printNumber(c?.definitionId)).map(c=>({definitionId:c.definitionId}));
    events[step-1].push(row);
  });
  if(doc.frames!==undefined)check(Array.isArray(doc.frames)&&doc.frames.length===events.length+1);
  return {replaySchemaVersion:1 as const,fact,events,frames:doc.frames?.map(cleanFrame)};
}
export function writeReplay(doc:ReplayDocumentV2,position:number,marks:number[]){
  check(doc.viewpoint==="player" || doc.viewpoint==="public");
  const record=publicRecord(doc);
  const size=record.events.reduce((n,b)=>n+b.length,0);
  check(Array.isArray(marks)&&marks.length<=100);
  const json=JSON.stringify({record,position:number(position,size),marks:marks.map(n=>number(n,size))});
  check(new TextEncoder().encode(json).length<=maxReplayBytes);
  return json;
}
export function readReplay(text:string){
  check(new TextEncoder().encode(text).length<=maxReplayBytes);
  const {record,position,marks}=JSON.parse(text);
  const safe=publicRecord(record);
  const size=safe.events.reduce((n,b)=>n+b.length,0);
  check(Array.isArray(marks)&&marks.length<=100);
  const replay:ReplayDocumentV2={...safe,viewpoint:"public",finalView:null};
  return {replay,position:number(position,size),marks:marks.map(n=>number(n,size))};
}

export function battleReport(doc:ReplayDocumentV2){
  const sides=doc.fact.players.map(p=>({name:p.displayName,summons:0,attacks:0,hits:0,rush:0}));
  const turns:{turn:number;step:number;event:number}[]=[];
  let last=0;
  visitReplayPoints(doc.events,({turn,type,step,event},raw)=>{
    if(turn!==last){turns.push({turn,step,event});last=turn;}
    const seat=type==="BREACH_HIT"?raw.attacker:raw.actor;
    if(seat!==0 && seat!==1)return;
    if(type==="CHARACTER_SUMMONED") sides[seat].summons++;
    if(type==="ATTACK_DECLARED") sides[seat].attacks++;
    if(type==="BREACH_HIT"){sides[seat].hits++;sides[seat].rush+=raw.rushCount===2?2:1;}
  });
  const changes:{step:number;score:string}[]=[];
  doc.frames?.forEach((frame,i)=>{
    if(i && frame.sides.some((s,k)=>s.rush!==doc.frames![i-1].sides[k].rush))
      changes.push({step:i,score:frame.sides.map(s=>s.rush).join(":")});
    frame.sides.forEach((s,k)=>{sides[k].rush=s.rush;});
  });
  return {sides,turns,changes};
}
