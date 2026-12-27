#!/usr/bin/env node
// Exercise the real feedback component in a local projected-event fixture.
// Does not join a room, modify a player's profile, or start another preview.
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
  await context.route(url => url.pathname === "/src/main.tsx", async route => {
    const response = await route.fetch();
    const imports = (await response.text()).split("\n").filter(line => line.startsWith("import ") || line.startsWith("var React")).join("\n");
    await route.fulfill({ response, body: imports + `
      import Feedback from "/src/components/battle-v2/ArenaFeedback.tsx";
      const h = React.createElement;
      const tile = (zone, id, x, y) => h("div", {"data-zone":zone, style:{position:"absolute",left:x,top:y,width:80,height:100}},
        id ? h("button", {"data-card-instance":id, style:{width:"100%",height:"100%"}}, id) : null);
      function Fixture() {
        const [{revision, events}, set] = React.useState({revision:0, events:[]});
        window.fire = (...extra) => set(p => ({revision:p.revision+1,events:p.events.concat(extra)}));
        const view = { matchId:"test", revision, status:"playing", viewer:0,
          players:[{field:{rear:[{instanceId:"a"}]}},{field:{vanguard:[{instanceId:"b"}]}}],
          combat:{attacker:{cardId:"a",seat:0,zone:"rear"},target:{kind:"character",cardId:"b",seat:1,zone:"vanguard"}} };
        return h("main", {"data-arena-motion":"on",style:{position:"relative",width:800,height:700,transformOrigin:"top left"}},
          h("article", {"data-seat":0},
            tile("rear","a",280,420), tile("flankLeft",null,60,340),
            h("div", {"data-timeline-count":4, style:{position:"absolute",left:650,top:500,width:120,height:48}})),
          h("article", {"data-seat":1}, tile("vanguard","b",340,180)),
          h(Feedback,{view,events,bottomSeat:0,neutral:false}));
      }
      ReactDOM.createRoot(document.getElementById("root")).render(h(Fixture));
    ` });
  });
  await page.goto(origin + "/battle");
  await page.waitForFunction(() => typeof window.fire === "function");
  for (const [theme, scale] of [["light", 1], ["dark", .67]]) {
    await page.evaluate(([theme, scale]) => {
      document.documentElement.dataset.theme = theme;
      document.querySelector("main").style.transform = "scale(" + scale + ")";
    }, [theme, scale]);
    for (const [kind, zone, destination, events] of [
      ["attack", "rear", null, [{ type: "ATTACK_DECLARED", actor: 0, attackerId: "a" }]],
      ["intercept", "vanguard", null, [{ type: "KEYWORD_ACTIVATED", keyword: "intercept", actor: 1, sourceCardId: "b" }]],
      ["hit", "vanguard", null, [{ type: "CHARACTER_BATTLE_RESOLVED", targetId: "b" }]],
      ["retreat", "rear", null, [{ type: "CARDS_RETREATED", reason: "effect", cardIds: ["a"] }]],
      ["summon", "rear", null, [{ type: "CHARACTER_SUMMONED", actor: 0, cardId: "a", destination: "rear" }]],
      ["move", "rear", '[data-zone="flankLeft"]', [{ type: "BATTLE_BASE_MOVED", actor: 0, cardId: "a", from: "flankLeft", destination: "rear" }]],
      ["effect", "rear", '[data-zone="vanguard"]', [{ type: "EFFECT_PRESENTED", actor: 0, sourceCardId: "a" }, { type: "CARD_VALUE_CHANGED", sourceCardId: "a", targetCardId: "b" }]],
      ["breach", "vanguard", "[data-timeline-count]", [{ type: "BREACH_HIT", attacker: 0, defender: 1 }]],
    ]) {
      const result = await page.evaluate(async ({events, zone, destination, kind}) => {
        window.fire(...events);
        for (let i=0; i<12 && !document.querySelector("[data-arena-cue]"); i++) {
          await new Promise(done => requestAnimationFrame(() => done()));
        }
        const pulse = document.querySelector("[data-arena-cue]");
        if (!pulse) return {missing:kind};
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
  }
  const fireAttack = () => page.evaluate(() => window.fire({ type: "ATTACK_DECLARED", actor: 0, attackerId: "a" }));
  await fireAttack();
  await page.locator("[data-arena-cue]").waitFor();
  await page.emulateMedia({ reducedMotion:"reduce" });
  await page.locator("[data-arena-cue]").waitFor({ state:"detached" });
  await fireAttack();
  await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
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
