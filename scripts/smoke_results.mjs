import assert from "node:assert/strict";
import {fixture} from "./browser/boardPosition.mjs";
import {battlePage,openBrowser} from "./battle_browser.mjs";

const browser=await openBrowser();
try{
 for(const [width,height,locale,reduce,override,off] of [
   [1440,900,"zh",false,false,false],[320,568,"th",true,false,false],
   [375,812,"zh",true,true,false],[1024,600,"en",false,false,true]
 ]){
   const {page,errors,context}=await battlePage(browser,locale,width<500);
   await page.setViewportSize({width,height});
   await page.emulateMedia({reducedMotion:reduce?"reduce":"no-preference"});
   await page.evaluate(settings=>localStorage.setItem("hero-rush:battle-feedback",JSON.stringify(settings)),
     {sound:false,motion:!off,motionOverride:override});
   await page.reload();
   await page.waitForFunction(()=>!!window.show);
   const motion=!off&&(!reduce||override);
   const {actor,view}=fixture();
   const show=v=>page.evaluate(v=>window.show(v,"finish"),v);
   const shot=async name=>{
     if(process.env.HRA_SCREEN_DIR)await page.screenshot({path:process.env.HRA_SCREEN_DIR+"/"+name+width+".png"});
   };
   const frames=async locator=>locator.evaluate(async el=>{
     const anim=el.getAnimations()[0];
     if(!anim)return null;
     anim.pause();await anim.ready;
     anim.currentTime=35;const a=getComputedStyle(el).transform;
     anim.currentTime=410;const b=getComputedStyle(el).transform;
     return [anim.effect.getComputedTiming().duration,a!==b];
   });
   view.players[actor].name="Nova";
   view.players[1-actor].name=width<500?"OpponentLongPlayerName":"Rival";
   view.players[actor].appearance={avatar:"portrait-BP01-075-SR"};
   view.players[1-actor].appearance={avatar:"portrait-SP01-042-MR"};
   await show(view);
   await page.locator(".hra-match").waitFor();
   const turn={...view,activePlayer:width===320?1-actor:actor,turnNumber:view.turnNumber+1,revision:view.revision+1};
   await show(turn);
   const banner=page.locator(".hra-turn-notice");
   await banner.waitFor();
   assert.equal(await banner.getAttribute("data-own"),String(width!==320));
   assert.deepEqual(await frames(banner),motion?[1400,true]:null);
   assert.ok(await banner.evaluate(el=>{
      const r=el.getBoundingClientRect(),m=el.closest(".hra-pitch").getBoundingClientRect();
      return Math.abs(r.y+r.height/2-m.y-m.height/2)<5&&Math.abs(r.x+r.width/2-m.x-m.width/2)<5&&
        r.width>=m.width*.95&&r.height>=60&&getComputedStyle(el).pointerEvents==="none";
   }));
   await shot("notice");
   const winner=width===320?1-actor:actor;
   view.players.forEach((p,i)=>p.timeline=Array.from({length:i===winner?9:6},(_,n)=>({
     ...view.players[actor].hand[0],instanceId:"rush-"+i+"-"+n,definitionId:"SD03-019-U"
   })));
   await show({...view,status:"finished",turnNumber:11,winner,revision:turn.revision+1,legalActions:[],availableActions:[]});
   const panel=page.locator(".hra-result-scene");
   await panel.waitFor();
   assert.deepEqual(await frames(panel.locator("h1")),motion?[480,true]:null);
   assert.equal(await panel.locator("[data-won=true] strong").innerText(),"9");
   assert.equal(await panel.locator("[data-won=true] [data-lit=true]").count(),9);
   assert.equal(await panel.locator(".hra-result-id bdi").first().innerText(),"Nova");
   await panel.locator(".hra-result-id img").evaluateAll(images=>Promise.all(images.map(i=>i.decode())));
   await page.waitForTimeout(600);
   assert.ok(await panel.evaluate(el=>el.scrollWidth<=innerWidth&&el.querySelector("footer").getBoundingClientRect().bottom<=innerHeight));
   await shot("settlement");
   await panel.locator("footer button").first().click();
   await page.locator('[data-ui-contract$="restore-result"]').click();
   await panel.waitFor();
   assert.deepEqual(errors,[]);
   console.log({width,locale,motion});
   await context.close();
 }
}finally{await browser.close()}
