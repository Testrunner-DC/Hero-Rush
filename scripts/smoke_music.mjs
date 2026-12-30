// Exercise real MP3 downloads, decoder, gain graph and scene transitions on the existing preview.
import { openSettings, quickSetting } from "./browser/settings.mjs";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
const origin = "http://127.0.0.1:5177";
const [path = process.env.PLAYWRIGHT_PATH, executablePath = process.env.CHROME_PATH] = process.argv.slice(2);
const { chromium } = createRequire(import.meta.url)(path ? resolve(path) : "playwright");
const browser = await chromium.launch({ headless: true, executablePath });
try {
  for (const [locale, width, label] of [["zh-CN", 1440, "背景音乐"], ["en-US", 375, "Background music"], ["th-TH", 320, "เพลงพื้นหลัง"]]) {
    const context = await browser.newContext({ locale, viewport: { width, height: 800 }, isMobile: width < 600, hasTouch: width < 600, serviceWorkers: "block" });
    context.setDefaultTimeout(9500);
    await context.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    await context.routeWebSocket(url => url.origin !== "ws://127.0.0.1:5177", ws => ws.close());
    const page = await context.newPage();
    await page.addLocatorHandler(page.locator("dialog.hra-login-award[open]"), d=>d.locator("button").first().click());
    const errors = [], requests = [];
    page.on("pageerror", e => errors.push(e.message));
    page.on("request", req => {
      const path = new URL(req.url()).pathname;
      if (path.endsWith(".mp3")) requests.push(path.split("/").at(-1).split(".")[0]);
    });
    await page.addInitScript(() => {
      sessionStorage.setItem("hra:preview-user","preview");
      const original = AudioBufferSourceNode.prototype.start;
      window.voices = [];
      AudioBufferSourceNode.prototype.start = function (...args) {
        original.apply(this, args);
        if (!this.loop) return;
        const voice = { ended: false, duration: this.buffer.duration, offset: args[1], engine: this.context };
        window.voices.push(voice);
        this.addEventListener("ended", () => { voice.ended = true; });
      };
    });
    const audible = seconds => page.waitForFunction(d => window.voices.some(v =>
      !v.ended && Math.abs(v.duration - d) < .12 && v.engine.state === "running"), seconds);
    const quiet = () => page.waitForFunction(() => window.voices.every(v => v.ended));
    const click = loc => width < 600 ? loc.tap() : loc.click();
    const nav = url => click(page.locator('nav a[href="' + url + '"]'));
    const toggle = page.locator("[data-music-toggle]");
    await page.goto(origin + "/");
    await page.locator("[data-settings-toggle]").waitFor();
    assert.equal(requests.length, 0);
    await page.keyboard.press("Shift");
    await audible(30);
    await nav("/search");
    await audible(32);
    await nav("/plaza");
    await click(page.locator(".hra-plaza header button"));
    await page.waitForURL(origin+"/builder");
    await openSettings(page,width<600);
    await click(page.locator('.hra-quick-panel a[href="/settings"]'));
    const sw = page.getByRole("switch", {name: label, exact: true});
    await sw.waitFor();
    assert.deepEqual(requests, ["skyline", "atelier"]);
    assert.equal(await page.evaluate(() => window.voices.length), 2);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", { configurable:true, value:true });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await quiet();
    await page.evaluate(() => {
      delete document.hidden;
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await audible(32);
    assert.ok(await page.evaluate(() => window.voices.at(-1).offset > 0));
    assert.equal(requests.length, 2);
    await click(sw);
    await quiet();
    await page.reload();
    await sw.waitFor();
    assert.equal(await sw.getAttribute("aria-checked"), "false");
    await page.keyboard.press("Shift");
    assert.equal(requests.length, 2);
    await quickSetting(page,"[data-music-toggle]",width<600);
    await audible(32);
    const slider = page.locator("[data-music-volume]");
    await slider.fill("0");
    await quiet();
    await slider.fill("42");
    await audible(32);
    await nav("/battle");
    await audible(27.692);
    await page.locator("[data-settings-toggle]").waitFor();
    if (width === 1440) {
      await page.getByRole("button", {name:"练习",exact:true}).click();
      await page.getByRole("button", {name:"开始练习",exact:true}).click();
      await audible(32);
      await page.waitForFunction(() => window.voices.filter(v => !v.ended).length === 1);
      assert.equal(requests.at(-1), "duel");
      assert.ok(await toggle.evaluate(el => el.getBoundingClientRect().right <= (el.closest("header")?.getBoundingClientRect().right ?? window.innerWidth)));
    }
    assert.deepEqual(errors, []);
    console.log(locale, width, "scene changes, independent mute, pause/resume, volume and persistence passed");
    await context.close();
  }
} finally { await browser.close(); }
