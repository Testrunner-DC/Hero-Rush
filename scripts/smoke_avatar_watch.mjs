import {STATE_SCHEMA_VERSION_V2} from "@hero-rush/protocol";
// Render an isolated public projection without entering an active table.
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {loadEnv} from "vite";
const [pw,chrome]=process.argv.slice(2);
const {chromium}=createRequire(import.meta.url)(pw??"playwright");
const origin="http://127.0.0.1:5177";
for(const e of [loadEnv("development",process.cwd()),process.env]){
 if(Object.keys(e).some(k=>k.includes("SUPABASE")&&e[k]))throw Error("Requires local preview without database credentials");
}
const browser=await chromium.launch({headless:true,executablePath:chrome});
const p=await browser.newPage({locale:"zh-CN",viewport:{width:1440,height:920},serviceWorkers:"block"});
const errors=[];
p.on("pageerror",e=>{console.error(e.stack);errors.push(e.message)});
p.setDefaultTimeout(5000);
await p.route("**/*",route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
import {createGameV2,projectObserverBattleViewV2,hashStateV2} from "../packages/game-core/dist/index.js";
import {loadCardCatalog} from "../server/dist/catalog.js";
const {cards}=await loadCardCatalog();
const matchId="AAA111",protocolVersion=2;
const mainDeck=[...new Set(cards.filter(c=>c.id.startsWith("SD01-")&&c.card_type===1).map(c=>c.card_no))]
 .flatMap(no=>Array(3).fill(cards.find(c=>c.card_no===no).id)).slice(0,50);
const rushDeck=Array(9).fill(cards.find(c=>c.card_type===2).id);
const avatars=["portrait-BP01-075-SR","portrait-SP01-042-MR"];
const game=createGameV2({matchId,seed:"portrait",openingOrder:"first",cardDefinitions:cards,
 players:avatars.map((avatar,i)=>({name:"LongPlayerName"+i,look:{avatar},mainDeck,rushDeck}))});
const stateHash=hashStateV2(game);
const state=projectObserverBattleViewV2(game,"public",stateHash);
try{
 await p.routeWebSocket(origin.replace("http","ws")+"/ws/",ws=>ws.onMessage(data=>{
   const {type,requestId}=JSON.parse(data);
   const reply=msg=>ws.send(JSON.stringify({...msg,protocolVersion}));
   if(type==="HELLO_V2")reply({type:"READY_V2",connectionId:"demo",userId:"demo",authenticated:true,resumeToken:"aaaaaaaaaaaaaaaa"});
   if(type==="OBSERVE_MATCH_V2"){
     reply({type:"OBSERVE_OK_V2",matchId,requestId,state,viewpoint:"public",revision:0,stateHash,stateSchemaVersion:STATE_SCHEMA_VERSION_V2});
     reply({type:"SPECTATORS_V2",matchId,names:["Viewer"],avatars:[avatars[1]]});
   }
 }));
 await p.goto(origin+"/observe/"+matchId);
 await p.locator(".hra-score img").nth(1).waitFor();
 assert.equal(await p.locator("[data-hand-edge] [data-card-id]").count(),0);
 for(const width of [375,320]){
   await p.setViewportSize({width,height:800});
   const score=p.locator(".hra-touch-player");
   await score.locator("img").nth(1).waitFor();
   await p.waitForFunction(w=>document.querySelector(".hra-touch-player")?.getBoundingClientRect().right<=w,width);
   const strips=await score.evaluateAll(els=>els.map(el=>({
     name:el.querySelector("bdi").clientWidth,right:el.getBoundingClientRect().right,left:el.getBoundingClientRect().left
   })));
   assert.ok(strips.length===2&&strips.every(el=>el.name>=20&&el.right<=width&&el.left>=0),JSON.stringify(strips));
   await p.locator('[data-viewers="1"]').click();
   await p.locator('dialog[open] img[src$="'+avatars[1]+'.jpg"]').waitFor();
   await p.keyboard.press("Escape");
 }
 assert.deepEqual(errors,[]);
 console.log("Desktop and narrow 375/320 observer portraits, score and viewer list OK");
}catch(e){console.error(errors,(await p.locator("body").innerText()).slice(0,250));throw e;}
finally{await browser.close();}
