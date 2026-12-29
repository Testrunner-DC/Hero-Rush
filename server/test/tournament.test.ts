import {readFileSync} from "node:fs";
import type {CardDatabase} from "@hero-rush/game-core";
import {TournamentService} from "../src/tournament/service.js";
import {InMemoryMatchStoreV2} from "../src/store/matchStoreV2.js";
import {MatchRoomV2} from "../src/game/MatchRoomV2.js";
import type {Intent} from "../src/tournament/event.js";

it("registers a real 50+9, binds a closed private room and awards only its authoritative result",async()=>{
 const catalog:CardDatabase=JSON.parse(readFileSync(new URL("../../public/cards.json",import.meta.url),"utf8"));
 const deck=JSON.parse(readFileSync(new URL("../../public/precon_sd01.json",import.meta.url),"utf8")).cards;
 const rushDeck=Array(9).fill(catalog.cards.find(c=>c.card_type===2)!.id);
 const port=new InMemoryMatchStoreV2();
 let room:MatchRoomV2|undefined,closed=false;
 const api=new TournamentService(port,{getMatch:()=>room,isClosedTable:()=>closed},catalog,()=>true);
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
 const seat=(i:number)=>({userId:players[i].id,name:players[i].name,connection:{connectionId:String(i),generation:1},...d.players[i].locked});
 room=new MatchRoomV2({id:"live",mode:"private",players:[seat(1),seat(0)],catalog,persistence:port,
  connections:{isOpen:()=>true,send:()=>{},close:()=>{}}});
 await room.sendInitial();
 const bind={action:"bind",no:1,match:room.id};
 await expect(act(players[0],bind)).rejects.toThrow();
 closed=true;
 await act(players[0],bind);
 await expect(act(players[0],{action:"watch",no:1})).rejects.toThrow();
 await expect(act(user("C"),{action:"watch",no:1})).resolves.toEqual({frame:null});
 await act(judge,{action:"pause",no:1,reason:"check"});
 await act(judge,{action:"resume",no:1,reason:"done"});
 await expect(act(players[1],{action:"confirm",no:1})).rejects.toThrow();
 room.surrender(0,room.players[0].connection!);
 await room.whenIdle();
 for(const p of players)await act(p,{action:"confirm",no:1,winner:"B"});
 await act(judge,{action:"close"});
 const [final]=await port.tournaments.list();
 expect(final.tables[0].players).toEqual(["B","A"]);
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
  update(d,a,{action:"bind",no},{match:String(no)});
  update(d,a,{action:"confirm",no},{won:a.id});
  update(d,a,{action:"confirm",no},{won:a.id});
  expect(t.winner).toBeUndefined();
  update(d,b,{action:"confirm",no},{won:a.id});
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
