import assert from "node:assert/strict";
import {openBrowser} from "./battle_browser.mjs";

const origin = `http://127.0.0.1:${Number(process.env.HRA_PREVIEW_PORT ?? 5177)}`;
const socketOrigin = origin.replace("http:","ws:");
const checkCutSkin = process.env.HRA_OPENING_CARD_BACK === "1";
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
    await context.routeWebSocket(url=>url.origin!==socketOrigin, ws=>ws.close());
    const page = await context.newPage();
    const openingHand = page.locator(".hra-opening");
    const boardHand = seat => page.locator(`article[data-seat="${seat}"] [data-hand-edge] [data-card-id]`);
    const errors = [], states = [];
    page.setDefaultTimeout(7500);
    page.on("pageerror",error=>errors.push(error.message));
    page.on("websocket",socket=>socket.on("framereceived",({payload})=>{
      const m = JSON.parse(String(payload));
      if (m.state?.players) states.push(m.state);
    }));
    await page.addInitScript(()=>localStorage.setItem("hero-rush:locale","zh"));
    if(checkCutSkin)await page.addInitScript(()=>sessionStorage.setItem("hra:preview-user","rival"));
    await page.addInitScript(() => {
      window.tossSounds=[];
      window.openingCuts=[];
      window.cutSkins=[];
      window.openingCollections=[];
      const animate=Element.prototype.animate;
      Element.prototype.animate=function(...args) {
        const animation=animate.apply(this,args);
        if (this.matches(".hra-cutting > img")) {
          window.openingCuts.push([Number(this.closest("[data-deck-seat]")?.dataset.deckSeat??this.closest("article").dataset.seat),this.parentElement.dataset.pile]);
          const stack=this.parentElement;
          const lower=stack.getAnimations({subtree:true}).find(clip=>clip.animationName==="hra-split");
          if(lower){
            lower.pause();
            const first=getComputedStyle(stack,"::before").translate;
            lower.currentTime=Number(lower.effect.getTiming().delay)+295;
            const frame=getComputedStyle(stack,"::before");
            window.cutSkins.push({top:this.currentSrc||this.src,lower:frame.backgroundImage,
              opacity:frame.opacity,frames:[first,frame.translate],duration:lower.effect.getComputedTiming().duration});
            lower.play();
          }
        }
        if (this.matches('[data-landing="opening-hand"]')) {
          window.openingCollections.push([animation.effect.getComputedTiming().duration, args[0][2].translate, args[0][3].translate]);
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
      const toggle = page.getByRole("switch",{name:"卡牌与对战动效"});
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
    await click("练习");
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
            .map(el=>[el.dataset.pile,new URL(el.querySelector("img").src).pathname.split("/").pop(),el.querySelector("span").textContent,el.querySelector("b").textContent])));
        const seats = await page.locator(".hra-decks").evaluateAll(rows=>rows.map(r=>Number(r.closest("article").dataset.seat)));
        assert.deepEqual([...seats].sort(),[0,1]);
        assert.deepEqual(piles,seats.map(seat=>{
          const appearance=states[0].players[seat].appearance;
          const back=slot=>appearance?.[slot] ? appearance[slot]+"-"+slot+".webp" : "card-back-"+slot+".png";
          return [["deck",back("main"),"主卡组","50"],["rush",back("rush"),"冲击卡组","9"]];
        }));
      }
      if (process.env.HRA_OPENING_SHOTS) await page.screenshot({path:".tmp/choice-"+width+".png"});
      await button.click();
      await page.locator(".hra-toss[data-reveal]").waitFor();
      assert.equal(await page.locator("article [data-hand-edge] [data-card-id]").count(), 0);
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
    const first = states.at(-1).firstPlayer;
    assert.equal(await boardHand(first).count(), 0);
    assert.equal(await boardHand(1-first).count(), 0);
    if (preference === "override" || preference === "reduced") {
      const selected = openingHand.locator(".hra-opening-cards button").first();
      await selected.click();
      await openingHand.getByRole("button", {name:"调度 1"}).click();
      const review = page.locator('[data-opening-review="true"]');
      await review.waitFor();
      assert.equal(await review.locator("[data-new-opening-card]").count(), 1);
      assert.equal(await boardHand(first).count(), 0);
      await page.waitForTimeout(550);
      assert.ok(await review.isVisible());
      assert.equal(await boardHand(first).count(), 0);
      await review.waitFor({ state: "detached" });
    } else await openingHand.getByRole("button", {name:"不调度"}).click();
    await page.locator(`.hra-opening[data-opening-seat="${1-first}"]:not([data-opening-review])`).waitFor();
    assert.equal(await boardHand(first).count(), 6);
    assert.equal(await boardHand(1-first).count(), 0);
    if (quiet) assert.deepEqual(await page.evaluate(() => window.openingCollections), []);
    else {
      await page.waitForFunction(() => window.openingCollections.length >= 6);
      const frames = await page.evaluate(() => window.openingCollections[0]);
      assert.ok(frames[0] >= 320 && frames[0] <= 360);
      assert.notEqual(frames[1], frames[2]);
    }
    if (preference === "disabled") {
      await openingHand.locator(".hra-opening-cards button").first().click();
      await openingHand.getByRole("button", {name:"调度 1"}).click();
      const review = page.locator('[data-opening-review="true"]');
      await review.waitFor();
      assert.equal(await review.locator("[data-new-opening-card]").count(), 1);
      assert.equal(await boardHand(1-first).count(), 0);
      assert.equal(await page.locator('.hra-turn-notice[data-turn="1"]').count(), 0);
      await review.waitFor({ state: "detached" });
    } else await openingHand.getByRole("button", {name:"不调度"}).click();
    const notice = page.locator('.hra-turn-notice[data-turn="1"]');
    await notice.waitFor();
    assert.match(await notice.textContent(), /第 1 回合开始/);
    const motionFrames = await notice.evaluate(async el => {
      const animation = el.getAnimations()[0];
      if (!animation) return null;
      await animation.ready;
      animation.pause();
      animation.currentTime = 40;
      const before = getComputedStyle(el).transform;
      animation.currentTime = 430;
      return [animation.effect.getComputedTiming().duration, before, getComputedStyle(el).transform];
    });
    if (quiet) assert.equal(motionFrames, null);
    else {
      assert.equal(motionFrames[0], 1400);
      assert.notEqual(motionFrames[1], motionFrames[2]);
    }
    assert.equal(await openingHand.count(), 0);
    assert.equal(await boardHand(first).count(), 8);
    const skin=await page.evaluate(()=>window.cutSkins);
    if(quiet)assert.deepEqual(skin,[]);
    else{
      assert.ok(skin.length>0,"expected a rendered split packet");
      for(const {top,lower,frames,opacity,duration} of skin){
        assert.ok(lower.includes(top));
        assert.equal(duration,640);
        assert.equal(opacity,"1");
        assert.notEqual(frames[0],frames[1]);
      }
      if(checkCutSkin&&width>=1024)assert.ok(skin.some(packet=>/poster-\d+-main\.webp$/.test(new URL(packet.top).pathname)),"expected the equipped main-deck back during the cut");
    }
    assert.deepEqual(errors,[]);
    await context.close();
    console.log("Passed",width,height,mode,choice??"",preference??"");
  }
} finally {await browser.close();}
