// Use the running local UI, an isolated match server and two preview accounts.
import { openSettings } from "./browser/settings.mjs";
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {loadEnv} from "vite";
import {testBattleSocket} from "./test_battle_socket.mjs";
import {createEvent,update} from "../server/dist/tournament/event.js";
for(const e of [loadEnv("development",process.cwd()),process.env]){
  if(Object.keys(e).some(k=>k.includes("SUPABASE")&&e[k]))throw Error("Requires local preview without database credentials");
}
const [pw,chrome]=process.argv.slice(2);
const {chromium}=createRequire(import.meta.url)(pw??"playwright");
const origin="http://127.0.0.1:5177";
process.env.BATTLE_PUBLIC_SPECTATING="true";
const fixture=await testBattleSocket();
const events=fixture.storeV2.tournaments;
const judge={id:"director",name:"Director",staff:true};
const event=createEvent({format:"swiss",limit:1,title:"雷霆杯 · 公开赛",broadcast:true},true);
update(event,judge,{action:"create"});
assert.ok(await events.save(event));
const errors=[],pages=[];
const button=(p,name)=>p.getByRole("button",{name,exact:true});
const click=(p,name)=>button(p,name).click();
let browser;
async function participant(name,mobile){
  const p=await browser.newPage({locale:"zh-CN",serviceWorkers:"block",colorScheme:mobile?"dark":"light",
    viewport:mobile?{width:390,height:844}:{width:1366,height:880}});
  pages.push(p);
  p.setDefaultTimeout(11000);
  p.on("pageerror",e=>errors.push(e.message));
  p.on("dialog",dialog=>dialog.accept());
  await fixture.connect(p.context(),{routed:false});
  await p.route("**/*",r=>{
    const url=new URL(r.request().url());
    if(url.origin!==origin)return r.abort();
    if(url.pathname.startsWith("/api/"))return r.fetch({url:fixture.origin.replace("ws:","http:")+url.pathname+url.search}).then(response=>r.fulfill({response}));
    return r.continue();
  });
  await p.addInitScript(n=>sessionStorage.setItem("hra:preview-user",n),name);
  await p.addLocatorHandler(p.locator("dialog.hra-login-award[open]"),notice=>notice.locator("button").first().click());
  await p.goto(origin+"/tournaments",{waitUntil:"domcontentloaded"});
  await p.locator(".ev-row").waitFor();
  await p.waitForFunction(()=>[...document.querySelectorAll(".hra-duel img")].filter(img=>img.naturalWidth>100).length===2);
  await p.screenshot({path:mobile?".tmp/tournaments-mobile.png":".tmp/tournaments.png"});
  await p.locator(".ev-row").click();
  await click(p,"报名并锁定卡组");
  await click(p,"签到");
  await p.locator(".ev-participant strong").filter({hasText:"已签到"}).waitFor();
  return p;
}
try{
  browser=await chromium.launch({headless:true,executablePath:chrome});
  const a=await participant("preview",false),b=await participant("rival",true);
  const [d]=await events.list();
  update(d,judge,{action:"next"});
  assert.ok(await events.save(d));
  for(const p of pages){
    await openSettings(p);
    await p.locator("[data-notifications]").click();
    await p.locator(".ev-inbox .ev-notice").filter({hasText:"本轮配对已公布"}).click();
    await p.locator("#ev-table-1:focus").waitFor();
    assert.equal(new URL(p.url()).searchParams.get("event"),d.id);
    await openSettings(p);
    await p.locator("[data-notifications]").click();
    await p.locator('.ev-notice[data-unread="false"]').filter({hasText:"本轮配对已公布"}).waitFor();
    await click(p,"全部已读");
    await p.locator('.ev-inbox .ev-notice[data-unread="true"]').first().waitFor({state:"detached"});
    assert.equal(await button(p,"全部已读").isDisabled(),true);
    await p.keyboard.press("Escape");
    await button(p,"进入比赛").waitFor();
    assert.ok(await p.locator(".hra-events").evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  }
  await click(a,"进入比赛");
  await button(a,"取消等待").waitFor();
  await a.screenshot({path:".tmp/tournament-detail.png"});
  await click(a,"取消等待");
  await click(b,"进入比赛");
  await button(b,"取消等待").waitFor();
  assert.equal(fixture.storeV2.matches.size,0);
  await a.locator('.ev-inbox[role="status"] .ev-notice').filter({hasText:"对手已入场"}).click({timeout:18000});
  await a.locator("#ev-table-1:focus").waitFor();
  await click(a,"进入比赛");
  for(const p of pages){
    await p.waitForURL(origin+"/battle");
    await button(p,"投降").waitFor();
  }
  const [linked]=await events.list();
  const table=linked.tables[0];
  const match=fixture.storeV2.matches.get(table.match);
  assert.equal(fixture.storeV2.matches.size,1);
  assert.deepEqual(match.players.map(p=>p.userId),table.players);
  for(const participant of match.players){
    const locked=linked.players.find(x=>x.id===participant.userId).locked;
    assert.deepEqual(participant.mainDeck,locked.deck);
    assert.deepEqual(participant.rushDeck,locked.rushDeck);
  }
  await b.evaluate(()=>sessionStorage.removeItem("hero-rush:v2:active-match"));
  await b.goto(origin+"/tournaments?tab=mine&event="+d.id,{waitUntil:"domcontentloaded"});
  await click(b,"返回比赛");
  await b.waitForURL(origin+"/battle");
  await button(b,"投降").waitFor();
  assert.equal(fixture.storeV2.matches.size,1);
  await a.reload({waitUntil:"domcontentloaded"});
  await button(a,"投降").waitFor();
  await click(a,"投降");
  for(const p of pages)await p.locator(".hra-battle-report").waitFor();
  const [recorded]=await events.list();
  const winner=fixture.storeV2.facts.get(table.match).winnerSeat;
  assert.notEqual(winner,null);
  assert.equal(recorded.tables[0].winner,table.players[winner]);
  assert.equal(recorded.log.filter(l=>l.action==="result").length,1);
  for(const [i,p] of pages.entries()){
    const report=p.locator(".hra-battle-report");
    assert.ok(await report.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    await p.locator(".hra-result-score").evaluate(el=>Promise.all(el.getAnimations().map(anim=>anim.finished)));
    await p.screenshot({path:".tmp/event-result-"+i+".png"});
    await p.getByRole("link",{name:"返回赛事",exact:true}).click();
    await p.locator(".ev-match").getByText(/胜方/).waitFor();
    assert.equal(await button(p,"确认比赛成绩").count(),0);
  }
  assert.deepEqual(errors,[]);
  console.log("PASS tournament: register, check-in, inbox deep links, read receipts, pairing, cancel, join, locked decks, reconnect, automatic result before navigation");
}catch(error){
  for(const p of pages)console.error(p.url(),(await p.locator("body").innerText()).slice(-550));
  console.error(errors);
  throw error;
}finally{await browser?.close();await fixture.close();}
