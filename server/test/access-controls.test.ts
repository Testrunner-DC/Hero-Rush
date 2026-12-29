import { afterEach, expect, it, vi } from "vitest";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { scryptSync } from "node:crypto";
import { WebSocket } from "ws";
import { PROTOCOL_VERSION_V2 as protocolVersion } from "@hero-rush/protocol";
import { AccessControls, type AccountPort } from "../src/admin/accountControls.js";
import { createGameServer } from "../src/index.js";
import { InMemoryMatchStoreV2 } from "../src/store/matchStoreV2.js";

function fixture() {
  const account = {id:"account1",username:"pilot",nickname:"Pilot",restricted:false};
  let live = "", expires = 0, notice = "";
  const log:Awaited<ReturnType<AccountPort["history"]>> = [];
  let premium=false;
  const port:AccountPort = {
    async premium(_,enabled){return premium=enabled??premium;},
    async maintenance(value) { return notice=value??notice; },
    async audit(row) {log.push(row);}, async history(){return log;},
    async recheck(id,pw){return id===account.id && pw==="current";},
    async lookup(name){return name===account.username?account:null;},
    async restrict(_,value){account.restricted=value;},
    async save(_,hash,time){live=hash;expires=Date.parse(time);},
    async take(hash){if(hash!==live||Date.now()>=expires)return null;live="";return account.id;},
    async reset(){return account.username;}
  };
  return {port,account,log};
}
afterEach(()=>{vi.unstubAllEnvs();vi.useRealTimers();});

it("rechecks password, rotates a single recovery link, rejects expiry and concurrent reuse",async()=>{
  vi.useFakeTimers();
  const {port,account,log}=fixture();
  const controls=new AccessControls(port);
  const edit={id:account.id,username:account.username,reason:"trial",enabled:true};
  expect(await controls.change("owner","print",edit)).toMatchObject({premium:true});
  expect(await controls.change("owner","print",{...edit,enabled:false})).toMatchObject({premium:false});
  await expect(controls.issue(account.id,"bad")).rejects.toThrow();
  const first=await controls.issue(account.id,"current");
  const second=await controls.issue(account.id,"current");
  const reset=(token:string)=>controls.redeem(token,"sample-new-password");
  await expect(reset(first.token)).rejects.toThrow();
  const results=await Promise.allSettled([reset(second.token),reset(second.token)]);
  expect(results.filter(r=>r.status==="fulfilled")).toHaveLength(1);
  const third=await controls.issue(account.id,"current");
  vi.advanceTimersByTime(90*86400000);
  await expect(reset(third.token)).rejects.toThrow();
  expect(JSON.stringify(log)).not.toContain(second.token);
  expect(JSON.stringify(log)).not.toContain("sample-new-password");
});

