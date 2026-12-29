// Run against the local Vite preview. All network requests stay on loopback.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const origin = "http://127.0.0.1:5177";
const [path = process.env.PLAYWRIGHT_PATH, executablePath = process.env.CHROME_PATH] = process.argv.slice(2);
const { chromium } = createRequire(import.meta.url)(path ? resolve(path) : "playwright");
const browser = await chromium.launch({ headless: true, executablePath });
const routes = [["/plaza", ".hra-deck-tile"], ["/search", ".hra-print"], ["/builder", ".hra-pool .hra-print"]];

async function checkHover(page, route, selector, enabled) {
  await page.goto(origin + route);
  await page.mouse.move(0, 0);
  const tile = page.locator(selector).first();
  await tile.waitFor();
  const before = await tile.evaluate(async element => {
    await Promise.all(element.getAnimations().map(animation => animation.finished));
    return { top: element.getBoundingClientRect().top, shadow: getComputedStyle(element).boxShadow };
  });
  await tile.hover();
  if (enabled) {
    await page.waitForFunction(selector => getComputedStyle(document.querySelector(selector)).translate === "0px -7px", selector);
    const lifted = await tile.evaluate(element => ({ top: element.getBoundingClientRect().top, duration: getComputedStyle(element).transitionDuration }));
    assert.equal(before.top - lifted.top, 7);
    assert.match(lifted.duration, /\b0\.19s\b/);
  } else {
    await page.waitForFunction(({ selector, shadow }) => getComputedStyle(document.querySelector(selector)).boxShadow !== shadow,
      { selector, shadow: before.shadow });
    assert.equal(await tile.evaluate(element => element.getBoundingClientRect().top), before.top);
  }
  await page.mouse.move(0, 0);
  await page.waitForFunction(selector => getComputedStyle(document.querySelector(selector)).translate === "none", selector);
  assert.equal(await tile.evaluate(element => element.getBoundingClientRect().top), before.top);
}

try {
  const context = await browser.newContext({ locale: "zh-CN", viewport: { width: 1440, height: 960 }, serviceWorkers: "block" });
  await context.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  await context.routeWebSocket("**/*", socket => socket.close());
  const page = await context.newPage();
  for (const [description, reducedMotion, toggle, enabled] of [
    ["default", "no-preference", false, true],
    ["system reduces motion", "reduce", false, false],
    ["explicit HRA override", "reduce", true, true],
    ["explicit HRA off", "no-preference", true, false],
  ]) {
    await page.emulateMedia({ reducedMotion });
    if (toggle) {
      await page.goto(origin + "/settings");
      const motion = page.getByRole("switch", { name: "卡牌与对战动效" });
      await motion.click();
      assert.equal(await motion.getAttribute("aria-checked"), String(enabled));
    }
    for (const [route, selector] of routes) await checkHover(page, route, selector, enabled);
    console.log(description, "passed for plaza, card search and deck builder");
  }
} finally {
  await browser.close();
}
