#!/usr/bin/env node
// Requires an existing local preview. Only a disposable, single-owner practice room is used.
import { strict as assert } from "node:assert";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const origin = "http://127.0.0.1:5177";
const require = createRequire(import.meta.url);
const [playwrightPath = process.env.PLAYWRIGHT_PATH, chrome = process.env.CHROME_PATH] = process.argv.slice(2);
const { chromium } = require(playwrightPath ? resolve(playwrightPath) : "playwright");
const deck = [...require("../public/precon_sd01.json").cards];
deck[33] = "SP01-014-R";
deck[34] = "SP01-076-R";
deck[7] = "PB01-011-PR";
const deckSelection = { deck, rushDeck: Array(9).fill("SD01-019-U") };
const locales = [
  ["zh-CN", 1440, "练习", "开始练习", "不调度", "起动效果", "取消发动", "撤退区", "虚空区", "确认目标"],
  ["en-US", 375, "Practice", "Start practice", "Keep hand", "Activate", "Cancel effect", "Retreat", "Void", "Confirm targets"],
  ["th-TH", 375, "ฝึกเล่น", "เริ่มฝึก", "เก็บมือเดิม", "ใช้งาน", "ยกเลิกเอฟเฟกต์", "กองถอยทัพ", "วอยด์", "ยืนยันเป้าหมาย"],
];

// Both seats use this test deck. Instance ids are assigned before the setup shuffle.
function setupBoard(view) {
  const id = print => "p" + view.viewer + "-main-" + String(deck.indexOf(print)).padStart(3, "0");
  const costs = [id("SP01-076-R"), id("SD01-002-GR")];
  const missing = [...costs, id("SP01-014-R")].filter(key => !view.players[view.viewer].hand.some(card => card.instanceId === key));
  return {
    type: "SANDBOX_COMMAND_V2", protocolVersion: 2, requestId: "zone-fixture", commandId: "zone-fixture",
    matchId: view.matchId, expectedRevision: view.revision,
    payload: { kind: "ATOMIC", operations: [
      ...(missing.length ? [{ kind: "MOVE_TO_HAND", cardIds: missing }] : []),
      { kind: "DISCARD", cardIds: costs },
      { kind: "MOVE_TO_BASE", cardId: id("SD01-018-R"), face: "down" },
      { kind: "MOVE_TO_BASE", cardId: id("SD01-017-R"), face: "down" },
      { kind: "BANISH", cardIds: [id("PB01-011-PR")] },
      { kind: "PLACE_FIELD", cardId: id("SD01-012-R"), destination: "vanguard" },
    ] },
  };
}

