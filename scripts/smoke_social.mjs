// Single-use isolated preview. No requests to external services.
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
import {previewSocial} from "./preview_social.mjs";
const fixture=await testBattleSocket();
const profiles=new Map();
let social;
async function route(r){
 const req=r.request(),url=new URL(req.url());
 if(url.origin!==origin)return r.abort();
 if(url.pathname==="/__preview/rest/v1/rpc/social_v2"){
   const body=req.postDataJSON().p;
   const result=await fetch(origin+"/__preview/auth/v1/user",{headers:{Authorization:req.headers().authorization},redirect:"error"});
   if(!result.ok)return r.fulfill({status:401});
   const user=await result.json();
   profiles.set(user.id,{id:user.id,nickname:user.user_metadata.nickname});
   if(profiles.size<2)return r.fulfill({json:{count:0}});
   social??=previewSocial(profiles,fixture.storeV2);
   try{return await r.fulfill({json:await social(user.id,body)});}
   catch(e){console.error(e.message);return r.fulfill({status:409});}
 }
 if(url.pathname.startsWith("/api/"))return r.fulfill({response:await r.fetch({url:fixture.origin.replace("ws:","http:")+url.pathname+url.search})});
 return r.continue();
}
let browser;
try{
 browser=await chromium.launch({headless:true,executablePath:chrome});
 const errors=[];
 const page=async name=>{
   const p=await browser.newPage({locale:"zh-CN",serviceWorkers:"block"});
   p.setDefaultTimeout(16000);
   p.on("pageerror",e=>errors.push(e.message));
  await p.addLocatorHandler(p.locator("dialog.hra-login-award[open]"),notice=>notice.locator("button").first().click());
   await fixture.connect(p.context(),{routed:false});
   await p.route("**/*",route);
   await p.addInitScript(n=>sessionStorage.setItem("hra:preview-user",n),name);
   const ping=p.waitForResponse(r=>r.url().endsWith("/social_v2"));
   await p.goto(origin+"/chat");await ping;return p;
 };
 const click=(p,name)=>p.getByRole("button",{name,exact:true}).click();
 const open=(p,name="在线好友与约战")=>p.getByText(name,{exact:true}).click();
 const a=await page("preview"),b=await page("rival");
 await open(a);
 await a.getByPlaceholder("准确昵称或用户 ID").fill("Rival");
 await click(a,"申请好友");
 await a.getByText("等待同意",{exact:false}).first().waitFor();
 await open(b);
 await click(b,"同意");
 await click(b,"私聊");
 await b.getByPlaceholder("私聊").fill("hello-social");
 await click(b.locator("fieldset"),"发送");
 await b.getByRole("log").getByText(/hello-social/).waitFor();
 await a.reload();await open(a);await click(a,"私聊");
 await a.getByRole("log").getByText(/hello-social/).waitFor();
 await click(a,"标为已读");
 await a.goto(origin+"/battle");
 await a.getByRole("link",{name:"赛事",exact:true}).click();await a.getByText("暂无赛事",{exact:true}).waitFor();
 await a.getByRole("link",{name:"对战",exact:true}).click();
 await click(a,"创建房间");await open(a,"邀请好友");await click(a,"邀请入房");
 await a.getByText(/已发送邀请/).waitFor();
 await b.reload();await open(b);await click(b,"接受");
 await click(b,"加入房间");
 await click(a,"准备");await click(b,"准备");
 await open(a,"局内消息");await a.getByPlaceholder("发给对手").fill("in-game");await click(a,"发送");
 await open(b,"局内消息");await b.getByRole("log").getByText(/in-game/).waitFor();
 assert.deepEqual(errors,[]);
 console.log("PASS 2 sessions: request, private chat, read after reload, competition list, invite, join, ready, in-game");
}finally{await browser?.close();await fixture.close();}
