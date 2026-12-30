import {recordFinish,settleTable} from "../src/tournament/settlement.js";
import type {MatchFactV2} from "../src/facts/matchFactsV2.js";
import {readFileSync} from "node:fs";
import type {CardDatabase} from "@hero-rush/game-core";
import {personalNotices} from "../src/tournament/notices.js";
import {TournamentService} from "../src/tournament/service.js";
import {InMemoryMatchStoreV2} from "../src/store/matchStoreV2.js";
import {MatchRoomV2} from "../src/game/MatchRoomV2.js";
import {TableSeats} from "../src/tournament/TableSeats.js";
import type {ClientSession} from "../src/types.js";
import type {Intent} from "../src/tournament/event.js";

it("registers a real 50+9, opens the assigned table and awards only its authoritative result",async()=>{
 const catalog:CardDatabase=JSON.parse(readFileSync(new URL("../../public/cards.json",import.meta.url),"utf8"));
 const deck=JSON.parse(readFileSync(new URL("../../public/precon_sd01.json",import.meta.url),"utf8")).cards;
 const rushDeck=Array(9).fill(catalog.cards.find(c=>c.card_type===2)!.id);
 const port=new InMemoryMatchStoreV2();
 let room:MatchRoomV2|undefined;
 const api=new TournamentService(port,{getMatch:()=>room,tournamentWaitingSince:()=>undefined},catalog,()=>true);
 const players=[user("A"),user("B")];
 const act=async(a:typeof judge,b:Intent)=>{
  const [d]=await port.tournaments.list();
  return api.handle(a,{id:d?.id,version:d?.version,...b});
 };
 await act(judge,{action:"create",title:"Test",format:"swiss",limit:1,broadcast:true});
 for(const p of players){
  await act(p,{action:"join",deck,rushDeck});
  await act(p,{action:"check"});
 }
 await act(judge,{action:"next"});
 const [d]=await port.tournaments.list();
 const inbox=async(player:typeof judge,read?:string[])=>{
  const result=await api.handle(player,{action:"notices",read});
  if(!("notices" in result))throw Error("Missing notice list");
  return result.notices;
 };
 const pairing=(await inbox(players[0]))[0];
 expect(pairing).toMatchObject({kind:"pairing",table:1,round:1,opponent:"B",read:false});
 expect((await inbox(players[0],[pairing.id]))[0].read).toBe(true);
 expect((await inbox(players[1]))[0].read).toBe(false);
 expect(await inbox(user("C"),[pairing.id])).toEqual([]);
 expect((await port.tournaments.list())[0].version).toBe(d.version);
 await expect(inbox(judge)).rejects.toThrow();
 const seat=(i:number)=>({userId:players[i].id,name:players[i].name,connection:{connectionId:String(i),generation:1},...d.players[i].locked});
 room=new MatchRoomV2({id:"live",mode:"private",players:[seat(0),seat(1)],catalog,persistence:port,
  connections:{isOpen:()=>true,send:()=>{},close:()=>{}}});
 await room.sendInitial();
 await expect(act(players[0],{action:"bind",no:1})).rejects.toThrow();
 await expect(act(players[0],{action:"startTable",no:1})).rejects.toThrow();
 update(d,players[0],{action:"startTable",no:1},{match:room.id});
 expect(await port.tournaments.save(d)).toBe(true);
 await expect(act(players[0],{action:"watch",no:1})).rejects.toThrow();
 await expect(act(user("C"),{action:"watch",no:1})).resolves.toEqual({frame:null});
 await act(judge,{action:"pause",no:1,reason:"check"});
 await act(judge,{action:"resume",no:1,reason:"done"});
 await expect(act(players[1],{action:"confirm",no:1})).rejects.toThrow();
 expect((await inbox(players[0])).map(n=>n.kind)).toEqual(["resumed","paused","started","pairing","ready"]);
 room.surrender(1,room.players[1].connection!);
 await room.whenIdle();
 const ended=(await inbox(players[1]))[0];
 expect(ended).toMatchObject({kind:"result",at:Date.parse(port.facts.get("live")!.finishedAt)});
 await expect(act(players[1],{action:"confirm",no:1,winner:"B"})).rejects.toThrow();
 expect((await port.tournaments.list())[0].tables[0].winner).toBe("A");
 await act(judge,{action:"close"});
 const notices=await inbox(players[0],[ended.id]);
 expect(notices[0]).toMatchObject({kind:"closed",place:1});
 expect(notices[1].kind).toBe("result");
 expect(notices.filter(n=>n.kind==="result")).toHaveLength(1);
 const [final]=await port.tournaments.list();
 expect(final.tables[0].players).toEqual(["A","B"]);
 expect(final.awards[0].player).toBe("A");
 expect(eventView(final,user("C")).tables[0].match).toBeUndefined();
 expect(eventView(final,players[0]).tables[0].match).toBe("live");
});
import {expect,it} from "vitest";
import {createEvent,update,eventView,standings,memoryEvents} from "../src/tournament/event.js";
const judge={id:"ref",name:"ref",staff:true};
const user=(id:string)=>({id,name:id,staff:false});
function event(format="swiss",size=5){
 const d=createEvent({action:"create",format,limit:2,title:"test",broadcast:true},true);
 update(d,judge,{action:"create"});
 const deck={deck:["abc"],rushDeck:["def"]};
 for(let i=0;i<size;i++){
  const p=user("p"+i);
  update(d,p,{action:"join"},{deck});
  update(d,p,{action:"check"});
 }
 deck.deck.length=0;
 return d;
}
it("locks snapshots, rejects stale progression and incomplete rounds",async()=>{
 const d=event();
 expect(d.players[0].locked.deck).toEqual(["abc"]);
 expect(eventView(d,user("x")).players.every(p=>!p.locked)).toBe(true);
 expect(()=>update(d,user("p0"),{action:"next"})).toThrow();
 const store=memoryEvents();
 expect(await store.save(d)).toBe(false);
 for(let i=1;i<=d.version;i++)expect(await store.save({...d,version:i})).toBe(true);
 update(d,judge,{action:"next"});
 expect(await store.save(d)).toBe(true);
 expect(await store.save(d)).toBe(false);
 expect(()=>update(d,judge,{action:"next"})).toThrow();
 for(const t of d.tables.filter(x=>!x.winner)){
  const [a,b]=t.players.map(user);
  const no=t.no;
  update(d,a,{action:"startTable",no},{match:String(no)});
  expect(recordFinish(d,finish(String(no),a.id,b.id))).toBe(true);
  expect(recordFinish(d,finish(String(no),a.id,b.id))).toBe(false);
  expect(t.winner).toBe(a.id);
 }
 update(d,judge,{action:"next"});
 const byes=d.tables.filter(t=>t.players.length===1);
 expect(new Set(byes.map(t=>t.winner)).size).toBe(2);
 expect(standings(d)[0].score).toBeGreaterThan(0);
});