async function check(browser, [locale, width, practice, start, keep, activate, cancel, retreat, voidLabel, confirm]) {
  const mobile = width < 600;
  const context = await browser.newContext({
    locale, viewport: { width, height: mobile ? 667 : 900 }, hasTouch: mobile, isMobile: mobile,
    serviceWorkers: "block", acceptDownloads: false,
  });
  context.setDefaultTimeout(10000);
  const page = await context.newPage();
  await page.addLocatorHandler(page.locator("dialog.hra-login-award[open]"),notice=>notice.locator("button").first().click());
  const sent = [];
  const selected = [];
  const errors = [];
  let prepared = false;
  let last;
  const button = (scope, name) => scope.getByRole("button", { name, exact: true });
  const press = locator => mobile ? locator.tap() : locator.click();
  try {
    await context.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    await context.routeWebSocket(url => url.origin !== "ws://127.0.0.1:5177", ws => ws.close());
    await page.routeWebSocket("ws://127.0.0.1:5177/ws/", route => {
      const server = route.connectToServer();
      route.onMessage(data => {
        const msg = JSON.parse(data);
        sent.push(structuredClone(msg));
        if (msg.type === "SANDBOX_CREATE_V2") msg.players.forEach(player => { player.deckSelection = deckSelection; });
        if (msg.payload?.command?.type === "ACTIVATE_EFFECT") selected.push(msg.payload.command);
        server.send(JSON.stringify(msg));
      });
      server.onMessage(data => {
        const msg = JSON.parse(data);
        if (msg.type === "COMMAND_REJECTED_V2" || msg.type === "ERROR_V2") errors.push(msg.code);
        if (msg.state?.flow.kind === "ACTION" && !prepared) {
          prepared = true;
          server.send(JSON.stringify(setupBoard(msg.state)));
        }
        if (msg.state) last = msg.state;
        // No server responses are altered. All legality, choices and placement come from the room.
        route.send(data);
      });
    });
    await page.goto(origin + "/battle");
    await press(button(page, practice));
    if (!mobile) await page.getByRole("checkbox", { name: "开启新手操作引导" }).check();
    await page.locator('[data-ui-contract="hero-rush-v2-lobby-sandbox-setup"]').waitFor();
    await page.locator('[data-opening-order="random"]').click();
    await press(button(page, start));
    await page.waitForURL(origin + "/battle/sandbox");
    await page.locator('[data-ui-contract="hero-rush-v2-fullscreen-sandbox"]').waitFor();
    for (let i = 0; i < 2; i++) {
      const previous = await page.locator('[data-ui-contract="hero-rush-v2-mulligan-six-card-grid"] button').first().elementHandle();
      await press(button(page, keep));
      await previous.waitForElementState("hidden");
      await previous.dispose();
    }
    const guide = page.locator('[data-ui-contract="hero-rush-v2-match-controls"] [data-ui-contract="hero-rush-v2-practice-guide"]');
    if (!mobile) await guide.waitFor();
    const bolt = page.locator("[data-hand-edge] .hra-power-button");
    await bolt.first().waitFor();
    const hero = last.players[last.viewer].hand.find(c=>c.definitionId==="SP01-014-R").instanceId;
    const tile = page.locator('[data-hand-edge] [data-card-id="'+hero+'"]');
    const power = page.locator('[data-hand-edge] [data-card-id="'+hero+'"] + .hra-power-button');
    await press(tile);
    assert.equal(await page.locator("[data-ability],.hra-cast").count(),0);
    await press(power);
    await press(page.locator("[data-decline-effect]"));
    assert.deepEqual(selected,[]);
    await press(power);
    await press(page.locator("[data-confirm-effect]"));
    await button(page, cancel).waitFor();
    assert.deepEqual(selected,[{type:"ACTIVATE_EFFECT",sourceCardId:hero,effectId:"shadow-rescue-covered-return"}]);
    assert.equal(await bolt.count(),0);
    const target = last.pendingDecision.choices[1];
    await press(page.locator('[data-zone="base"] [data-card-id="'+target+'"]'));
    await press(button(page, confirm));
    await page.locator('[data-hand-edge] [data-card-id="'+target+'"]').waitFor();
    assert.ok(last.players[last.viewer].retreat.some(c=>c.instanceId===hero));
    const piles = page.locator('button[aria-description="' + activate + '"]');
    async function open(zone) {
      await press(piles.and(page.locator('[aria-label$="' + zone + '"]')));
      const action = button(page.getByRole("dialog"), activate);
      const before = selected.length;
      await press(action);
      await page.locator(".hra-cast").waitFor();
      assert.equal(selected.length, before);
      await press(page.locator("[data-confirm-effect]"));
      await button(page, cancel).waitFor();
      assert.equal(last.pendingDecision?.kind, "EFFECT_TARGETS");
      assert.equal(await guide.count(), 0);
      assert.equal(await action.isVisible(), false);
    }
    for (const zone of [retreat, voidLabel]) {
      await open(zone);
      await press(button(page, cancel));
      await piles.nth(1).waitFor();
    }
    assert.deepEqual(selected.map(c => c.effectId), ["shadow-rescue-covered-return", "spider-nemesis-morbius-return", "astral-visitor"]);
    async function place(zone, source, field) {
      await open(zone);
      await press(page.locator(source).first());
      const destination = mobile && field === "rear"
        ? page.locator('[data-placement="rear"]')
        : page.locator('[data-zone="' + field + '"] button[aria-pressed][aria-label*=" · "]');
      await press(destination.first());
      await press(button(page, confirm));
      await button(page, cancel).waitFor({ state: "hidden" });
      assert(!last.pendingDecision);
      assert.equal(last.players[last.viewer].field[field][0].instanceId, selected.at(-1).sourceCardId);
    }
    await place(retreat, '[data-zone="vanguard"] button[data-card-instance]', "vanguard");
    await place(voidLabel, "[data-effect-choice-zone]", "rear");
    const created = sent.filter(m => m.type === "SANDBOX_CREATE_V2");
    assert.equal(created.length, 1);
    assert.deepEqual(created[0].players.map(p => [p.name, p.deckSelection.deck.length, p.deckSelection.rushDeck.length]),
      last.players.map(p => [p.name, 50, 9]));
    assert.equal(await page.locator('article[data-perspective="self"]').getAttribute("data-seat"), "0");
    const match = last.matchId;
    const activeMatch = () => page.evaluate(() => sessionStorage.getItem("hero-rush:v2:active-sandbox"));
    assert.equal(await activeMatch(), match);
    if (!mobile) {
      await press(button(page, "GM 面板"));
      const panel = page.locator('aside[aria-label="GM 面板"]');
      await panel.getByText("状态诊断", { exact: true }).click();
      await panel.getByText(last.stateHash, { exact: true }).waitFor();
      await panel.getByText("效果原子目录", { exact: true }).click();
      await panel.locator("code").getByText("DRAW", { exact: true }).waitFor();
      await press(button(panel, "玩家 2"));
      const count = last.players[1].handCount;
      const hash = last.stateHash;
      await press(button(panel, "目标玩家抽 1 张"));
      await panel.getByText(hash, { exact: true }).waitFor({ state: "detached" });
      assert.equal(last.players[1].handCount, count + 1);
      const atoms = sent.filter(m => m.type === "SANDBOX_COMMAND_V2" && m.payload.kind === "ATOMIC");
      assert.deepEqual(atoms.map(m => m.payload.operations), [[{ kind: "DRAW", actor: 1, count: 1 }]]);
      await press(button(panel, "关闭 · T"));
      await panel.waitFor({ state: "hidden" });
    }
    await press(page.locator('a[href="/battle"]:visible').first());
    await page.locator(".hra-lobby").waitFor();
    assert.equal(await activeMatch(), null);
    assert.deepEqual(sent.filter(m => m.type === "SANDBOX_CLOSE_V2").map(m => m.matchId), [match]);
    assert.deepEqual(errors, []);
    console.log(locale + " 手牌闪电、撤退区及虚空区起动、取消、重新选择和实际放置通过。");
  } finally {
    await context.close();
  }
}

const browser = await chromium.launch({ headless: true, executablePath: chrome || undefined });
try {
  for (const locale of locales) await check(browser, locale);
} finally {
  await browser.close();
}
