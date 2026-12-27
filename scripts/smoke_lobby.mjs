#!/usr/bin/env node
// Use the running 5177 preview and the local Playwright/Chrome installation.
// Exercise real private rooms, without matching anyone or touching the OS clipboard.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const [path = process.env.PLAYWRIGHT_PATH, chrome = process.env.CHROME_PATH] = process.argv.slice(2);
const { chromium } = createRequire(import.meta.url)(path ? resolve(path) : "playwright");
const origin = "http://127.0.0.1:5177";
const cases = [
  ["zh-CN", 1440, 900, "好友房"],
  ["th-TH", 320, 568, "ห้องเพื่อน"],
  ["en-US", 375, 700, "Friend room"],
  ["en-US", 980, 686, "Friend room"],
];

async function checkLobby(browser, [locale, width, height, friend]) {
  const ctx = await browser.newContext({
    locale, viewport: { width, height }, hasTouch: width < 500, isMobile: width < 500,
    serviceWorkers: "block", acceptDownloads: false,
  });
  ctx.setDefaultTimeout(10000);
  try {
    await ctx.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    await ctx.routeWebSocket(url => url.origin !== "ws://127.0.0.1:5177", ws => ws.close());
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    await page.addInitScript(() => {
      localStorage.setItem("hero-rush:music", JSON.stringify({ enabled: false, volume: 0 }));
      localStorage.setItem("hero-rush:theme", "light");
      Object.defineProperty(navigator, "clipboard", { value: undefined });
    });
    await page.goto(origin + "/battle");
    const main = page.locator(".hra-lobby");
    const modes = main.locator("nav button");
    const room = main.locator(".hra-lobby-code");
    const create = main.locator(".hra-lobby-access > button:enabled");
    const join = main.locator(".hra-lobby-join button");
    const wait = main.locator(".hra-lobby-wait");
    const panelColor = () => main.locator(".hra-lobby-layout").evaluate(el => getComputedStyle(el).backgroundColor);
    const checkWidth = async () => {
      const overflow = await main.evaluate(el => [el, ...el.querySelectorAll(
        "section button, .hra-lobby-form, .hra-lobby-wait, .hra-lobby-join"
      )].filter(n => n.scrollWidth - n.clientWidth > 2).map(n => n.className));
      assert.deepEqual(overflow, []);
    };
    await create.waitFor();
    assert.equal(await modes.count(), 4);
    assert.equal(await modes.nth(2).innerText(), friend);
    await checkWidth();
    await room.fill("ZZZZZZ");
    assert.equal(await join.isEnabled(), false);
    await main.getByRole("alert").waitFor();
    await room.fill("cafe55");
    assert.equal(await join.isEnabled(), true);
    const before = await panelColor();
    await main.locator("[data-theme-toggle]").click();
    assert.equal(await room.inputValue(), "CAFE55");
    assert.equal(await page.locator("html").getAttribute("data-theme"), "dark");
    assert.notEqual(await panelColor(), before);
    await checkWidth();

    await room.fill("");
    await create.click();
    const code = await wait.locator("strong").innerText();
    assert.match(code, /^[0-9A-F]{6}$/);
    await wait.locator(".hra-lobby-go").click();
    assert.equal(await wait.locator("input[readonly]").inputValue(), origin + "/battle#room=" + code);
    await checkWidth();
    await wait.locator(".hra-lobby-cancel").click();
    await create.waitFor();
    for (const i of [3, 1, 0, 2]) {
      await modes.nth(i).click();
      assert.equal(await modes.nth(i).getAttribute("aria-pressed"), "true");
      if (i === 3) {
        await main.locator('[data-practice-level="standard"]').click();
        await main.getByRole("checkbox").check();
      }
      if (i === 1) await main.locator('a[href="/login"]').waitFor();
      await checkWidth();
    }
    assert.deepEqual(errors, []);
    console.log(locale, width, "lobby, themes, invite fallback, cancel, all modes OK");
  } finally {
    await ctx.close();
  }
}

const browser = await chromium.launch({ headless: true, executablePath: chrome });
try {
  for (const scenario of cases) await checkLobby(browser, scenario);
} finally {
  await browser.close();
}
