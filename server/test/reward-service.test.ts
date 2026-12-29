import {expect,it,vi} from "vitest";
import {CARD_DATA_VERSION_V2} from "@hero-rush/game-core";
import {loadCardCatalog} from "../src/catalog.js";
import type {MatchFactV2} from "../src/facts/matchFactsV2.js";
import {InMemoryMatchStoreV2} from "../src/store/matchStoreV2.js";
import {RewardConflict,RewardService} from "../src/rewards/service.js";
import {identity,missingLocales} from "../src/rewards/identity.js";
import {createGameServer} from "../src/index.js";

const db=await loadCardCatalog();
const monday=Date.parse("2026-12-28T00:00:00+08:00"),day=86400000;
function fixture(){
  let now=monday;
  const store=new InMemoryMatchStoreV2();
  const service=new RewardService(store,db,id=>id!=="bot",()=>now);
  const play=(id:string,at=now,other="b")=>{
    const fact={matchId:id,mode:"ranked",cardDataVersion:CARD_DATA_VERSION_V2,
      players:[{seat:0,userId:"a"},{seat:1,userId:other}],finishReason:"game_rule",
      finishedAt:new Date(at).toISOString(),cardUsage:db.cards.filter(c=>c.card_type===1).slice(0,70)
       .flatMap(c=>["summon","attack","move","effect","deploy"].map(action=>({seat:0,cardNo:c.card_no,count:5,action})))
    } as MatchFactV2;
    store.facts.set(id,fact);
    return fact;
  };
  return {store,service,play,advance:(ms:number)=>now+=ms};
}
it("credits a single login per account and Beijing day without backfilling missed logins",async()=>{
  const {service,advance}=fixture();
  const existing=await service.sync("a");
  advance(day-1);
  const results=await Promise.all([service.enroll("a"),service.open("a").then(v=>v.loginAward),service.enroll("a")]);
  expect(results.filter(Boolean)).toEqual([{points:40,day:monday}]);
  const first=await service.open("a");
  expect(first.loginAward).toBeUndefined();
  expect(first).toMatchObject({balance:40,earned:40,dailyLoginPoints:40,tasks:existing.tasks,
    entries:[{title:"每日登录",delta:40,start:monday}]});
  advance(1);
  expect(await service.sync("a")).toMatchObject({balance:40,dailyLoginPoints:0});
  expect(await service.enroll("a")).toEqual({points:40,day:monday+day});
  expect(await service.open("a")).toMatchObject({balance:80,earned:80,dailyLoginPoints:40});
  advance(5*day);
  const returned=await service.open("a");
  expect(returned.balance).toBe(120);
  expect(returned.entries.map(e=>e.start)).toEqual([monday+6*day,monday+day,monday]);
  expect((await service.open("b")).balance).toBe(40);
  await expect(service.enroll("guest:x")).rejects.toThrow(RewardConflict);
  await expect(service.open("bot")).rejects.toThrow(RewardConflict);
});
it("isolates players, fills offline days, serializes competing swaps and permits idempotent retry",async()=>{
  const {store,service,advance}=fixture();
  const initial=await service.sync("a");
  expect(initial.tasks).toHaveLength(4);
  const swap={slot:initial.tasks[0].slot,version:initial.version,requestId:"once-1111"};
  const [one,two]=await Promise.all([service.sync("a",swap),service.sync("a",swap)]);
  expect(one).toEqual(two);
  expect(one.daySwap).toBe(false);
  expect(one.weekSwap).toBe(true);
  const weekly=one.tasks.find(t=>t.lane==="tactics")!;
  const change=(requestId:string)=>service.sync("a",{requestId,slot:weekly.slot,version:one.version});
  const concurrent=await Promise.allSettled([change("device-a"),change("device-b")]);
  expect(concurrent.filter(r=>r.status==="fulfilled")).toHaveLength(1);
  expect((await service.sync("b")).daySwap).toBe(true);
  await expect(service.sync("bot")).rejects.toThrow(RewardConflict);
  advance(day*8);
  const active=await service.sync("a");
  expect(active.tasks).toHaveLength(6);
  expect(active.daySwap&&active.weekSwap).toBe(true);
  expect((await store.rewards.load("a"))?.items.filter(i=>i.command)).toHaveLength(2);
});
it("keeps daily and weekly replacements in their issued positions across reloads and repeated swaps",async()=>{
  const {service,advance,store}=fixture();
  await service.sync("a");
  advance(2*day);
  const initial=await service.sync("a");
  const slots=initial.tasks.map(t=>t.slot);
  expect(slots).toHaveLength(6);
  let view=initial;
  for(const [n,slot] of [slots[0],slots[2],slots[0],slots[1]].entries()){
    if(n===2){
      advance(day);
      view=await service.sync("a");
    }
    const before=view.tasks;
    const change={slot,version:view.version,requestId:"replace-"+n};
    view=await service.sync("a",change);
    expect(view.tasks.map(t=>t.slot)).toEqual(slots);
    expect(view.tasks.map(t=>t.points)).toEqual(before.map(t=>t.points));
    expect(view.tasks.find(t=>t.slot===slot)?.id).not.toBe(before.find(t=>t.slot===slot)?.id);
    expect(view.tasks.filter(t=>t.slot!==slot)).toEqual(before.filter(t=>t.slot!==slot));
    expect((await service.sync("a",change)).tasks).toEqual(view.tasks);
    expect((await service.sync("a")).tasks).toEqual(view.tasks);
  }
  expect((await store.rewards.load("a"))?.items).toHaveLength(10);
});
it("settles automatically; ignores demo and historical facts; corrects and restores without duplicate entries",async()=>{
  const {service,play,advance,store}=fixture();
  play("old",monday-1);play("example",monday,"bot");
  const initial=await service.sync("a");
  expect(initial.balance).toBe(0);
  advance(200);
  const match=play("live");
  service.afterMatch(match);
  await vi.waitFor(async()=>expect((await store.rewards.load("a"))?.balance).toBeGreaterThan(0));
  const credited=await service.sync("a");
  const tracked=await service.sync("a",undefined,0,undefined,"live");
  expect(tracked.matchProgress!.some(row=>row.current>row.before)).toBe(true);
  expect(tracked.matchProgress!.reduce((sum,row)=>sum+row.points,0)).toBe(credited.balance);
  expect((await service.sync("stranger",undefined,0,undefined,"live")).matchProgress).toBeUndefined();
  expect(credited.entries.every(e=>e.match==="live")).toBe(true);
  expect(credited.completed.map(c=>c.match)).toEqual(credited.entries.map(e=>e.match));
  expect(credited.balance).toBe(credited.entries.reduce((s,e)=>s+e.delta,0));
  expect((await service.sync("b")).balance).toBe(0);
  const decide=async(version:number,state:"void"|"valid")=>{
    await store.reviews.append({match_id:"live",version,state,action:state==="valid"?"restore":"void",
      actor:"admin",created_at:new Date().toISOString(),reason:"review"});
    await service.reviewed("live");
  };
  await decide(1,"void");
  await vi.waitFor(async()=>expect((await store.rewards.load("a"))?.balance).toBe(0));
  await decide(2,"valid");
  await Promise.all([service.sync("a"),service.sync("a")]);
  const restored=await service.sync("a");
  expect(restored.entries.length).toBe(credited.entries.length*3);
  expect(restored.balance).toEqual(credited.balance);
  expect(restored.earned).toBe(restored.balance);
});
it("shares cross-set identity, rejects missing localized art or text across the whole pool",()=>{
  const print=db.cards.find(c=>c.id==="BP01-018-MR")!;
  expect(identity(print)).toBe(identity(db.cards.find(c=>c.id==="SD01-014-R")!));
  expect(identity(print)).not.toBe(identity({...print,effect:print.effect+"!"}));
  const img={thumbWebp:"a",boardWebp:"b",detailWebp:"c"};
  const face={variants:img,localized:{en:img},cardNo:print.card_no,contentHash:"ok"};
  const check=(asset:typeof face,thai=true)=>missingLocales(print,asset,{en:"en",zh:"zh"},l=>l==="zh"?"zh":"en",
    l=>({language:l,name:"name",effect:l==="th"&&!thai?"":"text"}));
  expect(check(face)).toEqual([]);
  expect(check({...face,localized:{en:{...img,boardWebp:""}}})).toEqual(["en","th"]);
  expect(check(face,false)).toEqual(["th"]);
});
it("authenticates the caller and rejects attempts to write progress or swap stale slots",async()=>{
  const {store}=fixture();
  const server=await createGameServer({host:"127.0.0.1",port:0,storeV2:store,catalog:db,
    identityVerifier:{async verify(token){return {authenticated:token==="ok",userId:"a"};}}});
  try{
    const request=(body:object,token="ok")=>fetch("http://127.0.0.1:"+server.port+"/api/rewards",
      {method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify(body)});
    expect((await request({action:"open"},"bad")).status).toBe(401);
    expect((await request({action:"open",owner:"b",amount:500})).status).toBe(400);
    expect(await (await request({action:"enroll"})).json()).toMatchObject({ok:true,loginAward:{points:40}});
    expect(await (await request({action:"enroll"})).json()).toEqual({ok:true});
    const view=await (await request({action:"open"})).json();
    expect(view.loginAward).toBeUndefined();
    expect((await request({action:"enroll",loginAward:{points:500}})).status).toBe(400);
    expect(view).toMatchObject({balance:40,earned:40,entries:[{slot:"login",delta:40}]});
    const body={action:"swap",slot:view.tasks[0].slot,requestId:"test-1234",version:view.version};
    expect((await request(body)).status).toBe(200);
    expect((await request({...body,requestId:"test-5678"})).status).toBe(409);
    expect(await store.rewards.load("b")).toBeNull();
  }finally{await server.close();}
});
