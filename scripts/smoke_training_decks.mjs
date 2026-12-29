#!/usr/bin/env node
// Reuse the existing local preview and route practice games to an isolated WS fixture.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { testBattleSocket } from "./test_battle_socket.mjs";

const origin = "http://127.0.0.1:5177";
const [playwrightPath = process.env.PLAYWRIGHT_PATH, chrome = process.env.CHROME_PATH] = process.argv.slice(2);
const { chromium } = createRequire(import.meta.url)(playwrightPath ? resolve(playwrightPath) : "playwright");
const scenarios = [
  ["zh-CN", 1440, "自由练习", "开始练习", "不调度", "内置预组", "SD05 灵魂 · 练习构筑", "SD06 力量 · 练习构筑"],
  ["en-US", 375, "Practice", "Start practice", "Keep hand", "Built-in starters", "SD06 Power · Practice", "SD05 Soul · Practice"],
  ["th-TH", 320, "ฝึกเล่น", "เริ่มฝึก", "เก็บมือเดิม", "เด็คเริ่มต้นในเกม", "SD05 วิญญาณ · ฝึกซ้อม", "SD06 พลัง · ฝึกซ้อม"],
];

function checkDeck({ deck, rushDeck }, series) {
  assert.equal(deck.length, 50);
  const quantities = new Map();
  for (const id of deck) {
    const number = id.slice(0, 8);
    quantities.set(number, (quantities.get(number) ?? 0) + 1);
  }
  for (let n = 1; n <= 18; n++) {
    const number = series + "-" + String(n).padStart(3, "0");
    assert.equal(quantities.get(number), n === 1 ? 1 : n <= 3 ? 2 : 3, number);
  }
  assert.deepEqual(rushDeck, Array(9).fill(series + "-019-C"));
}

async function check(browser, fixture, [locale, width, practice, start, keep, group, own, bot]) {
  const mobile = width < 600;
  const context = await browser.newContext({
    locale, viewport: { width, height: mobile ? 680 : 900 }, isMobile: mobile, hasTouch: mobile,
    serviceWorkers: "block", acceptDownloads: false,
  });
  context.setDefaultTimeout(15000);
  try {
    await context.addInitScript(() => localStorage.setItem("hero-rush-starter-decks-v1", "1"));
    const page = await context.newPage();
    const errors = [];
    let launch, current;
    page.on("pageerror", error => errors.push(error.message));
    await context.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    await fixture.connect(context);
    await context.routeWebSocket(url => url.origin !== fixture.origin && url.origin !== "ws://127.0.0.1:5177", ws => ws.close());
    await page.routeWebSocket(fixture.origin + "/ws/", route => {
      const server = route.connectToServer();
      route.onMessage(raw => {
        const msg = JSON.parse(raw);
        if (msg.type === "SANDBOX_CREATE_V2") {
          launch = msg;
          msg.seed = "demo2";
        }
        server.send(JSON.stringify(msg));
      });
      server.onMessage(raw => {
        const msg = JSON.parse(raw);
        if (msg.type === "COMMAND_REJECTED_V2" || msg.type === "ERROR_V2") errors.push(msg.code);
        if (msg.state) current = msg;
        route.send(raw);
      });
    });

    const press = locator => mobile ? locator.tap() : locator.click();
    const button = name => page.getByRole("button", { name, exact: true });
    await page.goto(origin + "/battle");
    await press(button(practice));
    await press(page.locator('[data-practice-level="advanced"]'));
    const fields = page.locator(".hra-lobby-fields");
    const pickers = fields.locator('button[aria-haspopup="dialog"]');
    await pickers.nth(1).waitFor();
    const decks = [own, bot];
    const series = decks.map(label => label.slice(0, 4));
    for (const seat of [0, 1]) {
      await press(pickers.nth(seat));
      const menu = fields.getByRole("dialog").getByRole("region", { name: group, exact: true });
      await menu.locator("button[aria-pressed]").nth(5).waitFor();
      const starterNames = await menu.locator("button[aria-pressed]").evaluateAll(buttons => buttons.map(button => button.getAttribute("aria-label").match(/SD0[1-6]/)?.[0]));
      assert.deepEqual(starterNames, ["SD01", "SD02", "SD03", "SD04", "SD05", "SD06"]);
      for (const label of decks) {
        const option = menu.getByRole("button", { name: label, exact: true });
        await option.waitFor();
        assert.ok(await option.isEnabled());
      }
      await press(menu.getByRole("button", { name: decks[seat], exact: true }));
    }
    assert.ok(await page.locator(".hra-lobby").evaluate(el => el.scrollWidth <= el.clientWidth + 1), locale + " lobby overflow");
    await page.locator('[data-opening-order="random"]').click();
    await press(button(start));
    await button(keep).waitFor();
    // The bot controls disappear once priority returns to the player.
    for (const seat of [0, 1]) checkDeck(launch.players[seat].deckSelection, series[seat]);
    assert.equal(current.sandboxHistory.opponent.level, "advanced");
    assert.equal(current.state.pendingDecision.actor, 0);
    const [player, opponent] = current.state.players;
    assert.equal(player.hand.length, 6);
    assert.ok(player.hand.every(card => card.definitionId.startsWith(series[0] + "-")));
    assert.equal(opponent.hand.length, 0);
    await press(button(keep));
    await button(keep).waitFor({ state: "hidden" });
    assert.deepEqual(errors, []);
    console.log(locale, series.join(" vs "), "Starter labels, HRA training lists, practice opening and hand privacy passed");
  } finally {
    await context.close();
  }
}

const fixture = await testBattleSocket();
let browser;
try {
  browser = await chromium.launch({ headless: true, executablePath: chrome || undefined });
  for (const scenario of scenarios) await check(browser, fixture, scenario);
} finally {
  await browser?.close();
  await fixture.close();
}
