import {randomUUID} from "node:crypto";
import type {ValidatedDeckV2} from "../matchmaking/deckValidationV2.js";

type Player={id:string;name:string;locked:ValidatedDeckV2;ready:boolean;drop:boolean};
type Table={no:number;round:number;players:string[];winner?:string;match?:string;paused?:boolean;appeal?:string;note?:string;cast?:string;needsRuling?:boolean};
export type EventDoc={
 id:string;version:number;title:string;format:"swiss"|"knockout";round:number;limit:number;
 phase:"open"|"playing"|"closed";broadcast:boolean;players:Player[];tables:Table[];
 log:{by:string;at:number;action:string;no?:number;note?:string}[]; awards:{player:string;title:string;id:string}[];
};
export interface EventStore{
 list(playerId?:string):Promise<EventDoc[]>;
 readNotices(playerId:string,ids:string[],mark?:string[]):Promise<Set<string>>;
 save(doc:EventDoc):Promise<boolean>;
}
export function memoryEvents():EventStore{
 const docs=new Map<string,EventDoc>();
 const receipts=new Map<string,Set<string>>();
 return {
  list:async player=>structuredClone([...docs.values()].filter(d=>!player||d.players.some(p=>p.id===player))),
  readNotices:async(player,ids,mark=[])=>{
   const seen=receipts.get(player)??new Set<string>();
   for(const id of mark)seen.add(id);
   if(mark.length)receipts.set(player,seen);
   return new Set(ids.filter(id=>seen.has(id)));
  },
  save:async doc=>{
   if((docs.get(doc.id)?.version??0)!==doc.version-1)return false;
   const taken=new Set([...docs.values()].filter(d=>d.id!==doc.id).flatMap(d=>d.tables.map(t=>t.match)));
   if(doc.tables.some(t=>t.match&&taken.has(t.match)))return false;
   docs.set(doc.id,structuredClone(doc));return true;
  }
 };
}
export class EventError extends Error{}
export function requireEvent(ok:unknown,msg="当前状态不允许此操作"):asserts ok{
 if(!ok)throw new EventError(msg);
}
export function standings(d:EventDoc){
 const wins=(id:string)=>d.tables.filter(t=>t.winner===id).length;
 return d.players.filter(p=>p.ready).map(p=>{
  const games=d.tables.filter(t=>t.players.includes(p.id));
  return {id:p.id,score:wins(p.id),tie:games.reduce((n,t)=>n+wins(t.players.find(id=>id!==p.id)??""),0),
   last:Math.max(0,...games.map(t=>t.round+(t.winner===p.id?1:0))),drop:p.drop};
 }).sort((a,b)=>Number(a.drop)-Number(b.drop)||(d.format==="knockout"?b.last-a.last:0)||b.score-a.score||b.tie-a.tie||a.id.localeCompare(b.id));
}
function live(d:EventDoc){
 return standings(d).filter(p=>!p.drop&&(d.format==="swiss"||!d.round||d.tables.some(t=>t.round===d.round&&t.winner===p.id))).map(p=>p.id);
}
function complete(d:EventDoc){
 return d.tables.every(t=>t.winner&&!t.paused&&!t.appeal);
}
function pair(d:EventDoc){
 const ids=live(d);
 requireEvent(ids.length>=2&&complete(d)&&(d.format!=="swiss"||d.round<d.limit),"人数不足、尚有争议或需结赛");
 d.phase="playing";d.round++;
 const add=(players:string[])=>d.tables.push({players,round:d.round,no:d.tables.length+1,
   winner:players.length===1?players[0]:undefined});
 const byes=d.format==="swiss"?ids.length%2:2**Math.ceil(Math.log2(ids.length))-ids.length;
 for(let i=0;i<byes;i++){
   const eligible=ids.filter(id=>!d.tables.some(t=>t.players.length===1&&t.winner===id));
   const id=(d.format==="swiss"?eligible[eligible.length-1]:eligible[0])??ids[ids.length-1];
   ids.splice(ids.indexOf(id),1);add([id]);
 }
 while(ids.length){
  const first=ids.shift()!;
  const played=(id:string)=>d.tables.some(t=>t.players.includes(id)&&t.players.includes(first));
  const next=d.format==="swiss"?ids.findIndex(id=>!played(id)):ids.length-1;
  add([first,ids.splice(Math.max(0,next),1)[0]]);
 }
}
export type Actor={id:string;name:string;staff:boolean};
export type Intent={action:string;id?:string;version?:number;title?:string;format?:string;broadcast?:boolean;
 no?:number;reason?:string;winner?:string;read?:string[];deck?:string[];rushDeck?:string[];limit?:number};
