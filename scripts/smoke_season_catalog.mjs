// Only the existing local preview is used. No credentials or external resources.

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const origin = "http://127.0.0.1:5177";
const [path = process.env.PLAYWRIGHT_PATH, executablePath = process.env.CHROME_PATH] = process.argv.slice(2);
const { chromium } = createRequire(import.meta.url)(path ? resolve(path) : "playwright");
const browser = await chromium.launch({ headless: true, executablePath });
try {
  for (const [locale, width, catalog, mode, play] of [
    ["zh-CN", 1440, "冲击卡", "排位", "开始排位"],
    ["en-US", 375, "Rush Point", "Ranked", "Find ranked match"],
    ["th-TH", 320, "การ์ดรัชพอยต์", "จัดอันดับ", "เริ่มจัดอันดับ"],
  ]) {
    const context = await browser.newContext({ locale, viewport: { width, height: 760 },
      isMobile: width < 600, hasTouch: width < 600, serviceWorkers: "block" });
    context.setDefaultTimeout(10000);
    await context.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    await context.routeWebSocket(url => url.origin !== "ws://127.0.0.1:5177", ws => ws.close());
    const page = await context.newPage();
    await page.addLocatorHandler(page.locator("dialog.hra-login-award[open]"), award => award.locator("button").first().click());
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    const button = name => page.getByRole("button", { name, exact: true });
    const fits = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), locale + " overflow " + page.url());
    await page.goto(origin + "/search?q=BP01-050");
    await page.locator("article.hra-print").filter({ hasText: "BP01-050" }).first().click();
    const detail = page.locator(width < 650 ? "dialog[open]" : ".hra-archive-side");
    const switcher = detail.locator("[data-print-language]");
    const initial = locale === "zh-CN" ? "zh" : "en";
    const loaded = lang => detail.locator('img[data-face-language="' + lang + '"]').first().waitFor();
    await loaded(initial);
    assert.equal(await switcher.count(), 0);
    assert.equal(await detail.locator('img[data-face-language]:not([data-face-language="' + initial + '"])').count(), 0);
    await fits();
    await page.goto(origin + "/search?q=SD05-019");
    const results = page.locator("[data-reference-results]");
    await page.locator("article.hra-print").filter({ hasText: "SD05-019" }).getByText("SD05-019 · " + catalog, { exact: true }).waitFor();
    assert.equal(await results.count(), 0);
    await fits();
    await page.goto(origin + "/search?q=" + encodeURIComponent("ＢＰ０２００１"));
    await page.locator("article.hra-print").filter({ hasText: "BP02-001" }).waitFor();
    await page.goto(origin + "/search?q=BP02-035");
    const hawk = page.locator("article.hra-print").filter({ hasText: "BP02-035" });
    await hawk.locator('img[data-face-language="' + initial + '"]').first().waitFor();
    assert.equal(await hawk.locator("img[data-art-only]").count(), 0);
    await page.goto(origin + "/search?q=LP01-078");
    const fallback = page.locator("article.hra-print").filter({ hasText: "LP01-078" });
    await fallback.locator(initial === "zh" ? 'img[data-art-only]' : 'img[data-face-language="en"]').first().waitFor();
    if (initial === "zh") assert.equal(await fallback.locator('img[data-face-language="en"]').count(), 0);
    assert.equal(await results.count(), 0);
    await fits();
    await page.goto(origin + "/search?q=LP01");
    const tiles = page.locator("article [data-variant-index] > .hr-full-face");
    await tiles.first().waitFor();
    const sizes = await tiles.evaluateAll(nodes => nodes.map(node => {
      const img = node.querySelector("img");
      const frame = node.parentElement.getBoundingClientRect();
      const box = img.getBoundingClientRect();
      return Math.max(Math.abs(frame.width - box.width), Math.abs(frame.height - box.height),
        Math.abs(frame.left - box.left), Math.abs(frame.top - box.top), Math.abs(box.width * 1041 / 746 - box.height));
    }));
    assert.ok(sizes.length > 1 && sizes.every(delta => delta < 1), "Card does not fill frame " + sizes);
    await page.goto(origin + "/search?q=CB01");
    await page.locator("article.hra-print").filter({ hasText: "CB01-007" }).waitFor();
    assert.equal(await results.locator("li").count(), 0);
    await page.locator("article.hra-print").filter({ hasText: "CB01-001" }).waitFor();
    await page.goto(origin + "/battle");
    await page.locator(".hra-lobby-modes button").first().click();
    await button(mode).click();
    await button(play).and(page.locator(":enabled")).waitFor();
    await fits();

    // Use a synthetic token and table only inside this context. Live auth is covered separately.

    const me = { rank: 1, name: "TestPlayerWithLongName", points: 1516, wins: 1, losses: 0, draws: 0, delta: 16 };
    await context.route(origin + "/api/ranked", route => route.fulfill({
      json: { season: "2026-12", window:{startsAt:"2020-12-01T00:00:00.000Z",endsAt:null},history:[],settings:{restrictions:[],name:"",initial:1500,factor:32,placement:5,gold:1500,diamond:1600,master:1700,actionMs:120000}, players: 1, me, leaders: [me] },
    }));
    await page.reload();
    await page.locator(".hra-lobby-modes button").first().click();
    await button(mode).click();
    await page.locator("summary").click();
    await page.getByText(me.name).waitFor();
    assert.ok((await page.locator("body").innerText()).includes("+16"));
    await fits();
    assert.deepEqual(errors, []);
    console.log(locale, width, "catalog, player access, synthetic standings passed");
    await context.close();
  }
} finally {
  await browser.close();
}
