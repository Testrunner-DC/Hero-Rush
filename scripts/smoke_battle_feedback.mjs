// Run against the single local preview. Capture Web Audio starts without changing audio output.
import { useFixture } from "./browser/entry.mjs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import assert from "node:assert/strict";
const origin = "http://127.0.0.1:5177";
const [path = process.env.PLAYWRIGHT_PATH, executablePath = process.env.CHROME_PATH] = process.argv.slice(2);
const { chromium } = createRequire(import.meta.url)(path ? resolve(path) : "playwright");
const browser = await chromium.launch({ headless: true, executablePath });
try {
  for (const [locale, width, practice, start, keep, deploy, undo, log, muted, reduced] of [
    ["zh-CN", 390, "自由练习", "开始练习", "不调度", "基地部署", "撤销", "对局记录", false, false],
    ["en-US", 375, "Practice", "Start practice", "Keep hand", "Deploy", "Undo", "Match log", true, false],
    ["th-TH", 320, "ฝึกเล่น", "เริ่มฝึก", "เก็บมือเดิม", "วางฐาน", "ย้อนกลับ", "", false, true],
  ]) {
    const context = await browser.newContext({ locale, viewport: { width, height: 740 }, isMobile: true, hasTouch: true,
      reducedMotion: reduced ? "reduce" : "no-preference", serviceWorkers: "block" });
    context.setDefaultTimeout(9000);
    await context.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    await context.routeWebSocket(url => url.origin !== "ws://127.0.0.1:5177", ws => ws.close());
    const page = await context.newPage();
    const errors = [];
    let downloads = 0;
    page.on("pageerror", e => errors.push(e.message));
    page.on("request", req => { if (new URL(req.url()).pathname.endsWith("arena.wav")) downloads++; });
    await page.addInitScript(() => {
      window.played = [];
      window.cues = [];
      window.deals = [];
      const animate = Element.prototype.animate;
      Element.prototype.animate = function (frames, options) {
        if (this.matches(".hra-opening-face")) window.deals.push(options.delay);
        return animate.call(this, frames, options);
      };
      const start = AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start = function (...args) {
        start.apply(this, args);
        if (this.loop) return; // Music uses independent looping voices.
        window.played.push({ at: args[0], duration: this.buffer.duration, context: this.context.state, offset: args[1] });
      };
      document.addEventListener("animationstart", event => {
        if (event.target.dataset.arenaCue) window.cues.push(event.target.dataset.arenaCue);
      });
    });
    const button = name => page.getByRole("button", { name, exact: true });
    await page.goto(origin + "/settings");
    const volume = page.locator("[data-battle-volume] input");
    await volume.waitFor();
    const section = page.locator("section").filter({ has: volume });
    const switches = section.getByRole("switch");
    assert.equal(await switches.count(), 2);
    assert.equal(await section.locator('a, button:not([role=switch])').count(), 0);
    assert.equal(await volume.inputValue(), "55");
    if (muted) {
      await switches.first().tap();
      await switches.last().tap();
      assert.ok(await volume.isDisabled());
    } else {
      await volume.fill("68");
      assert.equal(await volume.inputValue(), "68");
    }
    assert.equal(downloads, 0);
    assert.deepEqual(await page.evaluate(() => window.played), []);
    await page.goto(origin + "/battle");
    await button(practice).tap();
    await page.locator('[data-opening-order="random"]').tap();
    await button(start).tap();
    for (let i = 0; i < 2; i++) {
      const first = await page.locator('[data-ui-contract="hero-rush-v2-mulligan-six-card-grid"] button').first().elementHandle();
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const delays = await page.evaluate(() => window.deals.splice(0));
      if (reduced || muted) assert.deepEqual(delays, []);
      else {
        assert.equal(delays.length, 6);
        assert.ok(delays.every((delay, i) => !i || delay > delays[i-1]));
      }
      if (!muted) {
        await page.waitForFunction(n => window.played.length >= n, i === 1 ? 9 : 7);
        const opening = await page.evaluate(() => window.played.splice(0));
        assert.ok(opening.every(p => p.context === "running" && Math.abs(p.duration - 9.14) < .001));
        if (i === 1) assert.deepEqual(opening.splice(0,2).map(p => p.offset), [0,4.57]);
        assert.deepEqual(opening.map(p => p.offset),[0,0,0,0,0,0,4.57]);
        assert.ok(opening.slice(1,6).every((p,i) => Math.abs(p.at - opening[i].at - .105) < .015));
      } else assert.deepEqual(await page.evaluate(() => window.played),[]);
      if (i === 0 && !muted) {
        await first.tap();
        await page.locator(".hra-open-submit").tap();
      } else await button(keep).tap();
      await first.waitForElementState("hidden");
    }
    const counter = page.locator('[data-counter="deploy"][aria-label$="1/1"]');
    await counter.waitFor();
    if (!muted) {
      await page.waitForFunction(() => window.played.some(p => p.offset === 4.57));
      const draw = await page.evaluate(() => window.played.map(p => p.offset));
      assert.deepEqual(draw.filter(t=>[0,4.05,4.57].includes(t)),[0,4.05,0,4.57]);
    }
    await page.locator('[data-hand-edge] [data-card-id][aria-disabled="false"]').first().tap();
    const action = page.locator('[data-ui-contract="hero-rush-v2-card-actions"]').getByRole("button", { name: deploy, exact: true });
    await action.waitFor();
    await page.evaluate(() => { window.played = []; window.cues = []; });
    await action.tap();
    await page.locator('[data-counter="deploy"][aria-label$="0/1"]').waitFor();
    if (!reduced && !muted) await page.waitForFunction(() => window.cues.includes("deploy"));
    if (!muted) await page.waitForFunction(() => window.played.length === 5);
    await button(undo).tap();
    await counter.waitFor();
    assert.equal(downloads, muted ? 0 : 1);
    const downloadsDuringPlay = downloads;
    assert.deepEqual(await page.evaluate(() => window.played.map(p => p.offset)), muted ? [] : [0, 4.05, 4.57, 0, 7.04]);
    assert.deepEqual(await page.evaluate(() => window.cues), muted || reduced ? [] : ["deploy"]);
    if (log) {
      await button(log).tap();
      const toggle = page.locator("[data-sound-toggle]");
      const label = await toggle.getAttribute("aria-label");
      await toggle.tap();
      assert.notEqual(await toggle.getAttribute("aria-label"), label);
    }
    if (!muted && !reduced) {
      // Isolate the presentation layer and remove a defeated target. Its previous zone must remain the anchor.
      await useFixture(context, "feedback.jsx");
      await page.goto(origin + "/battle");
      const zone = page.locator('[data-zone="flankLeft"]');
      await zone.tap();
      const pulse = page.locator('[data-arena-cue="hit"][data-side="opponent"]');
      const [z, p] = await Promise.all([zone.boundingBox(), pulse.boundingBox()]);
      for (const [axis, size] of [["x", "width"], ["y", "height"]]) {
        assert.ok(Math.abs((z[axis] + z[size] / 2) - (p[axis] + p[size] / 2)) < 1);
      }
      await pulse.waitFor({state: "detached"});
      console.log("Hit anchor and cleanup passed at 70% board scale");
    }
    assert.deepEqual(errors, []);
    console.log(locale, { muted, reduced, downloadsDuringPlay }, "settings, dealing, draw, placement and undo passed");
    await context.close();
  }
} finally {
  await browser.close();
}