it("handles knockout byes, drops, appeal and audited final awards once",()=>{
 const d=event("knockout",7);
 for(let r=1;r<=3;r++){
  update(d,judge,{action:"next"});
  const tables=d.tables.filter(t=>t.round===r&&!t.winner);
  for(const t of tables){
    const [a,b]=t.players.map(user);
    if(r===1&&t===tables[0]){
      update(d,b,{action:"drop"});expect(t.winner).toBe(a.id);continue;
    }
    update(d,a,{action:"appeal",reason:"规则",no:t.no});
    expect(()=>update(d,judge,{action:"next"})).toThrow();
    const ruling={action:"rule",reason:"录像",no:t.no,winner:b.id};
    expect(()=>update(d,b,ruling)).toThrow();
    update(d,judge,ruling);
  }
 }
 update(d,judge,{action:"close"});
 expect(d.awards[0].player).toBe(d.tables[d.tables.length-1].winner);
 expect(d.awards).toHaveLength(3);
 expect(()=>update(d,judge,{action:"close"})).toThrow();
 expect(d.log.filter(x=>x.action==="close")).toHaveLength(1);
 expect(eventView(d,user("viewer")).players.filter(p=>p.locked)).toHaveLength(3);
});

it("keeps old table links, never exposes unrelated rulings and removes cancelled waiting notices",async()=>{
 const d=event("swiss",5);
 update(d,judge,{action:"next"});
 const [bye,first,second]=d.tables;
 const [actor,other]=first.players;
 let since:number|undefined=Date.now();
 const inbox=(player:string)=>personalNotices(d,player,(_no,id)=>id===other?since:undefined);
 expect((await inbox(bye.players[0]))[0].kind).toBe("bye");
 expect((await inbox(actor))[0]).toMatchObject({kind:"waiting",opponent:other,table:first.no});
 since=undefined;
 const pairing=(await inbox(actor))[0];
 expect(pairing.kind).toBe("pairing");
 update(d,user(second.players[1]),{action:"drop"});
 expect((await inbox(second.players[0]))[0].kind).toBe("opponentLeft");
 update(d,user(other),{action:"appeal",no:first.no,reason:"private"});
 expect((await inbox(actor))[0].kind).toBe("appeal");
 update(d,judge,{action:"rule",no:first.no,winner:actor,reason:"private"});
 update(d,judge,{action:"next"});
 const rows=await inbox(actor);
 expect(rows[0].round).toBe(2);
 expect(rows).toContainEqual(pairing);
 expect(JSON.stringify(rows)).not.toContain("private");
 expect((await inbox(bye.players[0])).some(n=>n.kind==="ruling"||n.kind==="appeal")).toBe(false);
});

