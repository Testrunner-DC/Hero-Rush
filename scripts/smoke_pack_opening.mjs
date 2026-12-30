// No wallet changes: exercise the real store with a deterministic purchase response.
import assert from "node:assert/strict";
import {createRequire} from "node:module";
const [pw,chrome]=process.argv.slice(2);
const {chromium}=createRequire(import.meta.url)(pw??"playwright");
const origin="http://127.0.0.1:"+Number(process.env.HRA_PREVIEW_PORT??5177);
const browser=await chromium.launch({headless:true,executablePath:chrome});
try{
 for(const [width,height,reduce,override,off] of [[1100,740,false,false,false],[320,720,true,false,false],[375,812,true,true,false],[960,540,false,false,true]]){
 const animate=!off&&(!reduce||override);
 const p=await browser.newPage({locale:"zh-CN",viewport:{width,height},reducedMotion:reduce?"reduce":"no-preference",serviceWorkers:"block"});
 const errors=[];
 p.on("pageerror",e=>errors.push(e.message));
 p.setDefaultTimeout(8000);
 await p.addInitScript(()=>sessionStorage.setItem("hra:preview-user","preview"));
 await p.addInitScript(prefs=>localStorage.setItem("hero-rush:battle-feedback",JSON.stringify(prefs)),{sound:false,motion:!off,motionOverride:override});
 await p.route("**/*",r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
 let orders=0,rare=false;
 await p.route(origin+"/api/rewards",async r=>{
   const body=r.request().postDataJSON();
   if(body.action!=="buy")return r.continue();
   orders++;
   const response=await r.fetch({postData:{action:"open",offset:0}});
   const data=await response.json();
   const tiers=body.id==="rush-pack"?["rushLow","rushHigh","rushLow"]:body.id==="art-pack"?["MR","SEC","MR"]:[rare?"premium":"standard"];
   const used=[];
   for(const tier of tiers)used.push(data.shop.catalog.find(item=>item.tier===tier&&!used.includes(item.id)).id);
   data.receipt={id:body.id,order:body.requestId,rewards:used};
   await r.fulfill({json:data});
 });
 await p.goto(origin+"/rewards?tab=store");
 await p.addLocatorHandler(p.locator("dialog.hra-login-award[open]"),notice=>notice.locator("button").click());
 const modal=p.locator(".rq-cinema");
 const shot=async name=>{if(process.env.HRA_SCREEN_DIR)await p.screenshot({path:process.env.HRA_SCREEN_DIR+"/"+name+width+".png"})};
 for(const run of ["art","rush","standard","premium","skip"]){
   rare=run==="premium";
   const id=run==="rush"?"rush-pack":run==="art"?"art-pack":"avatar-draw";
   await p.locator('[data-product="'+id+'"]').click();
   assert.doesNotMatch(await p.locator("dialog[open]").innerText(),/可抽取|库存|剩余|高罕|珍藏/);
   await p.getByRole("button",{name:/兑换并开启/}).click();
   await modal.waitFor();
   if(animate){
     assert.equal(await modal.getAttribute("data-step"),"-2");
     await shot("seal-"+run);
     if(run==="skip")await modal.getByText(/跳过/).click();
     else{
       if(run==="art"){
         await p.mouse.move(width/2-50,height/2);await p.mouse.down();
         await p.mouse.move(width/2+60,height/2,{steps:4});await p.mouse.up();
       }else await modal.locator(".rq-go").click();
       await modal.locator(".rq-wrapper").first().waitFor();
       assert.ok(await modal.locator(".rq-wrapper img").first().evaluate(e=>e.getAnimations().some(a=>a.animationName==="rq-rip")));
       for(const [tier,effect] of run==="rush"?[["standard","rq-flip"],["SEC","rq-impact"]]:run==="art"?[["MR","rq-flip"],["SEC","rq-impact"]]:[[run,rare?"rq-medal":"rq-pop"]]){
         await p.locator('.rq-cinema[data-tier="'+tier+'"] .rq-prize').waitFor();
         const duration=await modal.locator(".rq-prize").evaluate((el,name)=>el.getAnimations().find(a=>a.animationName===name)?.effect.getTiming().duration,effect);
         assert.ok(duration>=500, [width,tier,effect,duration].join(" "));
         const prize=modal.locator(".rq-prize");
         const before=await prize.evaluate(el=>getComputedStyle(el).transform);
         await p.waitForTimeout(180);
         assert.notEqual(await prize.evaluate(el=>getComputedStyle(el).transform),before);
         await p.waitForTimeout(duration-140);
         if(width>620)assert.ok(await modal.locator(".rq-go").evaluate(el=>{
           const box=el.getBoundingClientRect();
           return Math.abs(box.x+box.width/2-innerWidth/2)<3;
         }));
         await shot("prize-"+tier);
         if(rare)assert.match(await modal.innerText(),/秘稀/);
         if(tier==="SEC")await modal.getByText(/跳过/).click();
       }
     }
   }
   await modal.locator("[data-receipt]").waitFor();
   if(!animate)assert.equal(await modal.evaluate(el=>el.getAnimations({subtree:true}).length),0);
   assert.equal(await modal.locator("[data-receipt] >div").count(),run==="art"||run==="rush"?3:1);
   if(run==="rush"){
     const numbers=await modal.locator("[data-receipt] >div>b").allTextContents();
     for(const no of numbers)assert.match(no,/^[A-Z]{2}\d{2}-\d{3}$/);
     assert.doesNotMatch(await modal.innerText(),/低罕|高罕/);
   }
   assert.ok(await modal.evaluate(el=>el.scrollWidth<=innerWidth&&el.clientHeight===innerHeight));
   await p.waitForTimeout(430);
   await shot("result-"+run);
   await modal.getByText("完成",{exact:true}).click();
 }
 assert.equal(orders,5);assert.deepEqual(errors,[]);
 console.log({width,animate,orders});await p.close();
 }
}finally{await browser.close()}
