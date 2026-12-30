import type { ClientMessageV2 } from "@hero-rush/protocol";
import type { ClientSession } from "../types.js";
import { EventError, requireEvent, update, type EventStore } from "./event.js";

type Request = Extract<ClientMessageV2,{type:"TOURNAMENT_ENTER_V2"}>;
type Seat = {readyAt?:number; session:ClientSession; request:Request};
export type TournamentStart = {eventId:string; register:(matchId:string)=>Promise<void>};

// A reservation belongs to this connection. The second arrival reads a fresh
// pairing and starts both seats in table order, regardless of arrival order.
export class TableSeats {
  private readonly seats=new Map<ClientSession,Seat>();
  constructor(private store:EventStore) {}

  leave(session:ClientSession) { this.seats.delete(session); }

  waitingSince(eventId:string,tableNo:number,player:string){
    for(const seat of this.seats.values()){
      if(seat.session.userId===player&&seat.request.eventId===eventId&&seat.request.tableNo===tableNo)return seat.readyAt;
    }
  }

  async enter(session:ClientSession, request:Request, maintenance?:()=>string) {
    const {eventId,tableNo}=request;
    const seat:Seat={session,request};
    const current=()=>this.seats.get(session)===seat;
    this.seats.set(session,seat);
    try {
      const doc=(await this.store.list()).find(d=>d.id===eventId);
      if(!current())return;
      const table=doc?.tables.find(t=>t.no===tableNo&&t.round===doc.round);
      const id=session.userId;
      requireEvent(id&&doc?.phase==="playing"&&table&&table.players.length===2&&table.players.includes(id)&&!table.winner,"当前没有你的比赛席位");
      if(table.match){
        this.leave(session);
        return {resume:table.match} as const;
      }
      const notice=maintenance?.();
      requireEvent(!notice,notice || "维护中");
      requireEvent(!table.appeal&&!table.paused,"本桌等待裁判处理");
      const players=table.players.map(uid=>{
        const player=doc.players.find(p=>p.id===uid);
        requireEvent(player?.ready&&!player.drop);
        return player;
      });
      const waiting=[...this.seats.values()].filter(x=>x!==seat&&x.request.eventId===eventId&&x.request.tableNo===tableNo);
      requireEvent(!waiting.some(x=>x.session.userId===id),"已在其他窗口入场");
      const other=waiting.find(x=>x.readyAt&&x.session.userId===table.players.find(uid=>uid!==id));
      if(!other){seat.readyAt=Date.now();return {waiting:true} as const;}
      this.leave(session);
      this.leave(other.session);
      const entries=players.map(p=>({session:p.id===id?session:other.session,name:p.name,...p.locked}));
      const tournament:TournamentStart={eventId,register:async match=>{
        // A different table may have started while this room was saving.
        for(let attempt=0;attempt<5;attempt++){
          const latest=(await this.store.list()).find(d=>d.id===eventId);
          const target=latest?.tables.find(t=>t.no===tableNo&&t.round===latest.round);
          requireEvent(latest&&target&&target.players.length===2&&target.players.every((uid,i)=>uid===table.players[i]));
          update(latest,{id,name:session.displayName??id,staff:false},{action:"startTable",no:tableNo},{match});
          if(await this.store.save(latest))return;
        }
        throw new EventError("赛事状态已更新，请重新入场");
      }};
      return {entries,tournament} as const;
    } catch(error) {
      if(!current())return;
      this.leave(session);
      throw error;
    }
  }
}
