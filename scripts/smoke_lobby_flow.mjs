// Exercise the single loopback UI. Real room actions go only to a disposable socket.
import {createRequire} from "node:module";
import assert from "node:assert/strict";
import {testBattleSocket} from "./test_battle_socket.mjs";
const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||"playwright");
const origin="http://127.0.0.1:5177";
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH});
process.env.BATTLE_PUBLIC_SPECTATING="true";
const spectatorToken=crypto.randomUUID();
const fixture=await testBattleSocket(undefined, {token:spectatorToken,name:"Spectator test"});
const errors=[];
async function tab(name,isolated=false){
  const page=await browser.newPage({locale:"zh-CN",serviceWorkers:"block"});
  page.setDefaultTimeout(8000);
  page.on("pageerror",e=>errors.push(e.message));
  await page.addLocatorHandler(page.locator("dialog.hra-login-award[open]"),notice=>notice.locator("button").first().click());
  await page.route("**/*",r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  if(isolated) await fixture.connect(page.context(),{routed:false});
  if(name) await page.addInitScript(n=>sessionStorage.setItem("hra:preview-user",n),name);
  return page;
}
const button=(p,name)=>p.getByRole("button",{name,exact:true});
try {
  const guest=await tab("guest");
  for(const path of ["/battle","/tournaments","/battle/sandbox","/observe/ABCDEF","/replays"]){
    await guest.goto(origin+path);
    await guest.getByRole("dialog",{name:"账号"}).waitFor();
    assert.equal(await guest.locator(".hra-lobby").count(),0);
  }
  const p=await tab();
  await p.goto(origin+"/battle#watch");
  const desks=p.locator('a[href^="/observe/"]');
  await desks.nth(1).waitFor();
  const received=[], sent=[];
  p.on("websocket",ws=>{
    if (!ws.url().endsWith("/ws/")) return;
    ws.on("framereceived",({payload})=>received.push(JSON.parse(String(payload))));
    ws.on("framesent",({payload})=>sent.push(JSON.parse(String(payload))));
  });

  await desks.first().click();
  await p.locator("[data-viewers]").waitFor();
  await p.getByRole("region",{name:"公开场面"}).waitFor();
  assert.deepEqual(Object.keys(sent.find(m=>m.type==="OBSERVE_MATCH_V2")).sort(),["matchId","protocolVersion","requestId","type"]);
  const table=received.find(f=>f.type==="OBSERVE_OK_V2");
  assert.equal(table.viewpoint,"public");
  const card=p.locator(".hra-pitch [data-zone] button[data-card-instance]").first();
  await card.hover();
  const label=(await card.getAttribute("aria-label")).split(" · ")[0];
  await p.locator('[data-ui-contract="hero-rush-v2-card-inspector"]').filter({hasText:label}).waitFor();
  for(const width of [1440,375,980,320]){
    await p.setViewportSize({width,height:width===980?450:844});
    if(width===375){
      await p.locator(".hra-touch-player").nth(1).waitFor();
      await card.hover();
      await button(p,"查看卡牌").click();
      await p.getByRole("dialog",{name:"卡牌详情"}).waitFor();
      await p.keyboard.press("Escape");
    }
    await p.locator('[data-viewers="2"]').click();
    const audience=p.getByRole("dialog",{name:"观战席"});
    await audience.getByText("Admin",{exact:true}).waitFor();
    await audience.getByText(/Vega|Atlas/).waitFor();
    await p.keyboard.press("Escape");
    for (const side of ["top","bottom"]) {
      const hand=p.locator('[data-hand-edge="'+side+'"]');
      await hand.getByAltText("隐藏手牌").first().waitFor();
      assert.equal(await hand.locator("[data-card-id]").count(),0);
    }
  }
  for (const {state} of received.filter(m=>m.type==="OBSERVE_OK_V2"||m.type==="OBSERVED_STATE_UPDATED_V2")) {
    assert.ok(state.players.every(side=>!side.hand.length && !side.baseCovered.length));
    assert.equal(state.pendingDecision,null);
    assert.deepEqual([...state.legalActions,...state.availableActions,...state.decisionCards],[]);
  }
  await button(p,"退出观战").click();
  await desks.first().waitFor();
  assert.ok(sent.every(({type})=>["HELLO_V2","OBSERVE_MATCH_V2","OBSERVE_LEAVE_V2","LIVE_TABLES_REQUEST_V2"].includes(type)),sent.map(m=>m.type).join(","));
  await p.goto(origin+"/replays");
  const records=p.getByRole("button",{name:/Admin vs/});
  await records.nth(8).waitFor();
  await records.filter({hasText:"规则终局"}).first().click();
  await button(p,"下一步").click();
  await p.locator('[data-site-feedback]').click();
  await button(p,"我的反馈").click();
  await p.locator("dialog article").nth(2).waitFor();
  await p.keyboard.press("Escape");
  for(const view of ["rankings","environment"]){
    await p.goto(origin+"/replays?view="+view);
    await p.locator(".hra-history table tbody tr").first().waitFor();
    if(view==="rankings"){
      const now=new Date();
      const previous=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth()-1,1)).toISOString().slice(0,7);
      await p.getByLabel("历史赛季").fill(previous);
      await p.getByText("赛季荣誉："+previous,{exact:false}).waitFor();
      await button(p,"本赛季").click();
      await p.getByText(/还需 2 局完成定级/).waitFor();
    }
    console.log(view,(await p.locator(".hra-history").innerText()).replaceAll("\n"," ").slice(0,190));
  }
  await p.goto(origin+"/plaza");
  const deck=p.locator(".hra-deck-tile").filter({hasText:"复仇者集结"}).filter({hasText:"Admin"}).first();
  await deck.getByText("查看详情").click();
  await p.getByText(/已关联排位 12 次/).waitFor();
  await button(p,"点赞").click();
  await button(p,"取消赞").click();
  await button(p,"点赞").waitFor();
  await p.goto(origin+"/plaza?tab=mine");
  await p.getByRole("button",{name:/云端与版本/}).click();
  const versions=p.getByRole("combobox").filter({hasText:"复仇者集结"}).first();
  await versions.locator("option").nth(2).waitFor({state:"attached"});
  await versions.selectOption({index:1});
  await p.getByLabel("历史版本").locator("option").nth(1).waitFor({state:"attached"});
  await p.goto(origin+"/chat");
  await p.getByText(/Rival 提议/).waitFor();
  await p.goto(origin+"/battle");
  await p.locator('.hra-mast a[href="/help"]').click();
  await p.locator('.hra-lesson-list button').first().filter({hasText:"✓"}).waitFor();
  await p.evaluate(()=>localStorage.setItem("hero-rush:locale","th"));
  await p.goto(origin+"/search");
  await p.locator('article b').filter({hasText:/[ก-๙]/}).first().waitFor();
  await p.close();
  const a=await tab(null,true), b=await tab("rival",true);
  const warm=[];
  a.on("response",r=>{if(r.ok() && r.url().includes("/BattleScreenV2."))warm.push(r.url());});
  await Promise.all([a,b].map(page=>page.goto(origin+"/battle")));
  await button(a,"创建房间").click();
  const room=a.locator(".hra-lobby-wait strong:visible");
  const code=await room.innerText();
  await a.waitForResponse(r=>r.url().includes("/BattleScreenV2."),{timeout:2500}).catch(()=>{});
  assert.ok(warm.length);
  async function join(value){
    await b.getByLabel("房间码",{exact:true}).fill(value);
    await button(b,"加入房间").click();
    await button(a,"准备").waitFor();
    await button(b,"准备").waitFor();
  }
  await join(code);
  await button(b,"准备").click();
  await button(b,"取消准备").waitFor();
  await a.locator(".hra-deck-pick:visible").click();
  await a.getByRole("dialog",{name:"我的卡组"}).getByRole("button",{name:/SD02/}).click();
  await button(b,"准备").waitFor();
  await b.reload();
  await button(b,"准备").waitFor();
  await button(a,"移出成员并换码").click();
  await button(b,"加入房间").waitFor();
  await room.filter({hasNotText:code}).waitFor();
  const next=await room.innerText();
  assert.notEqual(next,code);
  await join(next);
  await button(a,"解散房间").click();
  for(const page of [a,b])await button(page,"匹配").click();
  await button(a,"进入休闲匹配").click();
  await button(a,"取消等待").waitFor();
  await a.locator('.hra-mast a[href="/search"]').click();
  await a.getByText(/匹配中 · 返回大厅/).waitFor();
  await button(b,"进入休闲匹配").click();
  await a.waitForURL(origin+"/battle");
  await Promise.all([a,b].map(page=>page.locator(".hra-toss").waitFor()));
  assert.equal(fixture.storeV2.matches.size,1);
  const observer=await tab(null,true);
  await observer.route("**/__preview/auth/v1/token**",async route=>{
    const response=await route.fetch();
    await route.fulfill({response,json:{...await response.json(),access_token:spectatorToken}});
  });
  await observer.goto(origin+"/battle#watch");
  await observer.locator('a[href^="/observe/"]').first().click();
  for (const client of [observer,a,b]) await client.locator('[data-viewers="1"]').filter({hasText:"Spectator test"}).waitFor();
  await button(observer,"退出观战").click();
  for (const client of [a,b]) await client.locator('[data-viewers="0"]').waitFor();
  assert.deepEqual(errors,[]);
  console.log("Guest guard, live tables, history, replay, tickets, room preload, deck selection, resume, kick and cross-page queue passed");
} finally {await browser.close();await fixture.close();}
