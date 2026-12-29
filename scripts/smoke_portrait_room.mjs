// Uses the Rival demo wallet of the local preview. No requests to external services.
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
p.on("pageerror",e=>errors.push(e.message));
p.setDefaultTimeout(12000);
await p.route("**/*",route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
await p.addInitScript(()=>sessionStorage.setItem("hra:preview-user","rival"));
// Run after smoke_outfits.mjs; only the Rival account has an equipped portrait.
const peer=await browser.newPage({locale:"zh-CN",viewport:{width:1440,height:920},serviceWorkers:"block"});
peer.on("pageerror",e=>errors.push(e.message));
peer.setDefaultTimeout(12000);
await peer.route("**/*",route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
const button=(page,name)=>page.getByRole("button",{name,exact:true}).first();
try{
 await p.goto(origin+"/chat");
 const input=p.getByPlaceholder(/输入消息/);
 await input.fill("头像核对");
 await input.press("Enter");
 const face=await p.locator('img.size-8[src*="/portrait-"]').first().getAttribute("src");
 await p.goto(origin+"/battle");
 await button(p,"创建房间").click();
 const code=await p.locator("section strong").filter({hasText:/^[A-F0-9]{6}$/}).innerText();
 await peer.goto(origin+"/battle#room="+code);
 await peer.locator('input[value="'+code+'"]').waitFor();
 await button(peer,"加入房间").click();
 const image='img[src="'+face+'"]';
 await peer.locator(".hra-lobby-wait "+image).waitFor();
 await Promise.all([p,peer].map(page=>button(page,"准备").click()));
 for(const page of [peer,p]){
   const portrait=page.locator(".hra-score "+image);
   await portrait.waitFor();
   assert.ok(await portrait.evaluate(async el=>{await el.decode();return el.naturalWidth===192}));
 }
 assert.deepEqual(errors,[]);
 console.log("Portrait: chat, peer lobby and both live match perspectives OK");
}catch(e){console.error(errors,(await p.locator("body").innerText()).slice(0,350),(await peer.locator("body").innerText()).slice(0,350));throw e;}
finally{await browser.close();}