it("restricts entry to this pairing and ignores cancelled requests, including in-flight reads",async()=>{
 const doc=event("swiss",4);
 update(doc,judge,{action:"next"});
 const store=memoryEvents();
 for(let version=1;version<=doc.version;version++)await store.save({...doc,version});
 const seats=new TableSeats(store);
 const request={type:"TOURNAMENT_ENTER_V2",protocolVersion:2,requestId:"test",eventId:doc.id,tableNo:1} as const;
 const [a,b,c]=doc.players.map(p=>({userId:p.id} as ClientSession));
 await expect(seats.enter(c,request)).rejects.toThrow();
 await expect(seats.enter(a,{...request,tableNo:2})).rejects.toThrow();
 await expect(seats.enter(a,request,()=>"维护测试")).rejects.toThrow("维护测试");
 const late=seats.enter(a,request);
 seats.leave(a);
 expect(await late).toBeUndefined();
 expect(await seats.enter(b,request)).toEqual({waiting:true});
 expect(seats.waitingSince(doc.id,1,b.userId!)).toBeGreaterThan(0);
 await expect(seats.enter({...b},request)).rejects.toThrow();
 const result=await seats.enter(a,request);
 expect(seats.waitingSince(doc.id,1,b.userId!)).toBeUndefined();
 expect(result?.entries?.map(p=>p.session)).toEqual([a,b]);
 await result!.tournament!.register("match-A");
 await expect(result!.tournament!.register("match-B")).rejects.toThrow();
 expect(await seats.enter(a,request,()=>"维护测试")).toEqual({resume:"match-A"});
});
it("rejects room registration if a player withdrew during initialization",async()=>{
 const doc=event("swiss",2);
 update(doc,judge,{action:"next"});
 const store=memoryEvents();
 for(let version=1;version<=doc.version;version++)await store.save({...doc,version});
 const seats=new TableSeats(store);
 const request={type:"TOURNAMENT_ENTER_V2",protocolVersion:2,requestId:"test",eventId:doc.id,tableNo:1} as const;
 const [a,b]=doc.players.map(p=>({userId:p.id} as ClientSession));
 const results=await Promise.all([seats.enter(a,request),seats.enter(b,request)]);
 const paired=results.find(r=>r?.tournament);
 update(doc,user("p1"),{action:"drop"});
 expect(await store.save(doc)).toBe(true);
 await expect(paired!.tournament!.register("match")).rejects.toThrow();
 expect((await store.list())[0].tables[0].match).toBeUndefined();
});
function finish(matchId:string,a:string,b:string){
 return {matchId,mode:"private",finishedAt:new Date().toISOString(),winnerSeat:0,
   players:[{seat:0,userId:a},{seat:1,userId:b}]} as MatchFactV2;
}
it("serializes simultaneous results, ignores duplicates, and protects rulings and disputed tables",async()=>{
 const d=event("swiss",4);
 update(d,judge,{action:"next"});
 const facts=d.tables.map(t=>{
   const [a,b]=t.players;
   update(d,user(a),{action:"startTable",no:t.no},{match:String(t.no)});
   return finish(String(t.no),a,b);
 });
 const store=memoryEvents();
 for(let version=1;version<=d.version;version++)await store.save({...d,version});
 await Promise.all([...facts,...facts].map(f=>settleTable(store,d.id,f)));
 const [done]=await store.list();
 expect(done.log.filter(l=>l.action==="result")).toHaveLength(2);
 expect(done.tables.map(t=>t.winner)).toEqual(d.tables.map(t=>t.players[0]));
 const [a,b]=d.tables[0].players;
 expect(recordFinish(d,finish("1",b,a))).toBe(false);
 update(d,user(b),{action:"appeal",no:1,reason:"复核"});
 expect(recordFinish(d,facts[0])).toBe(false);
 update(d,judge,{action:"rule",no:1,winner:b,reason:"复核"});
 expect(recordFinish(d,facts[0])).toBe(false);
 expect(d.tables[0].winner).toBe(b);
 expect(recordFinish(d,{...facts[1],winnerSeat:null})).toBe(true);
 expect(d.tables[1].needsRuling).toBe(true);
 expect(d.tables[1].winner).toBeUndefined();
 expect(()=>update(d,judge,{action:"next"})).toThrow();
});
