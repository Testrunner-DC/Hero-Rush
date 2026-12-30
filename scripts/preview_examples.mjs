// The loopback preview owns all sample clients. No external service or saved fixtures.
import { previewTournaments } from "./preview_tournaments.mjs";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { assertLocalPreview } from "./preview_account.mjs";
import WebSocket from "ws";
import { PROTOCOL_VERSION_V2 as protocolVersion } from "@hero-rush/protocol";
import { loadCardCatalog } from "../server/dist/catalog.js";
import { choosePracticeCommand } from "../server/dist/game/practiceOpponentV2.js";
import { submitFeedback, submitGeneralFeedback } from "../server/dist/replay/feedback.js";

// Only completed sample games explicitly scheduled before the UI opens are dated.
export function sampleHistory(Store) {
  return new class extends Store {
    dates = new Map();
    async finalizeMatch(record) {
      const date = this.dates.get(record.matchId);
      if (date) {
        record.fact.finishedAt = date;
        record.outbox.fact.finishedAt = date;
        record.outbox.createdAt = date;
      }
      const result = await super.finalizeMatch(record);
      this.dates.delete(record.matchId);
      return result;
    }
  }();
}

async function player(origin, name, access_token) {
  const socket = new WebSocket(origin.replace("http:","ws:")+"/ws/",{origin});
  const send = message => socket.send(JSON.stringify({protocolVersion,requestId:randomUUID(),...message}));
  const inbox=[];
  let wake, listen;
  socket.on("message",raw=>{
    const frame=JSON.parse(raw);
    if(listen) return listen(frame);
    inbox.push(frame);
    wake?.();
  });
  async function next(type) {
    for (;;) {
      if(!inbox.length) await new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>reject(Error("No "+type+" for "+name)),5000);
        wake=()=>{clearTimeout(timer);resolve();};
      });
      const frame=inbox.shift();
      if(frame.type===type) return frame;
      if(["ERROR_V2","COMMAND_REJECTED_V2"].includes(frame.type)) throw Error(name+" "+frame.code+" "+frame.message);
    }
  }
  await once(socket,"open");
  send({type:"HELLO_V2",accessToken:access_token});
  await next("READY_V2");
  return {send,next,close:()=>socket.close(),listen(fn){
    listen=fn;
    inbox.splice(0).forEach(fn);
  }};
}

