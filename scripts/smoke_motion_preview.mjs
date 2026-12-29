import { useFixture } from "./browser/entry.mjs";
import assert from "node:assert/strict";
import { openBrowser } from "./battle_browser.mjs";

const browser = await openBrowser();
const origin = "http://127.0.0.1:5177";
try {
  const page = await browser.newPage({ viewport: { width: 1420, height: 890 }, locale:"zh-CN", serviceWorkers:"block", reducedMotion:"no-preference" });
  await page.context().route("**/*", r => new URL(r.request().url()).origin === origin ? r.continue() : r.abort());
  page.setDefaultTimeout(6500);
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.addInitScript(() => {
    const seen = window.previewFrames = {};
    function sample() {
      const stage = document.querySelector(".motion-stage");
      if (!stage) return requestAnimationFrame(sample);
      const step = stage.dataset.step;
      const entry = seen[step] ??= { points:[], cues:[], dealt:0 };
      const cue = stage.querySelector("[data-arena-cue]");
      const result = stage.querySelector(".hra-outcome [data-value=power]");
      if (result && Number(getComputedStyle(result.parentElement).opacity) > .6) {
        const tile = stage.querySelector("[data-card-id=guard]").getBoundingClientRect();
        const badge = result.getBoundingClientRect();
        if (Math.abs(tile.left + tile.width / 2 - badge.left - badge.width / 2) < 2) entry.result = result.textContent;
      }
      if (cue && Number(getComputedStyle(cue).opacity) > .1) {
        if (cue.dataset.strike) entry.strike = cue.dataset.strike;
        entry.cues.push(cue.dataset.arenaCue);
        const ink = cue.querySelector(".hra-contact");
        if (ink && Number(getComputedStyle(ink).opacity) > .6 && ink.getBoundingClientRect().width > 20) entry.contact = true;
      }
      const faces = Array.from(stage.querySelectorAll(".hra-opening-face"));
      entry.dealt = Math.max(entry.dealt, faces.filter(f => f.getAnimations().length).length);
      const target = stage.querySelector(step === "0" ? "[data-pile=deck] img" : step === "1" ? ".hra-opening-face"
        : step === "5" ? "[data-card-id=lead] [data-card-face]" : ".hra-flight");
      if (target && Number(getComputedStyle(target).opacity) > .15) {
        const r = target.getBoundingClientRect();
        if (r.height && r.width && r.y < innerHeight && r.right > 0) entry.points.push([Math.round(r.x),Math.round(r.y)]);
      }
      requestAnimationFrame(sample);
    }
    requestAnimationFrame(sample);
  });
  await useFixture(page, "motionSequence.tsx");
  await page.goto(origin + "/battle");
  await page.locator('.motion-stage[data-step="11"]').waitFor({timeout:18000});
  const frames = await page.evaluate(() => window.previewFrames);
  assert.equal(frames[4].result, "−1000");
  assert.equal(frames[9].strike, "ranged");
  assert.equal(frames[1].dealt,6);
  for (const i of [5,6,9]) assert(frames[i].contact, "Missing endpoint on step " + i);
  for (const i of [0,1,2,3,5,8]) {
    const points = frames[i].points;
    const distance = Math.max(...points.map(([x,y]) => Math.hypot(x-points[0][0], y-points[0][1])));
    assert(distance > 20, "Insufficient travel on step " + i + ": " + distance);
  }
  for (const [i,kind] of [[4,"effect"],[5,"attack"],[6,"intercept"],[7,"hit"],[10,"breach"]]) {
    assert(frames[i].cues.includes(kind),kind);
  }
  assert.equal(await page.locator(".hra-flight,.hra-pulse,.hra-cutting").count(),0);
  const comparison = [];
  for (const [power,tier] of [["1000","light"],["3500","medium"],["5000","heavy"],["6500","massive"]]) {
    await page.getByRole("button",{name:power,exact:true}).click();
    // A light attack finishes within a quarter second. Observe each frame,
    // since normal locator backoff can miss the entire animation.
    const measure = async kind => {
      const frame = await page.waitForFunction(([kind,tier]) => {
        const el = document.querySelector('[data-arena-cue="'+kind+'"][data-impact="'+tier+'"]');
        if (!el || Number(getComputedStyle(el).opacity) < .3) return;
        return [parseFloat(getComputedStyle(el).getPropertyValue("--beat")),
          Number(getComputedStyle(el).getPropertyValue("--force")), !!el.querySelector(".hra-pressure")];
      }, [kind,tier], {polling:"raf",timeout:3600});
      return frame.jsonValue();
    };
    const summon = await measure("summon");
    const attack = await measure("attack");
    assert.equal(summon[1],attack[1]);
    assert.equal(attack[2],Number(power)>=4000);
    if (comparison.length) {
      const previous = comparison.at(-1);
      assert(summon[0]>previous.entry && attack[0]>previous.attack && attack[1]>previous.scale);
    }
    comparison.push({power,entry:summon[0],attack:attack[0],scale:attack[1]});
  }
  console.log("Power comparison",comparison);
  await page.setViewportSize({width:390,height:844});
  const buttons = page.locator(".motion-demo nav button");
  await buttons.last().click();
  await page.locator(".hra-cutting").waitFor();
  await buttons.nth(2).click();
  await page.locator(".hra-flight").waitFor();
  await buttons.nth(3).click();
  assert.equal(await page.locator(".hra-flight,.hra-cutting").count(),0);
  await page.emulateMedia({reducedMotion:"reduce"});
  await page.locator('.motion-stage[data-step="-1"]').waitFor();
  assert.equal(await page.locator(".hra-flight,.hra-pulse,.hra-cutting").count(),0);
  await page.getByRole("button", {name:"仅播放本次"}).click();
  await page.locator(".hra-cutting").waitFor();
  await buttons.nth(3).click();
  await page.waitForFunction(() => document.querySelector('[data-arena-cue="attack"]'));
  assert.equal(await page.evaluate(() => localStorage.getItem("hero-rush:battle-feedback")), null);
  await page.unrouteAll({ behavior: "wait" });
  await page.goto(origin + "/settings");
  const toggle = page.getByRole("switch", {name:"卡牌与对战动效"});
  await toggle.waitFor();
  assert.equal(await toggle.isChecked(), false);
  await toggle.click();
  await page.reload();
  assert.equal(await toggle.isChecked(), true);
  await page.goto(origin + "/battle");
  const click = name => page.getByRole("button", {name,exact:true}).first().click();
  await click("自由练习");
  await page.locator('[data-opening-order="random"]').click();
  await click("开始练习");
  await page.locator(".hra-cutting").waitFor();
  await page.waitForFunction(() => Array.from(document.querySelectorAll(".hra-opening-face")).filter(e => e.getAnimations().length).length === 6);
  await click("不调度");
  await click("不调度");
  await page.locator('[data-hand-edge] [data-card-id][aria-disabled="false"]').first().click();
  await click("基地部署");
  await page.waitForFunction(() => document.querySelector('[data-arena-cue="deploy"]'));
  await page.locator(".hra-flight").first().waitFor();
  assert.deepEqual(errors, []);
  console.log("Preview: visible displacement, deal, cues, mobile replay and reduced motion passed");
} finally {
  await browser.close();
}
