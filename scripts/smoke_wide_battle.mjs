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
const deckSelection = { deck, rushDeck: Array(9).fill("SD01-019-U") };

function setupBoard(view) {
  // Use a real practice command to stage both squads and 6-card bases.
  const operations = [0, 1].flatMap(seat => {
    const id = i => "p" + seat + "-main-" + String(i).padStart(3, "0");
    return [
      ...["vanguard", "flankLeft", "rear", "flankRight"].map((destination, i) => ({
        kind: "PLACE_FIELD", cardId: id([0, 3, 8, 11][i] + seat * 14), destination,
      })),
      ...[1, 4, 7, 9, 10, 12].map((i, k) => ({ kind: "MOVE_TO_BASE", cardId: id(i), face: k > 2 ? "down" : "up" })),
    ];
  });
  return {
    type: "SANDBOX_COMMAND_V2", protocolVersion: 2, requestId: "wide-board", commandId: "wide-board",
    matchId: view.matchId, expectedRevision: view.revision, payload: { kind: "ATOMIC", operations },
  };
}

async function check(browser, [locale, practice, start, keep, undo, deploy]) {
  const context = await browser.newContext({
    locale, viewport: { width: 1440, height: 900 }, serviceWorkers: "block", acceptDownloads: false,
  });
  context.setDefaultTimeout(10000);
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  let prepared = false;
  const button = name => page.getByRole("button", { name, exact: true });
  try {
    await context.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    await context.routeWebSocket(url => url.origin !== "ws://127.0.0.1:5177", ws => ws.close());
    await page.routeWebSocket("ws://127.0.0.1:5177/ws/", route => {
      const server = route.connectToServer();
      route.onMessage(data => {
        const msg = JSON.parse(data);
        if (msg.type === "SANDBOX_CREATE_V2") msg.players.forEach(player => { player.deckSelection = deckSelection; });
        server.send(JSON.stringify(msg));
      });
      server.onMessage(data => {
        const msg = JSON.parse(data);
        if (msg.type === "COMMAND_REJECTED_V2" || msg.type === "ERROR_V2") errors.push(msg.code);
        if (msg.state?.flow.kind === "ACTION" && !prepared) {
          prepared = true;
          server.send(JSON.stringify(setupBoard(msg.state)));
        }
        // No server responses are altered. All legality, choices and placement come from the room.
        route.send(data);
      });
    });

    await page.goto(origin + "/battle");
    await button(practice).click();
    await page.locator('[data-opening-order="random"]').click();
    await button(start).click();
    for (let i = 0; i < 2; i++) {
      const first = await page.locator('[data-ui-contract="hero-rush-v2-mulligan-six-card-grid"] button').first().elementHandle();
      await button(keep).click();
      await first.waitForElementState("hidden");
    }
    await page.locator(".hra-squad [data-zone] [data-card-instance]").nth(7).waitFor();
    assert.equal(await page.locator("[data-linked]").count(), 8);
    assert.equal(await page.locator("[data-timeline-count]").count(), 2);
    assert.equal(await page.locator("[data-timeline-index]").count(), 0);
    for (const [width, height, compact] of [[1440, 900, false], [1366, 768, true], [1920, 1080, false], [2560, 1080, true], [1024, 720, true]]) {
      await page.setViewportSize({ width, height });
      await page.evaluate(compact => {
        const key = "hero-rush:battle-compact-cards";
        localStorage.setItem(key, String(compact));
        window.dispatchEvent(new StorageEvent("storage", { key }));
      }, compact);
      await page.waitForFunction(compact => document.querySelectorAll(".hra-squad [data-zone] [data-short]").length === (compact ? 8 : 0), compact);
      const faces = page.locator(".hra-wide-side [data-card-id]");
      assert.equal(await faces.locator(".hr-compact-card").count(), compact ? await faces.count() : 0);
      // Measure the settled layout after the short summon/placement accent.
      await page.evaluate(async () => {
        await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done())));
        await Promise.allSettled(document.getAnimations().filter(a =>
          a.effect?.target?.closest("[data-wide-arena]") && a.effect.getTiming().iterations !== Infinity
        ).map(a => a.finished));
      });
      const strip = page.locator(".hra-phase-strip");
      assert.ok(await strip.evaluate(el => {
        const box = el.getBoundingClientRect();
        return el.scrollWidth <= el.clientWidth && [...document.querySelectorAll('.hra-squad [data-zone=vanguard] button[data-card-id]')]
          .every(button => {
            const r = button.getBoundingClientRect();
            return r.bottom <= box.top + 1 || r.top >= box.bottom - 1;
          });
      }), "midfield phase strip must fit without overlapping vanguards");
      const log = page.locator(".hra-match-log header");
      assert.ok(await log.evaluate(header => {
        const logo = header.querySelector('img[src="/hra.svg"]');
        if (!logo?.naturalWidth) return false;
        const buttons = Array.from(header.querySelectorAll("button"));
        return buttons.length >= 3 && buttons.every(button => {
          const bounds = button.getBoundingClientRect();
          return bounds.left >= logo.getBoundingClientRect().right &&
            bounds.right <= header.getBoundingClientRect().right + 1;
        });
      }), "HRA must fit beside the sound, music and theme controls");
      const sides = await page.locator(".hra-wide-side").evaluateAll(nodes => nodes.map(side => {
        const rect = selector => side.querySelector(selector).getBoundingClientRect();
        const cards = Array.from(side.querySelectorAll("[data-zone] [data-card-id]"));
        const hand = rect("[data-hand-edge]");
        const units = cards.map(card => card.getBoundingClientRect());
        const overlaps = (a,b) => a.left < b.right && a.right > b.left && a.bottom > b.top && a.top < b.bottom;
        return {
          count: units.length,
          overlap: units.flatMap((a,i) => units.slice(i+1).filter(b => overlaps(a,b)).map(b => [a,b])),
          blocked: units.some(a => overlaps(a, hand)),
          focus: side.querySelector('[data-zone="vanguard"] button').offsetWidth / side.querySelector('[data-hand-edge] button').offsetWidth,
          reversed: rect('[data-zone="vanguard"]').top > rect('[data-zone="rear"]').top,
        };
      }));
      assert.deepEqual(sides.map(s => s.reversed), [true, false]);
      for (const s of sides) {
        assert.ok(s.count === 10 && !s.overlap.length && !s.blocked && s.focus >= 1.5, JSON.stringify({ locale, width, s }));
      }
    }
    await button(undo).click();
    await page.locator("[data-slot]").first().waitFor();
    assert.equal(await page.locator("[data-linked]").count(), 0);
    await page.locator('[data-hand-edge] [data-card-id][aria-disabled="false"]').first().click();
    await page.locator('[data-ui-contract="hero-rush-v2-card-actions"]').getByRole("button", { name: deploy, exact: true }).click();
    await page.locator('[data-counter="deploy"][aria-label$="0/1"]').waitFor();
    assert.deepEqual(errors, []);
    console.log(locale, "wide formation, 5 viewports, full/compact, undo and deploy passed");
  } finally { await context.close(); }
}

const browser = await chromium.launch({ headless: true, executablePath: chrome });
try {
  for (const labels of [
    ["zh-CN", "自由练习", "开始练习", "不调度", "撤销", "基地部署"],
    ["en-US", "Practice", "Start practice", "Keep hand", "Undo", "Deploy"],
    ["th-TH", "ฝึกเล่น", "เริ่มฝึก", "เก็บมือเดิม", "ย้อนกลับ", "วางฐาน"],
  ]) await check(browser, labels);
} finally { await browser.close(); }
