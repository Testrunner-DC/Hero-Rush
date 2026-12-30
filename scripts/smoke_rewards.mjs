// Single-use isolated preview. No requests to external services.
import { quickSetting } from "./browser/settings.mjs";
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {loadEnv} from "vite";
const [pw,chrome]=process.argv.slice(2);
const {chromium}=createRequire(import.meta.url)(pw??"playwright");
const origin="http://127.0.0.1:5177";
for(const e of [loadEnv("development",process.cwd()),process.env]){
 if(Object.keys(e).some(k=>k.includes("SUPABASE")&&e[k]))throw Error("Requires local preview without database credentials");
}
import {testBattleSocket} from "./test_battle_socket.mjs";
const fixture=await testBattleSocket();
let browser;
try{
 browser=await chromium.launch({headless:true,executablePath:chrome});
 const errors=[];
 const page=async (name,locale="zh-CN",width=1280)=>{
   const p=await browser.newPage({locale,viewport:{width,height:800},serviceWorkers:"block"});
   p.setDefaultTimeout(10000);
   p.on("pageerror",e=>errors.push(e.message));
   await fixture.connect(p.context(),{routed:false});
   await p.route("**/*",async r=>{
     const url=new URL(r.request().url());
     if(url.origin!==origin)return r.abort();
     if(url.pathname.startsWith("/api/"))return r.fulfill({response:await r.fetch({url:fixture.origin.replace("ws:","http:")+url.pathname+url.search})});
     return r.continue();
   });
   await p.addInitScript(n=>sessionStorage.setItem("hra:preview-user",n),name);
   if(name==="rival"){
     const login=p.waitForResponse(r=>r.url().endsWith("/api/rewards")&&r.request().postDataJSON()?.action==="enroll");
     await p.goto(origin+"/search");
     assert.equal((await login).status(),200);
     const award=p.locator("dialog.hra-login-award[open]");
     await award.waitFor();
     assert.match(await award.innerText(),/\+40/);
     assert.ok(await award.evaluate(el=>el.scrollWidth<=el.clientWidth&&el.getBoundingClientRect().right<=innerWidth));
     await p.mouse.click(5,5);
     await award.waitFor({state:"detached"});
   }
   await p.goto(origin+"/rewards");
   if(name==="guest"){await p.getByText("登录",{exact:true}).first().waitFor();assert.equal(await p.locator("[data-quest]").count(),0);return p;}
   await p.locator("[data-quest]").first().waitFor();
   if(name==="rival"||locale==="en")assert.equal(await p.locator(".hra-login-award").count(),0);
   assert.equal(await p.locator("[data-quest]").count(),4);
   assert.match(await p.locator('[data-lane="day"] article .rq-value').innerText(),/^\+(80|85|90)$/);
   assert.deepEqual(await p.locator('[data-lane="week"] article .rq-value').allInnerTexts(),["+120","+100","+90"]);
   assert.ok(await p.locator("[data-missions]").evaluate(el=>el.scrollWidth<=el.clientWidth+1));
   return p;
 };
 const a=await page("preview");
 const award=a.getByRole("dialog",{name:"每日登录奖励"});
 await award.waitFor();
 assert.match(await award.innerText(),/\+40/);
 await award.locator("h2").click();
 await a.waitForTimeout(5300);
 assert.ok(await award.isVisible(),"waiting or clicking the contents must not dismiss the reward");
 await a.reload();
 await award.waitFor();
 // Replay the same unread tab state to exercise both keyboard and button dismissal.
 const pending=await a.evaluate(()=>Object.entries(sessionStorage).find(([key])=>key.startsWith("hra:login-notice:")));
 await a.keyboard.press("Escape");
 await award.waitFor({state:"detached"});
 await a.reload();
 await a.locator("[data-quest]").first().waitFor();
 assert.equal(await award.count(),0);
 await a.evaluate(([key,value])=>sessionStorage.setItem(key,value),pending);
 await a.reload();
 await award.getByRole("button",{name:"确认",exact:true}).click();
 await award.waitFor({state:"detached"});
 await a.reload();
 await a.locator("[data-quest]").first().waitFor();
 assert.equal(await award.count(),0);
 async function banner(p){
   const heading=p.locator(".rq-banner h1");
   for(const theme of ["light","dark"]){
     if(await p.locator("html").getAttribute("data-theme")!==theme)await quickSetting(p,"[data-theme-toggle]");
     await p.locator('html[data-theme="'+theme+'"]').waitFor();
     const {color,accent}=await heading.evaluate(el=>({color:getComputedStyle(el).color,accent:getComputedStyle(el,"::before").backgroundColor}));
     assert.equal(color,"rgb(255, 255, 255)",theme+" banner text");
     assert.equal(accent,color,theme+" banner accent");
     const title=await heading.boundingBox(),wallet=await p.locator(".rq-wallet").boundingBox();
     assert.ok(title.x+title.width < wallet.x,theme+" title must clear the wallet");
   }
 }
 await banner(a);
 assert.match(await a.locator('[data-lane="day"] header').innerText(),/每日登录\s*\+40/);
 const swap=a.locator('[data-lane="day"] button');
 const key=()=>a.locator('[data-lane="day"] article').getAttribute("data-quest");
 const initial=await key();
 const amounts=p=>p.locator("[data-quest] .rq-value").allInnerTexts();
 const issued=await amounts(a);
 await swap.click();await a.getByRole("dialog").getByRole("button",{name:"取消"}).click();assert.equal(await key(),initial);
 await swap.click();await a.getByRole("dialog").getByRole("button",{name:"确认更换"}).click();await swap.waitFor({state:"detached"});
 const changed=await key();assert.notEqual(initial,changed);
 const weekly=a.locator('[data-lane="week"] article');
 const ids=page=>page.locator('[data-lane="week"] article').evaluateAll(nodes=>nodes.map(n=>n.dataset.quest));
 const before=await ids(a);
 assert.equal(await weekly.locator("button").count(),3);
 await weekly.nth(1).getByRole("button").click();
 await a.getByRole("dialog").getByRole("button",{name:"确认更换"}).click();
 await weekly.locator("button").first().waitFor({state:"detached"});
 const after=await ids(a);
 assert.notEqual(after[1],before[1]);
 assert.deepEqual(after,[before[0],after[1],before[2]]);
 assert.deepEqual(await amounts(a),issued);
 await a.getByText("积分明细",{exact:true}).click();
 await a.locator(".rq-ledger").getByText("每日登录",{exact:true}).waitFor();
 assert.deepEqual(await a.locator(".rq-ledger strong").allInnerTexts(),["+40"]);
 await banner(a);
 await a.reload();
 await a.locator(".rq-ledger").getByText("每日登录",{exact:true}).waitFor();
 assert.deepEqual(await a.locator(".rq-ledger strong").allInnerTexts(),["+40"]);
 await a.goto(origin+"/rewards");
 await a.locator("[data-quest]").first().waitFor();assert.equal(await key(),changed);
 assert.deepEqual(await ids(a),after);
 const b=await page("rival","th",360);
 await banner(b);
 assert.equal(await b.locator('[data-lane="day"] button').count(),1);
 assert.match(await b.locator("h1").innerText(),/ภารกิจ/);
 const c=await page("preview","en",320);
 await banner(c);
 assert.deepEqual(await ids(c),after);
 assert.deepEqual(await amounts(c),issued);
 assert.equal(await c.locator('[data-lane="day"] button').count(),0);
 assert.equal(await c.locator("h1").innerText(),"MISSIONS");
 await c.getByRole("button",{name:"Point history",exact:true}).click();
 await c.getByRole("heading",{name:"Point history",exact:true}).waitFor();
 await c.locator(".rq-ledger").getByText("Daily login",{exact:true}).waitFor();
 await banner(c);
 await page("guest");
 assert.deepEqual(errors,[]);
 console.log("Missions: guest guard, cancel, swap, reload, points, cross-device account isolation, zh/en/th and mobile OK");
}finally{await browser?.close();await fixture.close();}
