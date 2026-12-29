// Run after smoke_outfits.mjs to use the Rival demo wallet's first weekly MR.
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {loadEnv} from "vite";
const [pw,chrome]=process.argv.slice(2);
const {chromium}=createRequire(import.meta.url)(pw??"playwright");
const origin="http://127.0.0.1:"+Number(process.env.HRA_PREVIEW_PORT??5177);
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
 const owned=p.locator('[data-product$="-MR"]').filter({hasText:"已解锁"}).first();
 const art=await owned.getAttribute("data-product");
 const no=art.replace(/-MR$/,"");
 const cards=(await p.request.get(origin+"/cards.json").then(r=>r.json())).cards;
 const originalId=cards.filter(c=>c.card_no===no).sort((a,b)=>a.rarity-b.rarity)[0].id;
 const filler=Array.from({length:18},(_,i)=>"SD01-"+String(i+1).padStart(3,"0")).filter(n=>n!==no);
 const entries=[no+":3",...filler.slice(0,15).map(n=>n+":3"),filler[15]+":2"];
 const code=Buffer.from("Art Trial|"+entries.join(",")).toString("base64");
 await p.goto(origin+"/builder#deck="+code);
 const plain=p.locator('[data-stack="'+no+'"]');
 const row=p.locator('[data-stack="'+no+':'+art+'"]');
 const choose=plain.locator("[data-art-choice]");
 await choose.click();
 await p.locator("[data-art-print] img:not([data-face-pending])").nth(1).waitFor();
 await p.locator("[data-art-print] img").evaluateAll(images=>Promise.all(images.map(i=>i.decode())));
 if(process.env.HRA_SCREEN_DIR)await p.screenshot({path:process.env.HRA_SCREEN_DIR+"/art-picker.png"});
 const original=p.locator('[data-art-print="'+originalId+'"]');
 await p.locator('[data-art-print="'+art+'"]').click();

 await row.getByText(no+" · MR").waitFor();
 await row.getByRole("button",{name:/减少/}).click();
 await p.getByRole("searchbox",{name:"搜索卡池"}).fill(no);
 const alt=p.locator('[data-pool-print="'+no+':'+art+'"]');
 const base=p.locator('[data-pool-print="'+no+'"]');
 const plus=el=>el.getByRole("button",{name:/增加/});
 await plus(alt).click();
 await plain.getByText("×2").waitFor();
 await row.getByText("×1").waitFor();
 await p.locator('[data-stack="'+filler[0]+'"]').getByRole("button",{name:/减少/}).click();
 assert.ok(await plus(alt).isDisabled());
 assert.ok(await plus(base).isDisabled());
 await p.getByRole("searchbox",{name:"搜索卡池"}).fill(filler[0]);
 await plus(p.locator('[data-pool-print="'+filler[0]+'"]')).click();
 await p.getByRole("searchbox",{name:"搜索卡池"}).fill(no);
 if(process.env.HRA_SCREEN_DIR)await p.screenshot({path:process.env.HRA_SCREEN_DIR+"/mixed-art.png"});
 await row.getByText(no+" · MR").waitFor();
 p.once("dialog",d=>d.accept());
 await click("保存");
 await p.reload();
 await p.getByText("Art Trial",{exact:true}).first().click();
 await row.locator("[data-art-choice]").click();
 assert.equal(await p.locator('[data-art-print="'+art+'"]').getAttribute("aria-pressed"),"true");
 await original.click();
 await plain.getByText("×3").waitFor();
 await p.goto(origin+"/battle");
 if(!await p.getByRole("button",{name:"自由练习",exact:true}).count())await click("好友房");
 await click("自由练习");
 await p.getByRole("button",{name:/玩家 1 卡组/}).click();
 await click("Art Trial");
 await click("开始练习");
 await p.locator('article[data-seat="0"]').first().waitFor();
 assert.deepEqual(errors,[]);
 console.log("Deck choice: weekly art, quantity, save, reload and original OK");
}catch(e){console.error(errors,(await p.locator("body").innerText()).slice(0,550));throw e;}
finally{await browser.close();}
