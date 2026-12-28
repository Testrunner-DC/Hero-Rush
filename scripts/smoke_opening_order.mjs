import assert from "node:assert/strict";
import {openBrowser} from "./battle_browser.mjs";

const origin = "http://127.0.0.1:5177";
// A transform can rotate correctly while compositing still shows a mirrored logo.
// Sample the rendered disc inside the gold rim, independent of the DOM face order.
async function checkCoinFaces(page, coin) {
  for (const [fraction, face] of [[.17,"star"],[.295,"logo"]]) {
    const clip = await coin.evaluate(async (el, fraction) => {
      const animation = el.getAnimations()[0];
      animation.pause();
      animation.currentTime = animation.effect.getComputedTiming().duration * fraction;
      await animation.ready;
      const box = el.getBoundingClientRect();
      const size = Math.round(Math.min(box.width, box.height)*.46);
      return { x:Math.round(box.x+(box.width-size)/2), y:Math.round(box.y+(box.height-size)/2), width:size, height:size };
    },fraction);
    const png = await page.screenshot({clip});
    const colors = await page.evaluate(async data=>{
      const image = await createImageBitmap(new Blob([Uint8Array.from(atob(data), c=>c.charCodeAt(0))],{type:"image/png"}));
      const ctx = new OffscreenCanvas(image.width,image.height).getContext("2d");
      ctx.drawImage(image,0,0);
      const pixels = ctx.getImageData(0,0,image.width,image.height).data;
      let gold=0, silver=0;
      for(let i=0;i<pixels.length;i+=4){
        if(pixels[i]>200 && pixels[i+1]>155 && pixels[i+2]<150) gold++;
        if(pixels[i]>195 && pixels[i+1]>195 && pixels[i+2]>195) silver++;
      }
      return {gold,silver};
    },png.toString("base64"));
    assert.ok(face==="star" ? colors.gold>100 && colors.gold>colors.silver*3 : colors.silver>100 && colors.silver>colors.gold*3,
      face+" did not render during the toss: "+JSON.stringify(colors));
  }
  await coin.evaluate(el=>el.getAnimations()[0].play());
}
const browser = await openBrowser();
try {
  for (const [width,height,mode,choice,preference] of [[1366,768,"choice","first","override"],[1440,900,"choice","second"],[390,844,"choice","first"],
    [740,360,"choice","second"],[320,568,"choice","first","reduced"],[375,812,"choice","second","disabled"],[375,740,"first"],[1200,760,"second"],[390,844,"random"]]) {
    const context = await browser.newContext({locale:"zh-CN",viewport:{width,height},hasTouch:width<1024,serviceWorkers:"block"});
    await context.route("**/*",route=>new URL(route.request().url()).origin===origin ? route.continue() : route.abort());
    await context.routeWebSocket(url=>url.origin!=="ws://127.0.0.1:5177", ws=>ws.close());
    const page = await context.newPage();
    const errors = [], states = [];
    page.setDefaultTimeout(7500);
    page.on("pageerror",error=>errors.push(error.message));
    page.on("websocket",socket=>socket.on("framereceived",({payload})=>{
      const m = JSON.parse(String(payload));
      if (m.state?.players) states.push(m.state);
    }));
    await page.addInitScript(()=>localStorage.setItem("hero-rush:locale","zh"));
    await page.addInitScript(() => {
      window.tossSounds=[];
      window.openingCuts=[];
      const animate=Element.prototype.animate;
      Element.prototype.animate=function(...args) {
        const animation=animate.apply(this,args);
        if (this.matches(".hra-cutting > img")) {
          window.openingCuts.push([Number(this.closest("article").dataset.seat),this.parentElement.dataset.pile]);
        }
        return animation;
      };
      const start = AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start = function(...args) {
        start.apply(this,args);
        if (this.buffer?.duration===1.8) {
          const samples = this.buffer.getChannelData(0);
          window.tossSounds.push([.04,.75,.89].map(f=>samples.slice(f*samples.length,(f+.04)*samples.length).some(v=>Math.abs(v)>.025)));
        }
      };
    });
    const quiet = preference === "reduced" || preference === "disabled";
    if (preference === "reduced" || preference === "override") {
      await page.emulateMedia({reducedMotion:"reduce"});
    }
    if (quiet) {
      await page.addInitScript(motion=>localStorage.setItem("hero-rush:battle-feedback",JSON.stringify({sound:false,motion})),preference!=="disabled");
    }
    if (preference === "override") {
      await page.goto(origin+"/settings");
      const toggle = page.getByRole("switch",{name:"对战动效"});
      await toggle.waitFor();
      assert.equal(await toggle.isChecked(),false);
      await toggle.click();
      assert.equal(await toggle.isChecked(),true);
      // The user's explicit choice must survive a later OS preference change.
      await page.emulateMedia({reducedMotion:"no-preference"});
      await toggle.click();
      await toggle.click();
      await page.emulateMedia({reducedMotion:"reduce"});
      assert.equal(await toggle.isChecked(),true);
    }
    await page.goto(origin+"/battle");
    const click = name=>page.getByRole("button",{name,exact:true}).first().click();
    await click("自由练习");
    if (mode==="choice") assert.equal(await page.locator('[data-opening-order="choice"]').getAttribute("aria-pressed"),"true");
    else await page.locator('[data-opening-order="'+mode+'"]').click();
    await click("开始练习");
    if (choice) {
      const coin = page.locator(".hra-toss[data-tossing] .hra-coin");
      await coin.waitFor();
      const frames = await coin.evaluate(async el=>{
        const a=el.getAnimations()[0];
        if (!a) return [null,null];
        await a.ready;
        if (a.effect.getComputedTiming().duration !== 1800) throw Error("翻币动画时长应为 1800ms");
        const first=getComputedStyle(el).transform;
        await new Promise(resolve=>setTimeout(resolve,240));
        return [first,getComputedStyle(el).transform];
      });
      if (quiet) assert.deepEqual(frames,[null,null]);
      else assert.notEqual(frames[0],frames[1]);
      if (preference==="override") await checkCoinFaces(page,coin);
      if (process.env.HRA_OPENING_SHOTS) await page.screenshot({path:".tmp/flight-"+width+".png"});
      const button = page.locator('[data-choose-order="'+choice+'"]');
      await button.waitFor();
      assert.deepEqual(await page.evaluate(()=>window.tossSounds),quiet ? [] : [[true,true,true]]);
      assert.equal(states[0].flow.kind,"SETUP_ORDER");
      const reverse = await page.locator(".hra-coin").evaluate(el=>new DOMMatrix(getComputedStyle(el).transform).m33<0);
      assert.equal(reverse,states[0].flow.actor===1);
      assert.ok(states[0].players.every(p=>p.hand.length===0 && p.deckCount===50));
      assert.equal(await page.locator(".hra-opening-face").count(),0);
      const box = await button.boundingBox();
      assert.ok(box.y>0 && box.y+box.height<=height && box.x>0 && box.x+box.width<=width);
      if (width>=1024) {
        const piles = await page.locator(".hra-decks").evaluateAll(rows=>rows.map(row=>
          [...row.querySelectorAll("[data-pile]")].sort((a,b)=>a.getBoundingClientRect().x-b.getBoundingClientRect().x)
            .map(el=>[el.dataset.pile,el.querySelector("img").src.split("/").pop(),el.querySelector("span").textContent,el.querySelector("b").textContent])));
        const layout = [["deck","card-back-main.png","主卡组","50"],["rush","card-back-rush.png","冲击卡组","9"]];
        assert.deepEqual(piles,[layout,layout]);
      }
      if (process.env.HRA_OPENING_SHOTS) await page.screenshot({path:".tmp/choice-"+width+".png"});
      await button.click();
      await page.locator(".hra-toss[data-reveal]").waitFor();
      assert.deepEqual(await page.evaluate(()=>window.openingCuts),[]);
      assert.equal(states.at(-1).firstPlayer,choice==="first"?states[0].flow.actor:1-states[0].flow.actor);
    }
    await page.locator(".hra-opening-face").first().waitFor();
    assert.equal(await page.locator(".hra-opening-face").count(),6);
    assert.equal(await page.locator(".hra-toss").count(),0);
    if (choice && width >= 1024) {
      const seat = states.at(-1).firstPlayer;
      await page.waitForFunction(()=>window.openingCuts.length);
      assert.deepEqual(await page.evaluate(()=>window.openingCuts),[[seat,"deck"]]);
    }
    if (mode==="first" || mode==="second") assert.equal(states[0].firstPlayer,mode==="first"?0:1);
    assert.equal(states.at(-1).pendingDecision.actor,states.at(-1).firstPlayer);
    assert.deepEqual(errors,[]);
    await context.close();
    console.log("Passed",width,height,mode,choice??"",preference??"");
  }
} finally {await browser.close();}
