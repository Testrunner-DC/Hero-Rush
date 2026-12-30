import {recoverResults} from "./settlement.js";
import {personalNotices} from "./notices.js";
import type {CardDatabase} from "@hero-rush/game-core";
import type {PublicBoardV2} from "@hero-rush/protocol";
import type {MatchCoordinatorV2} from "../matchmaking/MatchCoordinatorV2.js";
import type {MatchPersistencePortV2} from "../ports/matchPersistencePortV2.js";
import {validateDeckSelectionV2} from "../matchmaking/deckValidationV2.js";
import {createEvent,update,requireEvent,eventView,type Actor,type Intent} from "./event.js";

export class DelayFeed {
 private frames=new Map<string,{at:number;board:PublicBoardV2;cast:string}[]>();
 read(id:string,now:number,board:PublicBoardV2|undefined,cast:string){
  for(const [key,items] of this.frames)if((items[items.length-1]?.at??0)<now-90000)this.frames.delete(key);
  const queue=this.frames.get(id)??[];
  if(board&&(!queue.length||queue[queue.length-1].at<=now-2000)){
    queue.push({at:now,board,cast});this.frames.set(id,queue);
  }
  while(queue.length>1&&queue[1].at<=now-30000)queue.shift();
  return queue[0]?.at<=now-30000?queue[0]:null;
 }
}

export class TournamentService{
 private feed=new DelayFeed();
 constructor(private port:MatchPersistencePortV2,private rooms:Pick<MatchCoordinatorV2,"getMatch"|"tournamentWaitingSince">,
  private catalog:CardDatabase,private canWatch:()=>boolean){}
 async handle(a:Actor,b:Intent,premium=false,owned?:readonly string[]){
  const store=this.port.tournaments;
  const live=(id:string)=>this.rooms.getMatch(id)?.isEnded===false;
  if(b.action==="notices"){
   requireEvent(!a.staff);
   const mine=await store.list(a.id);
   await recoverResults(this.port,mine,live);
   const groups=mine.map(d=>personalNotices(d,a.id,
    (no,opponent)=>this.rooms.tournamentWaitingSince(d.id,no,opponent)));
   const items=groups.flat().sort((a,b)=>b.at-a.at).slice(0,60);
   const ids=items.map(n=>n.id);
   const read=b.read??[];
   requireEvent(Array.isArray(read)&&read.length<=60&&read.every(id=>typeof id==="string"));
   // A waiting opponent may leave between rendering the inbox and opening it.
   const seen=await store.readNotices(a.id,ids,ids.filter(id=>read.includes(id)));
   return {notices:items.map(item=>({...item,read:seen.has(item.id)}))};
  }
  const docs=await store.list();
  if(b.action==="list")await recoverResults(this.port,docs,live);
  const list=()=>({me:a.id,events:docs.map(d=>eventView(d,a,live,this.canWatch()))});
  if(b.action==="list")return list();
  const d=b.action==="create"?createEvent(b,a.staff):docs.find(x=>x.id===b.id);
  requireEvent(d);
  const t=d.tables.find(x=>x.no===b.no);
  if(b.action==="watch"){
   requireEvent(this.canWatch()&&d.broadcast&&d.phase==="playing"&&t?.round===d.round&&t.match&&!t.winner&&!t.players.includes(a.id),"本桌未开放观战");
   const room=this.rooms.getMatch(t.match);
   const frame=this.feed.read(t.match,Date.now(),room?.broadcastBoard(),t.cast??"");
   return {frame};
  }
  if(b.action!=="create")requireEvent(d.version===b.version,"赛事状态已更新，请刷新后再试");
  const input:Parameters<typeof update>[3]={};
  if(b.action==="join"){
   requireEvent(Array.isArray(b.deck)&&Array.isArray(b.rushDeck));
   const deck=validateDeckSelectionV2({deck:b.deck,rushDeck:b.rushDeck},this.catalog,true,premium,owned);
   if("error" in deck)requireEvent(false,deck.error);
   input.deck=deck;
  }
  if(b.action==="rule"&&b.winner&&t?.match){
   requireEvent(t?.match&&(a.staff||t.players.includes(a.id)));
   const replay=await this.port.loadReplay(t.match);
   requireEvent(replay,"对局未完成或录像不可用");
  }
  update(d,a,b,input);
  const save=async()=>{requireEvent(await store.save(d),"状态已更新或对局已用于其他赛事");};
  if(b.action==="pause"||b.action==="resume"){
    const room=this.rooms.getMatch(t!.match!);
    requireEvent(room,"本桌暂未连接");await room.judge(!!t!.paused,save);
  }else await save();
  if(b.action==="create")docs.unshift(d);
  return list();
 }
}
