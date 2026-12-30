// Local preview only. Use the normal event service and the same WS seats as the UI.
import {randomUUID} from "node:crypto";
import {TournamentService} from "../server/dist/tournament/service.js";
import {choosePracticeCommand} from "../server/dist/game/practiceOpponentV2.js";
import {assertLocalPreview} from "./preview_account.mjs";

export async function previewTournaments({origin,game,accounts,storeV2,catalog,decks,sampleClient,timers}) {
  assertLocalPreview(origin);
  const judge={id:"admin:Admin",name:"Admin",staff:true};
  const api=new TournamentService(storeV2,game.coordinatorV2,catalog,()=>true);
  const field=["selene","luna","kai","ash","ray","max"];
  const players=new Map(["preview","rival",...field].map(key=>{
    const {id,nickname}=accounts.player(key);
    return [id,{id,name:nickname,key,staff:false}];
  }));
  const admin=accounts.player("preview").id;
  async function act(id,action,extra={},actor=judge){
    const event=(await storeV2.tournaments.list()).find(d=>d.id===id);
    const result=await api.handle(actor,{id,version:event?.version,action,...extra});
    return id?result.events.find(d=>d.id===id):result.events[0];
  }
  async function create(title,format,roster,checked,limit=3){
    const {id}=await act(undefined,"create",{title,format,limit,broadcast:true});
    for(const [index,key] of roster.entries()){
      const player=players.get(accounts.player(key).id);
      await act(id,"join",decks[index%decks.length],player);
      if(index<checked)await act(id,"check",{},player);
    }
    return id;
  }

  const cup=await create("雷霆杯 · 周末公开赛","swiss",["preview",...field.slice(0,5)],6);
  await create("新星计划 · 预组挑战赛","knockout",field,4);
  await create("无限宝石 · 周中积分赛","swiss",["rival",...field,"preview"],5,4);
  const finals=await create("复仇者集结 · 邀请赛","knockout",["preview","rival",...field],8);
  // A historical adjudicated bracket has scores and awards, never invented match IDs.
  for(let round=1;round<=3;round++){
    const doc=await act(finals,"next");
    for(const table of doc.tables.filter(t=>t.round===round)){
      const winner=table.players.includes(admin)&&round<3?admin:table.players.find(id=>id!==admin);
      await act(finals,"rule",{no:table.no,winner,reason:"线下赛成绩已由裁判核对"});
    }
  }
  await act(finals,"close");

  function play(client,delay,initial){
    let pending;
    function receive(frame){
      if(frame.type==="MATCH_ENDED_V2"){
        clearTimeout(pending);
        timers.delete(pending);
        return;
      }
      if(frame.type!=="MATCH_FOUND_V2"&&frame.type!=="STATE_UPDATED_V2")return;
      clearTimeout(pending);
      timers.delete(pending);
      if(frame.state.status==="finished")return;
      const command=choosePracticeCommand(frame.state,"advanced");
      if(!command)return;
      pending=setTimeout(()=>{
        timers.delete(pending);
        client.send({type:"GAME_COMMAND_V2",matchId:frame.matchId,commandId:randomUUID(),expectedRevision:frame.revision??0,command});
      },delay);
      timers.add(pending);
    }
    if(initial)receive(initial);
    client.listen(receive);
  }
  const first=await act(cup,"next");
  for(const table of first.tables){
    await act(cup,"rule",{no:table.no,winner:table.players.includes(admin)?admin:table.players[0],reason:"首轮成绩已核对"});
  }
  // Keep a realistic history without marking every older round as unread.
  const initial=await api.handle(players.get(admin),{action:"notices"});
  const read=initial.notices.filter(n=>n.kind!=="closed"&&n.kind!=="checkIn").map(n=>n.id);
  await api.handle(players.get(admin),{action:"notices",read});
  const round=await act(cup,"next");
  const broadcast=[];
  for(const table of round.tables.filter(t=>t.round===round.round)){
    const clients=[];
    for(const id of table.players){
      if(id===admin)continue;
      const client=await sampleClient(players.get(id).key);
      client.send({type:"TOURNAMENT_ENTER_V2",eventId:cup,tableNo:table.no});
      if(!clients.length)await client.next("TOURNAMENT_WAITING_V2");
      clients.push(client);
    }
    if(clients.length===1){
      play(clients[0],1100);
      continue;
    }
    // Advance beyond opening choices so the first delayed frame already has a board.
    const both=type=>Promise.all(clients.map(client=>client.next(type)));
    let frames=await both("MATCH_FOUND_V2");
    for(let i=0;i<28;i++){
      const seat=frames.findIndex(f=>f.state.availableActions.length);
      if(seat<0)break;
      const frame=frames[seat],command=choosePracticeCommand(frame.state,"advanced");
      if(!command)break;
      clients[seat].send({type:"GAME_COMMAND_V2",matchId:frame.matchId,commandId:randomUUID(),expectedRevision:frame.revision??0,command});
      frames=await both("STATE_UPDATED_V2");
    }
    await act(cup,"cast",{no:table.no,reason: "雷霆杯第二轮 · "+table.players.map(id=>players.get(id).name).join(" 对阵 ")});
    broadcast.push({no:table.no,match:frames[0].matchId});
    if(broadcast.length===2){
      await act(cup,"pause",{no:table.no,reason:"裁判暂停示例，可在裁判席恢复计时"});
      await both("STATE_UPDATED_V2");
    }
    clients.forEach((client,i)=>play(client,6200,broadcast.length===1?frames[i]:undefined));
  }
  // A local spectator keeps the real 30-second public feed warm for visitors.
  let token,renewAt=0;
  async function sample(){
    if(Date.now()>=renewAt){
      token=accounts.issueBotToken("rival");
      renewAt=Date.now()+45000;
    }
    for(const table of broadcast){
      if(!game.coordinatorV2.getMatch(table.match))continue;
      const response=await fetch(origin+"/api/tournaments",{method:"POST",redirect:"error",
        headers:{"Content-Type":"application/json",Authorization:"Bearer "+token,Origin:origin},
        body:JSON.stringify({action:"watch",id:cup,no:table.no})});
      await response.json();
      if(!response.ok)throw Error("Preview stream unavailable");
    }
  }
  await sample();
  const heartbeat=setInterval(()=>{
    if(!broadcast.some(t=>game.coordinatorV2.getMatch(t.match))){
      clearInterval(heartbeat);timers.delete(heartbeat);return;
    }
    void sample().catch(e=>console.warn("Preview stream",e.message));
  },4000);
  timers.add(heartbeat);
  console.log("Preview events ready",cup);
}
