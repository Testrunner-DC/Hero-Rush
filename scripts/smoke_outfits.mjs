// Uses the Rival demo wallet of the local preview. No requests to external services.
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {loadEnv} from "vite";
import {mkdir} from "node:fs/promises";
const [pw,chrome]=process.argv.slice(2);
const {chromium}=createRequire(import.meta.url)(pw??"playwright");
const origin=`http://127.0.0.1:${Number(process.env.HRA_PREVIEW_PORT??5177)}`;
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
const click=name=>p.getByRole("button",{name,exact:true}).first().click();
try{
 await p.goto(origin+"/rewards?tab=store");
 await p.addLocatorHandler(p.locator("dialog.hra-login-award[open]"),notice=>notice.locator("button").click());
 await p.locator("[data-product]").first().waitFor();
 const shelves=p.locator("[data-shelf]");
 assert.equal(await shelves.count(),3);
 for(const [kind,count] of [["art",14],["avatar",4],["pair",2]]){
   const goods=p.locator('[data-shelf="'+kind+'"] [data-product]');
   assert.equal(await goods.count(),count);
   if(kind==="art")assert.ok(await goods.evaluateAll(list=>list.every(el=>el.getBoundingClientRect().bottom<=innerHeight)));
 }
 const row=p.locator('[data-shelf="art"] [data-row="rush"]');
 const weekly=await row.locator("[data-product]").evaluateAll(nodes=>nodes.map(n=>({id:n.dataset.product,price:n.querySelector(".rq-ticket").textContent.trim(),y:n.getBoundingClientRect().bottom})));
 assert.deepEqual(weekly.map(x=>x.price),["80","80","80","80","120","120","180"]);
 assert.deepEqual(await row.locator(".rq-edition").allTextContents(),
   [...weekly.slice(0,6).map(x=>x.id.split("-").slice(0,2).join("-")),"随机冲击包"]);
 assert.equal(weekly[6].id,"rush-pack");
 assert.equal(new Set(weekly.map(x=>x.y)).size,1);
 await row.getByText("随机冲击包",{exact:true}).waitFor();
 const directRush=weekly[4].id;
 const [featured,random]=await p.locator('[data-shelf="pair"] [data-product]').evaluateAll(goods=>goods.map(item=>item.dataset.product));
 assert.match(featured,/^poster-\d{2}$/);
 assert.equal(random,"back-draw");
 const featuredName=await p.locator(`[data-product="${featured}"] .rq-item-label`).textContent();
 const skin=slot=>`img[src*="/${featured}-`+slot+`.webp"]`;
 assert.equal(await p.getByRole("searchbox").count(),0);
 assert.equal(await p.locator('[data-product="solar"],[data-product="lunar"]').count(),0);
 await p.locator('button[aria-label="账号菜单"] img[src*="default-avatar-"]').waitFor();
 const art=await p.locator('[data-product$="-MR"]').first().getAttribute("data-product");
 const face=await p.locator('[data-product^="portrait-"]').first().getAttribute("data-product");
 await p.evaluate(()=>Promise.all([...document.images].map(i=>i.decode().catch(()=>{}))));
 await mkdir(".tmp",{recursive:true});
 await p.mouse.move(1,1);
 await p.screenshot({path:".tmp/weekly-shop.png"});
 console.log(await p.locator("[data-product]").evaluateAll(items=>items.map(el=>el.dataset.product)));
 const dialog=p.getByRole("dialog");
 const buy=async(id,slot)=>{
   const el=p.locator('[data-product="'+id+'"]');
   await el.click();
   if(await dialog.getByRole("button",{name:"确认兑换"}).count()){
     await dialog.getByRole("button",{name:"取消"}).click();
     await el.click();
     await dialog.getByRole("button",{name:"确认兑换"}).click();
     await el.getByText(slot?"已拥有":"已解锁").waitFor();
     await el.click();
   }
   if(!slot){
     await dialog.getByRole("link",{name:"前往组卡器选图"}).waitFor();
     assert.equal(await dialog.getByRole("button",{name:"使用"}).count(),0);
     await dialog.getByRole("button",{name:"关闭"}).click();
     return;
   }
   const equip=dialog.getByRole("button",{name:slot,exact:true});
   if(await equip.count())await equip.click();
   else await dialog.getByRole("button",{name:"关闭"}).click();
   await el.getByText("已装备").waitFor();
 };
 await buy(art);
 await buy(directRush);
 await buy(face,"使用");
 await buy(featured,"整套 使用");
 for(const [id,count] of [["art-pack",3],["rush-pack",3],["avatar-draw",1],["back-draw",1]]){
   await p.locator('[data-product="'+id+'"]').click();
   await dialog.getByRole("button",{name:/兑换并开启/}).click();
   const scene=dialog.locator(".rq-scene");
   await scene.or(dialog.locator("[data-receipt]")).waitFor();
   if(await scene.isVisible())await scene.click();
   const result=dialog.locator("[data-receipt]");
   await result.waitFor();
   assert.equal(await result.locator(":scope > div").count(),count);
   if(id==="back-draw"){
     const images=result.locator('[data-kind="pair"] img');
     assert.equal(await images.count(),2);
     assert.ok(new URL(await images.first().getAttribute("src"),origin).pathname.endsWith("-main.webp"));
     assert.ok(new URL(await images.last().getAttribute("src"),origin).pathname.endsWith("-rush.webp"));
   }
   await dialog.getByRole("button",{name:"完成"}).click();
 }
 await p.setViewportSize({width:375,height:812});
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await p.screenshot({path:".tmp/weekly-mobile.png",fullPage:true});
 await p.setViewportSize({width:1440,height:920});
 await p.reload();
 await p.locator('img[src$="/'+face+'.jpg"]').first().waitFor();
 await click("我的外观");
 const loadout=p.locator(".rq-loadout");
 await loadout.locator(skin("main")).waitFor();
 await loadout.locator(skin("rush")).waitFor();
 await loadout.locator('img[src$="/'+face+'.jpg"]').waitFor();
 assert.equal(await shelves.count(),3);
 await p.locator('[data-product="'+art+'"]').getByText("已解锁").waitFor();
 for(const id of [face,featured]){
   await p.locator('[data-product="'+id+'"][data-active=true]').waitFor();
 }
 await p.locator(`[data-product="${featured}"]`).click();
 await dialog.getByRole("button",{name:/整套 已装备/}).waitFor();
 await dialog.getByRole("button",{name:"关闭"}).click();
 await p.locator('[data-default-outfit="avatar"]').click();
 await dialog.getByRole("button",{name:"默认头像 使用"}).click();
 await loadout.locator('img[src*="default-avatar-"]').waitFor();
 await p.locator('[data-default-outfit="pair"]').click();
 await dialog.getByRole("button",{name:"主卡背 使用"}).click();
 await loadout.locator('img[src$="/card-back-main.png"]').waitFor();
 await loadout.locator(skin("rush")).waitFor();
 await p.locator(`[data-product="${featured}"]`).click();
 await dialog.getByRole("button",{name:"整套 使用"}).click();
 await loadout.locator(skin("main")).waitFor();
 await p.locator(`[data-product="${face}"]`).click();
 await dialog.getByRole("button",{name:"使用",exact:true}).click();
 await loadout.locator('img[src$="/'+face+'.jpg"]').waitFor();
 await p.locator('[data-product="'+directRush+'"]').click();
 await dialog.getByRole("link",{name:"前往组卡器选图"}).click();
 const selected=p.locator('[data-pool-print$=":'+directRush+'"]');
 await selected.getByRole("button",{name:/设为冲击卡/}).click();
 await selected.getByRole("button",{name:/已选 ×9/}).waitFor();
 assert.equal(await p.locator("[data-pool-print]").count(),10);
 await p.goto(origin+"/rewards?tab=store");
 await click("积分明细");
 await p.getByText("兑换 · 随机冲击包",{exact:true}).waitFor();
 await p.getByText("兑换 · "+featuredName,{exact:true}).waitFor();
 await p.goto(origin+"/battle");
 await click("练习");await click("开始练习");
 await p.locator('.hra-score img[src$="/'+face+'.jpg"]').first().waitFor();
 await p.locator('article[data-seat="0"] '+skin("main")).first().waitFor();
 await p.locator('article[data-seat="0"] '+skin("rush")).first().waitFor();
 assert.equal(await p.locator('article[data-seat="1"] '+skin("main")).count(),0);
 assert.deepEqual(errors,[]);
 console.log("Direct preview account: purchase, equip, reload, ledger, live sandbox both backs + seat isolation OK");
}catch(e){console.error(errors,(await p.locator("body").innerText()).slice(0,550));throw e;}
finally{await browser.close();}
