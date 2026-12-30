// Render the real controls; sample the pixels behind the text, including gradients.
import { quickSetting } from "./browser/settings.mjs";
import assert from "node:assert/strict";
import {battlePage, openBrowser} from "./battle_browser.mjs";
import {fixture} from "./browser/boardPosition.mjs";

async function readable(page, selectors) {
  await page.evaluate(() => document.fonts.ready);
  const points = await page.evaluate(list => list.map(selector => {
    const el = document.querySelector(selector);
    if (!el || !el.innerText.trim() || !el.checkVisibility()) throw Error("Missing label: " + selector);
    const rect = el.getBoundingClientRect();
    return {selector, x: Math.floor(rect.x + rect.width/2), y: Math.floor(rect.y + rect.height/2),
      ink: getComputedStyle(el).color.match(/\d+/g).slice(0,3).map(Number)};
  }), selectors);
  const hide = await page.addStyleTag({content:"*{-webkit-text-fill-color:transparent!important;text-shadow:none!important}"});
  const shot = await page.screenshot({scale:"css"});
  await hide.evaluate(el=>el.remove());
  const ratios = await page.evaluate(async ([url, points]) => {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(image, 0, 0);
    const luminance = rgb => rgb.map(x => x/255).map(x => x <= .04045 ? x/12.92 : ((x+.055)/1.055)**2.4)
      .reduce((sum, x, i) => sum+x*[.2126,.7152,.0722][i], .05);
    return points.map(({x,y,ink}) => {
      const bg = Array.from(ctx.getImageData(x,y,1,1).data).slice(0,3);
      const ratio = luminance(ink)/luminance(bg);
      return Math.max(ratio,1/ratio);
    });
  }, ["data:image/png;base64,"+shot.toString("base64"), points]);
  ratios.forEach((ratio,i)=>assert.ok(ratio >= 4.5, selectors[i]+" contrast: "+ratio));
  return Math.min(...ratios);
}

const browser = await openBrowser();
try {
  for (const mobile of [false,true]) {
    const {page,context,errors} = await battlePage(browser,"zh",mobile);
    const {view,actor,id,rear} = fixture();
    const pick = {...view, legalActions:[], availableActions:["ANSWER_DECISION"],
      pendingDecision:{id:"pick",actor,kind:"EFFECT_TARGETS",choiceKind:"card",min:1,max:1,
        choices:[view.players[actor].retreat[0].instanceId], prompt:"选择一张",
        continuation:{kind:"RESUME_EFFECT_TARGETS",activationFlow:"action",sourceCardId:rear,effectId:"void-exile-move"}}};
    for (const theme of ["light","dark"]) {
      await page.evaluate(([v,mode])=>{
        localStorage.setItem("hero-rush:theme",mode);
        window.dispatchEvent(new StorageEvent("storage",{key:"hero-rush:theme",newValue:mode}));
        window.show(v,mode);
      },[view,theme]);
      await page.locator("html[data-theme="+theme+"] .hra-match").waitFor();
      await page.locator('[data-card-id="'+id+'"]').first().click();
      await page.locator("[data-slot=target]").first().waitFor();
      await page.waitForTimeout(250);
      const slot = await readable(page,["[data-slot=target] span","[data-slot=target] + button"]);
      await page.evaluate(v=>window.show(v,"pick"),pick);
      const card = "[data-effect-choice-zone]";
      const name = card+" > span:nth-child(2)";
      await page.locator(card).first().waitFor();
      const picker = await readable(page,[".hra-zone-body details p",".hra-zone-body details + p",name]);
      await page.locator(card).first().click();
      await page.locator(card+"[aria-pressed=true]").waitFor();
      const selected = await readable(page,[name]);
      console.log(mobile?"mobile":"desktop",theme,"minimum contrast",Math.min(slot,picker,selected).toFixed(2));
    }
    assert.deepEqual(errors,[]);
    await context.close();
  }
  const origin = "http://127.0.0.1:5177";
  const page = await browser.newPage({locale:"zh-CN",viewport:{width:1440,height:900},serviceWorkers:"block"});
  await page.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  await page.addInitScript(() => sessionStorage.setItem("hra:preview-user","guest"));
  await page.goto(origin+"/builder");
  await page.locator(".hra-pool-tabs button").last().click();
  const rush = ".hra-pool .hra-print > button[aria-pressed=false]";
  await page.locator(rush).first().waitFor();
  for (const mode of ["light","dark"]) {
    if (await page.locator("html").getAttribute("data-theme") !== mode) await quickSetting(page,"[data-theme-toggle]");
    await page.locator("html[data-theme="+mode+"]").waitFor();
    const minimum = await readable(page,[rush,".hra-deck-list > header > b"]);
    console.log("builder",mode,"minimum contrast",minimum.toFixed(2));
  }
} finally { await browser.close(); }
