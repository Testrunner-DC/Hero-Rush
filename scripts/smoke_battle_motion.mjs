#!/usr/bin/env node
// Exercise the real feedback component in a local projected-event fixture.
// Does not join a room, modify a player's profile, or start another preview.
import { useFixture } from "./browser/entry.mjs";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const origin = "http://127.0.0.1:5177";
const [path = process.env.PLAYWRIGHT_PATH, executablePath = process.env.CHROME_PATH] = process.argv.slice(2);
const { chromium } = createRequire(import.meta.url)(path ? resolve(path) : "playwright");
const browser = await chromium.launch({ headless: true, executablePath });
try {
  const context = await browser.newContext({ serviceWorkers: "block", viewport: { width: 910, height: 750 } });
  context.setDefaultTimeout(6500);
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await context.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  await context.routeWebSocket(url => url.origin !== "ws://127.0.0.1:5177", ws => ws.close());
  await page.addInitScript(() => localStorage.setItem("hero-rush:battle-feedback", JSON.stringify({ sound: false })));
  await useFixture(context, "motion.jsx");
  await page.goto(origin + "/battle");
  await page.waitForFunction(() => typeof window.fire === "function");
  for (const [theme, scale] of [["light", 1], ["dark", .67]]) {
    await page.evaluate(([theme, scale]) => {
      document.documentElement.dataset.theme = theme;
      document.querySelector("main").style.transform = "scale(" + scale + ")";
    }, [theme, scale]);
    for (const [kind, zone, destination, events] of [
      ["attack", "rear", null, [{ type: "ATTACK_DECLARED", actor: 0, attackerId: "a" }]],
      ["intercept", "vanguard", '[data-zone="rear"]', [{ type: "KEYWORD_ACTIVATED", keyword: "intercept", actor: 1, sourceCardId: "b" }]],
      ["hit", "vanguard", null, [{ type: "CHARACTER_BATTLE_RESOLVED", targetId: "b" }]],
      ["retreat", "rear", null, [{ type: "CARDS_RETREATED", reason: "effect", cardIds: ["a"] }]],
      ["summon", "rear", null, [{ type: "CHARACTER_SUMMONED", actor: 0, cardId: "a", destination: "rear" }]],
      ["move", "rear", '[data-zone="flankLeft"]', [{ type: "BATTLE_BASE_MOVED", actor: 0, cardId: "a", from: "flankLeft", destination: "rear" }]],
      ...["action", "response", "trigger"].map(activation =>
        ["effect", "vanguard", '[data-zone="rear"]', [{ type: "EFFECT_PRESENTED", actor: 1, sourceCardId: "b", activation }, { type: "CARD_VALUE_CHANGED", sourceCardId: "b", targetCardId: "a" }]]),
      ["breach", "vanguard", "[data-timeline-count]", [{ type: "BREACH_HIT", attacker: 0, defender: 1 }]],
    ]) {
      const result = await page.evaluate(async ({events, zone, destination, kind}) => {
        window.fire(...events);
        for (let i=0; i<12 && !document.querySelector("[data-arena-cue]"); i++) {
          await new Promise(done => requestAnimationFrame(() => done()));
        }
        const pulse = document.querySelector("[data-arena-cue]");
        if (!pulse) return {missing:kind};
        if (kind === "effect" && pulse.dataset.activation !== events[0].activation) return {wrongVariant:kind};
        const r = pulse.getBoundingClientRect();
        const center = selector => {
          const rect = document.querySelector(selector).getBoundingClientRect();
          return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
        };
        const p = center('[data-zone="' + zone + '"]');
        const trail = document.querySelector(".hra-trail")?.getBoundingClientRect();
        const end = destination ? center(destination) : null;
        const result = {
          kind:pulse.dataset.arenaCue,
          aligned:Math.abs(r.x + r.width / 2 - p.x) < 1 && Math.abs(r.y + r.height / 2 - p.y) < 1,
          connected:end ? !!trail && Math.abs(trail.x * 2 + trail.width - p.x - end.x) < 2
            && Math.abs(trail.y * 2 + trail.height - p.y - end.y) < 2 : !trail,
          interactive:document.elementFromPoint(p.x,p.y)?.dataset.cardInstance != null,
        };
        if (!result.interactive) result.blockedBy = [p, document.elementFromPoint(p.x, p.y)?.outerHTML.slice(0, 100)];
        return result;
      }, {events, zone, destination, kind});
      assert.deepEqual(result, {kind, aligned:true, connected:true, interactive:true});
      await page.locator("[data-arena-cue]").waitFor({ state: "detached" });
    }
    console.log(theme, scale, "motion anchors, endpoints, pointer access and cleanup passed");
    await page.evaluate(() => window.fire({type:"CARD_MOVE_FORBIDDEN",cardId:"b"}));
    const lock = page.locator(".hra-outcome[data-result-kind=moveLock]");
    await lock.waitFor();
    assert.equal(await lock.evaluate(el => {
      const tile=document.querySelector('[data-card-instance="b"]').getBoundingClientRect();
      const mark=el.getBoundingClientRect();
      return getComputedStyle(el).pointerEvents==="none" &&
        Math.abs(tile.left+tile.width/2-mark.left-mark.width/2)<1;
    }),true);
    await lock.waitFor({state:"detached"});
    await page.evaluate(() => {
      const beat = {type:"EFFECT_PRESENTED",actor:0,sourceCardId:"a",definitionId:"test",effectId:"sample",activation:"trigger"};
      window.fire(beat,{ ...beat,actor:1,sourceCardId:"b",activation:"response" });
    });
    await page.waitForFunction(() => document.querySelectorAll('.hra-outcome[data-result-kind="origin"]').length === 2);
    await page.locator(".hra-outcome").first().waitFor({state:"detached"});
  }
  const fireAttack = () => page.evaluate(() => window.fire({ type: "ATTACK_DECLARED", actor: 0, attackerId: "a" }));
  await fireAttack();
  await page.locator("[data-arena-cue]").waitFor();
  await page.emulateMedia({ reducedMotion:"reduce" });
  await page.locator("[data-arena-cue]").waitFor({ state:"detached" });
  await page.evaluate(() => window.fire({type:"CARD_MOVE_FORBIDDEN",cardId:"b"}));
  await fireAttack();
  await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
  assert.equal(await page.locator(".hra-outcome").count(),0);
  assert.equal(await page.locator("[data-arena-cue]").count(), 0);
  await page.emulateMedia({ reducedMotion:"no-preference" });
  // Emulate a motion preference saved in another tab.
  await page.evaluate(() => {
    const key = "hero-rush:battle-feedback";
    localStorage.setItem(key, JSON.stringify({ motion:false, sound:false }));
    window.dispatchEvent(new StorageEvent("storage", { key }));
  });
  await fireAttack();
  await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
  assert.equal(await page.locator("[data-arena-cue]").count(), 0);
  assert.deepEqual(errors, []);
  console.log("reduced motion and manual stop passed");
} finally { await browser.close(); }