it("separates staff capabilities, audits bans and resumes real matchmaking after maintenance",async()=>{
  const {port,account,log}=fixture();
  const password="local-only";
  const hash="test:"+scryptSync(password,"test",32).toString("hex");
  for(const role of ["support","operations","referee","effects"]){
    vi.stubEnv("ADMIN_"+role.toUpperCase()+"_USERNAME",role);
    vi.stubEnv("ADMIN_"+role.toUpperCase()+"_PASSWORD_SCRYPT",hash);
  }
  const server=await createGameServer({host:"127.0.0.1",port:0,enableBattleV2:true,
    storeV2:new InMemoryMatchStoreV2(),accountPort:port,
    identityVerifier:{async verify(token){return {userId:token!,authenticated:true};}}});
  const api=(path:string,token="",body?:object)=>fetch("http://127.0.0.1:"+server.port+"/api/"+path,{
    method:body?"POST":"GET",body:body?JSON.stringify(body):undefined,headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"}});
  const login=async(username:string)=>(await (await api("admin/login","",{username,password})).json()).token;
  const sockets:WebSocket[]=[];
  try {
    const support=await login("support"),ops=await login("operations"),ref=await login("referee"),effects=await login("effects");
    expect((await api("admin/operations",support)).status).toBe(403);
    expect((await api("admin/analytics",support)).status).toBe(403);
    expect(await (await api("admin/analytics",ops)).json()).toEqual({sample:0,excluded:0,groups:[],truncated:false});
    expect((await api("admin/replays",effects)).status).toBe(403);
    expect((await api("admin/replays",ref)).status).toBe(200);
    expect((await api("admin/overview",effects)).status).toBe(200);
    expect((await (await api("admin/overview",ops)).json()).effects.registeredEffects).toHaveLength(0);
    expect((await api("admin/accounts",ref,{action:"lookup",username:"pilot"})).status).toBe(403);
    expect(await (await api("admin/accounts",support,{action:"lookup",username:"pilot"})).json()).toEqual(account);
    const edit={action:"restrict",id:account.id,username:"pilot",enabled:true,reason:"review"};
    expect((await api("admin/accounts",support,{...edit,action:"print"})).status).toBe(403);
    expect(await (await api("print-access",account.id)).json()).toEqual({canUsePremiumVariants:false});
    expect((await api("recovery/issue","",{password:"current"})).status).toBe(401);
    const issued=await (await api("recovery/issue",account.id,{password:"current"})).json();
    expect(issued.token).toHaveLength(43);
    const reset={token:issued.token,password:"example-new-password"};
    expect(await (await api("recovery/reset","",reset)).json()).toEqual({username:"pilot"});
    expect((await api("recovery/reset","",reset)).status).toBe(400);
    expect((await api("admin/accounts",support,{...edit,reason:""})).status).toBe(400);
    expect((await api("admin/accounts",support,edit)).status).toBe(200);
    expect(account.restricted).toBe(true);
    expect((await api("admin/accounts",support,{...edit,enabled:false})).status).toBe(200);
    expect(account.restricted).toBe(false);
    expect(log.some(r=>r.actor==="support"&&r.reason==="review")).toBe(true);
    const deck=JSON.parse(readFileSync(new URL("../../public/precon_sd01.json",import.meta.url),"utf8")).cards;
    const join={type:"QUEUE_JOIN_V2",protocolVersion,mode:"casual",requestId:"join",
      deckSelection:{deck,rushDeck:Array(9).fill("SD01-019-U")}};
    const next=async(ws:WebSocket)=>JSON.parse((await once(ws,"message"))[0].toString());
    for(const seat of [0,1]){
      const ws=new WebSocket("ws://127.0.0.1:"+server.port);
      sockets.push(ws);
      await once(ws,"open");
      ws.send(JSON.stringify({type:"HELLO_V2",protocolVersion,accessToken:"test-seat-"+seat}));
      expect((await next(ws)).type).toBe("READY_V2");
    }
    const [a,b]=sockets;
    a.send(JSON.stringify(join));
    expect((await next(a)).type).toBe("QUEUE_STATUS_V2");
    const paused=sockets.map(next);
    expect((await api("admin/maintenance",support,edit)).status).toBe(403);
    expect((await api("admin/maintenance",ops,edit)).status).toBe(200);
    for(const message of await Promise.all(paused)) expect(message.code).toBe("MAINTENANCE");
    expect(await (await api("access")).json()).toEqual({notice:"review"});
    b.send(JSON.stringify(join));
    expect((await next(b)).code).toBe("MAINTENANCE");
    expect((await api("admin/maintenance",ops,{...edit,enabled:false})).status).toBe(200);
    b.send(JSON.stringify(join));
    expect((await next(b)).type).toBe("QUEUE_STATUS_V2");
    const matched=sockets.map(next);
    a.send(JSON.stringify(join));
    for(const message of await Promise.all(matched))expect(message.type).toBe("MATCH_FOUND_V2");
    expect((await api("admin/audit",ops)).status).toBe(200);
  } finally {sockets.forEach(s=>s.terminate());await server.close();}
});
