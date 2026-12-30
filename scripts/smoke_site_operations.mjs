// Exercise the real API and existing Vite UI against a disposable server only.
import { openSettings } from "./browser/settings.mjs";
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {randomUUID,scryptSync} from "node:crypto";
import {loadEnv} from "vite";
import {testBattleSocket} from "./test_battle_socket.mjs";
for(const env of [loadEnv("development",process.cwd()),process.env]){
  if(Object.keys(env).some(k=>k.includes("SUPABASE")&&env[k]))throw Error("Requires local preview without database credentials");
}
const [pw,chrome]=process.argv.slice(2);
const {chromium}=createRequire(import.meta.url)(pw??"playwright");
const origin="http://127.0.0.1:5177";
const username="Fixture",password=randomUUID();
process.env.ADMIN_USERNAME=username;
process.env.ADMIN_PASSWORD_SCRYPT="local:"+scryptSync(password,"local",32).toString("hex");
const fixture=await testBattleSocket();
let browser;
try{
  const base=fixture.origin.replace("ws:","http:");
  const login=await fetch(base+"/api/admin/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({username,password})});
  assert.equal(login.status,200);
  const auth=await login.json();
  for(let n=0;n<5;n++){
    const matchId="sample"+n;
    fixture.storeV2.facts.set(matchId,{matchId,mode:"ranked",winnerSeat:0,finishedAt:new Date().toISOString(),
      finishReason:"game_rule",players:[{seat:0,userId:"a",displayName:"Alex"},{seat:1,userId:"b",displayName:"Lee"}]});
  }
  browser=await chromium.launch({headless:true,executablePath:chrome});
  const p=await browser.newPage({locale:"zh-CN",serviceWorkers:"block",viewport:{width:1366,height:820}});
  p.setDefaultTimeout(9000);
  const errors=[];
  p.on("pageerror",e=>errors.push(e.message));
  p.on("dialog",d=>d.accept());
  await fixture.connect(p.context(),{routed:false});
  await p.route("**/*",r=>{
    const url=new URL(r.request().url());
    if(url.origin!==origin)return r.abort();
    if(url.pathname==="/__preview/admin/session")return r.fulfill({json:auth});
    if(url.pathname.startsWith("/api/"))return r.fetch({url:base+url.pathname+url.search}).then(response=>r.fulfill({response}));
    return r.continue();
  });
  await p.addInitScript(()=>sessionStorage.setItem("hra:preview-user","preview"));
  await p.addLocatorHandler(p.locator("dialog.hra-login-award[open]"),d=>d.locator("button").first().click());
  const go=path=>p.goto(origin+path,{waitUntil:"domcontentloaded"});
  const click=name=>p.getByRole("button",{name,exact:true}).click();
  await go("/battle");
  await p.locator(".hra-ranked-news span").waitFor();
  assert.match(await p.locator(".hra-ranked-news").innerText(),/Alex.*5/);
  await click("排位广播");
  assert.equal(await p.locator(".hra-news-dialog[open] article").count(),1);
  await p.keyboard.press("Escape");
  await openSettings(p);
  await p.locator(".hra-quick-panel").getByRole("button",{name:"更新日志",exact:true}).click();
  await p.locator(".hra-news-dialog[open]").waitFor();
  await p.keyboard.press("Escape");
  await go("/battle");
  await p.locator(".hra-ranked-news").waitFor();
  await openSettings(p);
  assert.equal(await p.locator(".hra-log-dot").count(),0);
  await p.keyboard.press("Escape");
  for(const width of [1366,390,320]){
    await p.setViewportSize({width,height:840});
    assert.ok(await p.locator(".hra-mast").evaluate(h=>h.scrollWidth<=h.clientWidth&&h.clientHeight<=105),"header "+width);
  }
  await p.waitForTimeout(3700);
  assert.equal(await p.locator(".hra-ranked-news span").count(),0);
  await p.setViewportSize({width:1366,height:820});
  await go("/admin/site/broadcast");
  await p.getByLabel("连胜场次",{exact:true}).fill("4");
  await p.getByLabel(/调整原因/).fill("隔离验证");
  await click("保存广播设置");
  await p.getByText(/设置已生效/).waitFor();
  await go("/admin/site/notice");
  await p.getByLabel(/维护公告 · 玩家可见/).fill("测试维护");
  await click("立即维护");
  await p.getByText(/设置已生效/).waitFor();
  await go("/battle");
  await p.locator(".hra-maintenance").waitFor();
  assert.match(await p.locator(".hra-maintenance").innerText(),/测试维护/);
  await p.locator(".hra-lobby-go").first().waitFor();
  assert.ok(await p.locator(".hra-lobby-go").first().isDisabled());
  await go("/admin/site/notice");
  await p.getByLabel(/解除原因/).fill("测试完成");
  await click("解除即时维护");
  await p.getByText(/设置已生效/).waitFor();
  assert.equal((await (await fetch(base+"/api/access")).json()).phase,"open");
  assert.deepEqual(errors,[]);
  console.log("Site smoke passed: ranked news, history, read markers, toolbar widths, admin settings, pause and resume.");
}finally{await browser?.close();await fixture.close();}