export function createEvent(b:Intent,staff:boolean):EventDoc{
 requireEvent(staff&&typeof b.title==="string"&&b.title.trim().length>0&&b.title.length<=60);
 requireEvent(b.format==="swiss"||b.format==="knockout");
 requireEvent(Number.isInteger(b.limit)&&b.limit! >= 1&&b.limit! <= 8);
 return {id:randomUUID(),title:b.title.trim(),phase:"open",broadcast:b.broadcast===true,version:0,format:b.format,
   round:0,limit:b.limit!,players:[],log:[],tables:[],awards:[]};
}

export function update(d:EventDoc,a:Actor,b:Intent,input:{deck?:ValidatedDeckV2;match?:string}={}){
 requireEvent(d.phase!=="closed");
 const me=d.players.find(p=>p.id===a.id);
 const t=d.tables.find(t=>t.no===b.no&&t.round===d.round&&t.players.length===2);
 const playing=t?.players.includes(a.id)&&!a.staff;
 const note=typeof b.reason==="string"?b.reason.trim().slice(0,200):"";
 switch(b.action){
 case "create":requireEvent(a.staff&&!d.version);break;
 case "join":
  requireEvent(!a.staff&&!me&&d.phase==="open"&&input.deck&&d.players.length<64);
  d.players.push({id:a.id,name:a.name,locked:structuredClone(input.deck),ready:false,drop:false});break;
 case "check":
  requireEvent(!a.staff&&me&&d.phase==="open"&&!me.drop);me.ready=true;break;
 case "drop":{
  requireEvent(!a.staff&&me&&!me.drop);
  const table=d.tables.find(x=>x.round===d.round&&x.players.includes(me.id)&&!x.winner);
  if(table){
   requireEvent(!table.match&&!table.appeal,"请先结束对局或交由裁判处理");
   table.winner=table.players.find(id=>id!==me.id);
  }
  me.drop=true;break;
 }
 case "next":requireEvent(a.staff);pair(d);break;
 case "startTable":requireEvent(t&&playing&&input.match&&!t.match&&!t.winner&&!t.appeal&&!t.paused&&!d.tables.some(x=>x.match===input.match));t.match=input.match;break;
 case "pause":case "resume":
  requireEvent(a.staff&&t&&t.match&&!t.winner&&note&&!!t.paused!==(b.action==="pause"));
  t.paused=b.action==="pause";break;
 case "appeal":
  requireEvent(playing&&t&&!t.appeal&&note);t.appeal=note;break;
 case "cast":
  requireEvent(a.staff&&t&&d.broadcast&&note);t.cast=note;break;
 case "rule":
  requireEvent(a.staff&&t&&note&&(!b.winner||t.players.includes(b.winner))&&!t.paused);
  t.appeal=undefined;t.note=note;
  if(b.winner){t.winner=b.winner;t.needsRuling=undefined;}break;
 case "close":{
  requireEvent(a.staff&&d.phase==="playing"&&complete(d)&&(live(d).length<=1||d.format==="swiss"&&d.round===d.limit));
  const winners=standings(d).filter(p=>!p.drop).slice(0,3);
  requireEvent(winners.length>0);
  d.awards=winners.map((p,i)=>({player:p.id,title:["冠军","亚军","季军"][i],id:d.id+":"+p.id}));
  d.phase="closed";break;
 }
 default:throw new EventError("无效操作");
 }
 d.version++;
 d.log.push({at:Date.now(),by:a.id,action:b.action,no:t?.no,note:note||undefined});
}
export function eventView(d:EventDoc,a:Actor,isLive:(id:string)=>boolean=()=>false,canWatch=true){
 return {...d,broadcast:d.broadcast&&canWatch,log:a.staff?d.log:undefined,standings:standings(d),
  players:d.players.map(({locked,...p})=>({...p,locked:(p.id===a.id&&!a.staff)||d.awards.some(w=>w.player===p.id)?locked:undefined})),
  tables:d.tables.map(t=>{
   const allowed=a.staff||t.players.includes(a.id);
   return {...t,match:allowed?t.match:undefined,linked:!!t.match,live:!!t.match&&isLive(t.match),appeal:allowed?t.appeal:undefined,
     note:allowed?t.note:undefined,cast:undefined};
  })};
}
