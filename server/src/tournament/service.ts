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
 constructor(private port:MatchPersistencePortV2,private rooms:Pick<MatchCoordinatorV2,"getMatch"|"isClosedTable">,
  private catalog:CardDatabase,private canWatch:()=>boolean){}
 async handle(a:Actor,b:Intent,premium=false,owned?:readonly string[]){
  const store=this.port.tournaments;
  const docs=await store.list();
  const list=()=>({me:a.id,events:docs.map(d=>eventView(d,a))});
  if(b.action==="list")return list();
  const d=b.action==="create"?createEvent(b,a.staff):docs.find(x=>x.id===b.id);
  requireEvent(d);
  const t=d.tables.find(x=>x.no===b.no);
  if(b.action==="watch"){
   requireEvent(this.canWatch()&&d.broadcast&&d.phase==="playing"&&t?.match&&!t.players.includes(a.id),"本桌未开放观战");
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
  if(b.action==="bind"){
   requireEvent(t&&typeof b.match==="string"&&(a.staff||t.players.includes(a.id)));
   const room=this.rooms.getMatch(b.match);
   requireEvent(room&&this.rooms.isClosedTable(b.match)&&!room.isEnded,"请使用禁止凭码观战的进行中私人房");
   const same=(u:string[],v:string[])=>JSON.stringify([...u].sort())===JSON.stringify([...v].sort());
   for(const id of t.players){
    const current=room.players.find(p=>p.userId===id);
    const locked=d.players.find(p=>p.id===id)!.locked;
    requireEvent(current&&same(current.deck,locked.deck)&&same(current.rushDeck,locked.rushDeck),"账号或卡组与报名快照不符");
   }
   // Public board and seat labels must follow the actual room, not pairing order.
   t.players=room.players.map(player=>player.userId);
   input.match=room.id;
  }
  if(b.action==="confirm"||b.action==="rule"&&b.winner&&t?.match){
   requireEvent(t?.match&&(a.staff||t.players.includes(a.id)));
   const replay=await this.port.loadReplay(t.match);
   requireEvent(replay,"对局未完成或录像不可用");
   if(replay.fact.winnerSeat!==null)input.won=replay.creation.players[replay.fact.winnerSeat].userId;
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