export async function previewExamples({game,origin,accounts,storeV2,pools}) {
  assertLocalPreview(origin);
  const catalog=await loadCardCatalog();
  const {cards}=catalog;
  const byId=new Map(cards.map(c=>[c.id,c.card_no]));
  const decks=await Promise.all(["SD01","SD02","SD03","SD04"].map(async series=>{
    const file=new URL("../public/precon_"+series.toLowerCase()+".json",import.meta.url);
    const {cards:deck}=JSON.parse(await readFile(file,"utf8"));
    return {deck,rushDeck:Array(9).fill(cards.find(c=>c.card_type===2 && c.card_no.startsWith(series)).id)};
  }));
  decks.forEach(({deck,rushDeck},i)=>{
    const counts=new Map();
    for(const id of [...deck,...rushDeck]) {
      const no=byId.get(id);
      counts.set(no,(counts.get(no)??0)+1);
    }
    accounts.publish(["orion","lyra","preview","nova"][i],["现实裂隙","心灵突袭","复仇者集结","时间前线"][i],
      Array.from(counts,([card_no,count])=>({card_no,count})),i<2);
  });
  const admin=accounts.player("preview").id;
  const active=new Set();
  const timers=new Set();
  let stopped=false;
  function stop(){stopped=true;timers.forEach(clearTimeout);active.forEach(p=>p.close());}
  async function sampleClient(name) {
    const client=await player(origin,name,accounts.issueBotToken(name));
    active.add(client);
    return client;
  }
  async function socialRoom(){
    const host=await sampleClient("nova");
    host.send({type:"PRIVATE_ROOM_CREATE_V2",deckSelection:decks[1]});
    const {room}=await host.next("PRIVATE_ROOM_STATE_V2");
    const social=await accounts.seedSocial(room.roomCode);
    await social.presence();
    const ping=setInterval(()=>social.presence().catch(e=>console.warn(e.message)),30000);
    timers.add(ping);
    host.listen(frame=>{
      if(frame.type==="PRIVATE_ROOM_STATE_V2"){
        const r=frame.room;
        if(r?.members[1]?.connected && !r.members[0].ready)
          host.send({type:"PRIVATE_ROOM_ACTION_V2",roomCode:r.roomCode,epoch:r.epoch,action:{kind:"ready",ready:true}});
      }
      if(frame.type==="MATCH_FOUND_V2") void social.greeting(frame.matchId).catch(e=>console.warn(e.message));
      if(frame.type==="MATCH_FOUND_V2" || frame.type==="STATE_UPDATED_V2"){
        const command=frame.state.availableActions.length && choosePracticeCommand(frame.state,"standard");
        if(command){
          const timer=setTimeout(()=>{
            timers.delete(timer);
            host.send({type:"GAME_COMMAND_V2",matchId:frame.matchId,commandId:randomUUID(),expectedRevision:frame.revision,command});
          },900);
          timers.add(timer);
        }
      }
    });
  }
  async function table(names,offset,mode,loser,archiveDate) {
    const ids=names.map(name=>accounts.player(name).id);
    ids.forEach(id=>pools.set(id,ids[0]));
    const pair=await Promise.all(names.map(sampleClient));
    const spectator=loser===undefined ? await sampleClient(offset?"atlas":"vega") : null;
    spectator?.listen(()=>{});
    const both=type=>Promise.all(pair.map(p=>p.next(type)));
    let previousDemo;
    const close=()=>pair.forEach(p=>{p.close();active.delete(p);});
    async function start(){
      for(const [i,p] of pair.entries()){
        p.send({type:"QUEUE_JOIN_V2",mode,deckSelection:decks[(offset+i)%decks.length]});
        if(!i) await p.next("QUEUE_STATUS_V2");
      }
      const opening=await both("MATCH_FOUND_V2");
      spectator?.send({type:"OBSERVE_MATCH_V2",matchId:opening[0].matchId});
      return opening;
    }
    let frames=await start();
    let matchId=frames[0].matchId;
    // Long replay samples can span hundreds of moves. Respect the server's
    // per-connection window, including the handshake and queue messages.
    const counts=[2,2];
    async function advance(){
      const seat=frames.findIndex(f=>f.state.availableActions.length);
      const command=seat>=0 && choosePracticeCommand(frames[seat].state,"advanced");
      if(!command) throw Error("Missing sample action");
      // Server windows restart on each socket’s first message after a gap.
      // Leave a full idle window on both sockets before the next burst.
      if(counts[seat]>=76){
        await new Promise(resolve=>setTimeout(resolve,10100));
        counts.fill(0);
      }
      counts[seat]++;
      pair[seat].send({type:"GAME_COMMAND_V2",matchId,commandId:randomUUID(),expectedRevision:frames[seat].revision??0,command});
      frames=await both("STATE_UPDATED_V2");
    }
    if(archiveDate) storeV2.dates.set(matchId,archiveDate);
    const target=archiveDate?8+offset*2:names[0]==="preview"?[12,23,32,600][offset]:loser===undefined?17:4;
    for(let i=0;i<target && !storeV2.finished.has(matchId);i++) await advance();
    if(loser!==undefined){
      if(!archiveDate && names[0]==="preview" && offset===0) {
        const context=game.coordinatorV2.getMatch(matchId).feedbackPoints(admin);
        const {step,event}=context.points.at(-1);
        const ticket=await submitFeedback(storeV2.issues,admin,context,{requestId:randomUUID(),step,event,
          expected:"结算后显示战力变化",actual:"示例 · 请复核本次战力显示"},new Set());
        await storeV2.issues.update(ticket.id,0,{version:1,status:"assigned",assignee:"QA"});
      }
      // Let the casual replay run to the win condition. Bound startup even if the bot stalls.
      if(!storeV2.finished.has(matchId)) pair[loser].send({type:"SURRENDER_V2",matchId});
      await both("MATCH_ENDED_V2");
      close();
      ids.forEach(id=>pools.delete(id));
      return;
    }
    // Only the paired sample identities are admitted to this pool.
    async function tick(){
      if(stopped) return;
      try{
        if(storeV2.finished.has(matchId)){
          await both("MATCH_ENDED_V2");
          // Only recycle finished bot-only matches. Keep the latest for review.
          if(previousDemo) {
            storeV2.outbox.delete(storeV2.finished.get(previousDemo)?.outbox.eventId);
            for(const map of [storeV2.matches,storeV2.events,storeV2.commandResults,storeV2.checkpoints,
              storeV2.updatedAt,storeV2.finished,storeV2.facts]) map.delete(previousDemo);
          }
          previousDemo=matchId;
          frames=await start();
          matchId=frames[0].matchId;
        } else await advance();
        schedule();
      }catch(error){close();if(!stopped) console.warn("Local table paused",error.message);}
    }
    function schedule(){
      const timer=setTimeout(()=>{timers.delete(timer);void tick();},6500+offset*1200);
      timers.add(timer);
    }
    schedule();
  }
  try{
    // Five prior-month games give Admin a reviewable season badge alongside current placements.
    const now=new Date();
    for(const [i,name] of ["atlas","nova","lyra","orion","atlas"].entries()){
      const date=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth()-1,6+5*i,12));
      await table(["preview",name],i%4,"ranked",i%2?0:1,date.toISOString());
    }
    game.coordinatorV2.rankings.invalidate();
    for(const [i,name] of ["orion","nova","atlas","lyra"].entries())
      await table(["preview",name],i,i===3?"casual":"ranked",i%2?0:1);
    // Hit the ordinary ten-appearance threshold without changing Admin's record.
    for(let i=0;i<9;i++) await table(["echo","vega"],0,"ranked",i%2);
    const closed=await submitGeneralFeedback(storeV2.issues,admin,{requestId:randomUUID(),category:"interface",page:"/battle",description:"示例 · 希望从大厅直接切换卡组"});
    await storeV2.issues.update(closed.id,0,{version:1,status:"closed",result:"已支持点击封面选择自己的卡组。"});
    await submitGeneralFeedback(storeV2.issues,admin,{requestId:randomUUID(),category:"decks",page:"/plaza",description:"示例 · 希望卡组支持自定义排序"});
    await socialRoom();
    await table(["orion","lyra"],0,"casual");
    await table(["echo","vega"],2,"casual");
    await previewTournaments({origin,game,accounts,storeV2,catalog,decks,sampleClient,timers});
    return stop;
  }catch(error){stop();throw error;}
}
