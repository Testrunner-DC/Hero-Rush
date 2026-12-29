#!/usr/bin/env node
// Runs against the existing local preview. Fix only the opening seed so the bot acts first.
import assert from "node:assert/strict";
import { testBattleSocket } from "./test_battle_socket.mjs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const origin = "http://127.0.0.1:5177";
const fixture = await testBattleSocket();
const [playwrightPath = process.env.PLAYWRIGHT_PATH, chrome = process.env.CHROME_PATH] = process.argv.slice(2);
const { chromium } = createRequire(import.meta.url)(playwrightPath ? resolve(playwrightPath) : "playwright");
const scenarios = [
  ["zh-CN", 1440, "standard", "自由练习", "开始练习", "不调度", "撤销", "GM 面板"],
  ["en-US", 375, "easy", "Practice", "Start practice", "Keep hand", "Undo", "GM controls"],
  ["th-TH", 320, "advanced", "ฝึกเล่น", "เริ่มฝึก", "เก็บมือเดิม", "ย้อนกลับ", "แผง GM"],
];

async function check(browser, [locale, width, level, practice, start, keep, undo, gm]) {
  const mobile = width < 600;
  const context = await browser.newContext({
    locale, viewport: { width, height: mobile ? 615 : 900 }, isMobile: mobile, hasTouch: mobile,
    serviceWorkers: "block", acceptDownloads: false,
  });
  context.setDefaultTimeout(10000);
  const page = await context.newPage();
  await page.addLocatorHandler(page.locator("dialog.hra-login-award[open]"), notice => notice.locator("button").click());
  const button = name => page.getByRole("button", { name, exact: true });
  const press = locator => mobile ? locator.tap() : locator.click();
  const toggle = page.locator("[data-bot-toggle]");
  const step = page.locator("[data-bot-step]");
  const errors = [];
  let moves = 0;
    const moveTimes = [];
  let current;
  let disconnect;
  let takingOver = false;
  try {
    await context.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    await fixture.connect(context);
    await context.routeWebSocket(url => url.origin !== fixture.origin && url.origin !== "ws://127.0.0.1:5177", ws => ws.close());
    await page.routeWebSocket(fixture.origin + "/ws/", route => {
      const server = route.connectToServer();
      route.onMessage(raw => {
        const msg = JSON.parse(raw);
        if (msg.type === "SANDBOX_CREATE_V2") msg.seed = "demo2";
        if (msg.payload?.kind === "OPPONENT_STEP") { moves++; moveTimes.push(performance.now()); }
        if (msg.payload?.kind === "TAKE_OVER") takingOver = true;
        server.send(JSON.stringify(msg));
      });
      server.onMessage(raw => {
        const msg = JSON.parse(raw);
        if (msg.type === "COMMAND_REJECTED_V2" || msg.type === "ERROR_V2") errors.push(msg.code);
        if (msg.state) {
          current = msg;
          disconnect = () => Promise.all([route.close(), server.close()]);
          const { viewer, players, pendingDecision } = current.state;
          if (!takingOver && (viewer !== 0 || players[1].hand.length || players[1].baseCovered.length ||
            pendingDecision?.actor === 1 || msg.sandboxHistory?.opponent?.level !== level)) errors.push("projection");
        }
        route.send(raw);
      });
    });
    await page.goto(origin + "/battle");
    await press(button(practice));
    assert.equal(await page.locator('[data-practice-level="manual"]').getAttribute("aria-pressed"), "true");
    await press(page.locator('[data-practice-level="' + level + '"]'));
    await page.locator('input[type="checkbox"]').last().check();
    await page.locator('[data-opening-order="random"]').click();
    await press(button(start));
    await press(toggle);
    await step.waitFor();
    await delay(820);
    assert.equal(moves, 0);
    await press(step);
    await button(keep).waitFor();
    assert.equal(moves, 1);
    assert.equal(current.state.pendingDecision.actor, 0);
    await page.locator('[data-step="keep"][data-seat="0"]').waitFor();
    await press(button(keep));
    await toggle.waitFor();
    await page.waitForSelector('[data-counter="deploy"][aria-label$="0/1"]');
    await press(toggle);
    await step.waitFor();
    assert.ok(current.state.players[1].baseCoveredCount);
    const position = current.state;
    const oldStep = await step.elementHandle();
    await disconnect();
    await oldStep.waitForElementState("hidden");
    await oldStep.dispose();
    await step.waitFor();
    assert.equal(current.recovered, true);
    assert.equal(current.state.matchId, position.matchId);
    assert.equal(current.state.revision, position.revision);
    const deployment = current.journal.flatMap(entry => entry.events)
      .find(e => e.type === "BASE_DEPLOYED" && e.actor === 1);
    assert.ok(deployment && !("cardId" in deployment));
    const beforeResume = moves;
    await delay(780);
    assert.equal(moves, beforeResume);
    await press(button(undo));
    await page.waitForSelector('[data-counter="deploy"][aria-label$="1/1"]');
    await step.waitFor();
    const count = moves;
    await delay(820);
    assert.equal(moves, count);
    const resumedAt = performance.now();
    await press(toggle);
    await page.waitForSelector('[data-counter="deploy"][aria-label$="0/1"]');
    assert.ok(moveTimes[count] - resumedAt >= 900, "The bot moved before its action could be seen");
    await press(button(gm));
    const takeover = page.locator("[data-take-over]");
    await takeover.waitFor();
    page.once("dialog", d => d.dismiss());
    await press(takeover);
    await delay(740);
    assert.equal(moves, count + 1);
    assert.equal(takingOver, false);
    page.once("dialog", d => d.accept());
    await press(takeover);
    await takeover.waitFor({ state: "hidden" });
    await page.locator('[data-ui-contract="hero-rush-v2-known-base-resource"]').first().waitFor();
    assert.ok(current.state.players[1].hand.length > 0);
    const covered = current.state.players[1].baseCovered.map(card => card.instanceId);
    assert.ok(covered.length > 0);
    assert.equal(current.state.legalActions.some(option =>
      option.type === "MOVE_BATTLE_BASE" && covered.includes(option.cardId)), false);
    assert.equal(current.sandboxHistory.opponent, undefined);
    assert.equal(await toggle.count(), 0);
    assert.deepEqual(errors, []);
    console.log(locale + " " + level + " 陪练视角、暂停、单步、调度、自动部署、断线恢复、盖卡日志、撤销、继续、接管与手牌显示通过。");
  } finally {
    await context.close();
  }
}
let browser;
try {
  browser = await chromium.launch({ headless: true, executablePath: chrome || undefined });
  for (const scenario of scenarios) await check(browser, scenario);
} finally {
  await browser?.close();
  await fixture.close();
}
