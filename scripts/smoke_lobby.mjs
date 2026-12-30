#!/usr/bin/env node
// Use the running 5177 preview and the local Playwright/Chrome installation.
// Exercise real private rooms, without matching anyone or touching the OS clipboard.
import { quickSetting } from "./browser/settings.mjs";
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
    await page.locator('.hra-mast a[aria-current=page][href="/battle"]').waitFor();
    assert.equal(await page.locator('img[alt="HeroRushArena"]').count(), 1);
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
    assert.equal(await page.locator(".hra-site-footer").count(),0);
    assert.equal(await modes.nth(1).getAttribute("aria-pressed"), "true");
    if (locale === "zh-CN") {
      assert.equal(await main.getByRole("button",{name:/^本局卡组/}).count(), 1);
      await main.getByRole("button", { name: "匹配", exact: true }).waitFor();
    }
    assert.equal(await modes.nth(1).innerText(), friend);
    const checkDecks=async()=>{
      const ratios=await main.locator(".hra-deck-pick:visible").evaluateAll(buttons=>buttons.map(b=>b.offsetWidth/b.offsetHeight));
      assert.ok(ratios.every(r=>Math.abs(r-16/9)<.04),JSON.stringify(ratios));
    };
    await checkWidth();
    await checkDecks();
    await room.fill("ZZZZZZ");
    assert.equal(await join.isEnabled(), false);
    await main.getByRole("alert").waitFor();
    await room.fill("cafe55");
    assert.equal(await join.isEnabled(), true);
    const before = await panelColor();
    await quickSetting(page,"[data-theme-toggle]");
    assert.equal(await room.inputValue(), "CAFE55");
    assert.equal(await page.locator("html").getAttribute("data-theme"), "dark");
    assert.notEqual(await panelColor(), before);
    await checkWidth();

    await room.fill("");
    await create.click();
    const code = await wait.locator("strong:visible").innerText();
    assert.match(code, /^[0-9A-F]{6}$/);
    await wait.locator(".hra-lobby-go").click();
    assert.equal(await wait.locator("input[readonly]").inputValue(), origin + "/battle#room=" + code);
    await checkWidth();
    await wait.locator(".hra-lobby-cancel").click();
    await create.waitFor();
    for (const i of [1, 0, 2, 3]) {
      await modes.nth(i).click();
      await main.locator(".hra-lobby-modes button[aria-pressed=true]").and(modes.nth(i)).waitFor({timeout:3500});
      assert.equal(await modes.nth(i).getAttribute("aria-pressed"), "true",String(i));
      if (i === 1) assert.equal(await main.locator("[data-practice-level]").count(),0);
      if (i === 3) {
        if (locale === "zh-CN") {
          for (const label of ["玩家 1 卡组", "玩家 2 卡组"]) {
            assert.equal(await main.getByRole("button",{name:new RegExp("^"+label)}).count(), 1);
          }
        }
        await main.locator('[data-practice-level="standard"]').click();
        await main.getByRole("checkbox").check();
      }
      if (i === 0) await main.locator(".hra-lobby-options > .hra-lobby-levels:first-child button").first().click();
      if (i === 0) await main.locator('.hra-lobby-form .hra-deck-pick').first().waitFor();
      if (i === 2) await main.locator('a[href^="/observe/"]').first().waitFor();
      await checkWidth();
      await checkDecks();
    }
    if (locale === "zh-CN") {
      await page.goto(origin + "/battle-legacy");
      await page.waitForURL(origin + "/");
      await page.goto(origin + "/battle-v2");
      await page.waitForURL(origin + "/");
      await page.goto(origin + "/battle");
      await page.waitForURL(origin + "/battle");
      await create.waitFor();
      await checkAdmin(page);
    }
    assert.deepEqual(errors, []);
    console.log(locale, width, "lobby, themes, invite fallback, cancel, all modes OK");
  } finally {
    await ctx.close();
  }
}

// A disposable context and intercepted admin responses keep real sessions and services out of this test.
async function checkAdmin(page) {
  const service = { battleV2Enabled: true, rulesetVersion: "fixture", engineVersion: "test",
    queuedPlayers: 2, privateRooms: 1, activeMatches: 3, observers: 0 };
  const overview = { username: "Fixture", role:"effects", service, effects: {
    atoms: [{ kind: "DRAW", label: "抽取测试", category: "test", description: "test" }],
    registeredEffects: [{ cardNo: "SD01-001", effectId: "fixture-effect", label: "测试效果" }],
    implementedCards: [{ cardNo: "SD01-001", effectIds:["fixture-effect"], tests:["review"],ruleRefs:["301"] }],
  } };
  await page.route("**/api/admin/**", route => {
    const endpoint = new URL(route.request().url()).pathname;
    if (endpoint === "/api/admin/overview") return route.fulfill({ json: overview });
    if (endpoint === "/api/admin/operations") return route.fulfill({ json: null });
    return route.abort();
  });
  await page.evaluate(() => sessionStorage.setItem("hero-rush:admin-session", "local-fixture"));
  await page.goto(origin + "/admin");
  for (const text of ["V2 服务","规则 fixture"]) await page.getByText(text,{exact:true}).waitFor();
  await page.locator("nav a[href='/admin/cards/effects']").first().click();
  for (const text of ["效果原子目录", "抽取测试", "单卡效果与审核"]) {
    await page.getByText(text, { exact: true }).waitFor();
  }
  await page.getByText(/1 个准入实现 · 1 个可执行效果/).waitFor();
  await page.getByLabel("卡号或关键词").fill("fixture-effect");
  await page.getByText(/实现：fixture-effect/).waitFor();
}

const browser = await chromium.launch({ headless: true, executablePath: chrome });
try {
  for (const scenario of cases) await checkLobby(browser, scenario);
} finally {
  await browser.close();
}
