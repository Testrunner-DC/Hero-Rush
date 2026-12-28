#!/usr/bin/env node
// node scripts/check_mobile_frames.mjs [path/to/playwright] [path/to/chrome]
// Existing 5177 UI only. Game messages never reach the preview's WS server.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { PROTOCOL_VERSION_V2, ServerMessageV2Schema } from "@hero-rush/protocol";
import { SandboxRoomV2 } from "../server/dist/game/SandboxRoomV2.js";
import { loadCardCatalog } from "../server/dist/catalog.js";

const [path = process.env.PLAYWRIGHT_PATH, executablePath = process.env.CHROME_PATH] = process.argv.slice(2);
const { chromium } = createRequire(import.meta.url)(path ? resolve(path) : "playwright");
const origin = "http://127.0.0.1:5177";
const catalog = await loadCardCatalog();
const viewport = { width: 360, height: 740 };
const cpu = 6, seed = "demo1";
const ui = name => '[data-ui-contract="hero-rush-v2-' + name + '"]';
const hand = ui("touch-hand") + ':has([data-card-id][aria-disabled="false"])';
const controls = ui("mobile-controls");
const base = ui("known-base-resource");
const ready = controls + ' [data-counter="deploy"][aria-label$="1/1"]';

async function practice(context, errors) {
  const wire = { sent: 0, received: 0, sentBytes: 0, receivedBytes: 0, commands: 0 };
  await context.routeWebSocket("**/*", route => {
    const url = new URL(route.url());
    if (url.hostname !== "127.0.0.1") return route.close();
    if (url.pathname !== "/ws/" && url.port !== "8081") return; // leave Vite HMR idle
    let room;
    const send = raw => {
      const msg = ServerMessageV2Schema.parse(JSON.parse(raw));
      if (msg.type === "COMMAND_REJECTED_V2" || msg.type === "ERROR_V2") errors.push(msg.code);
      if (msg.invariantIssues?.length) errors.push(...msg.invariantIssues);
      if (msg.state) { wire.rules = msg.state.rulesetVersion; wire.engine = msg.state.engineVersion; }
      wire.receivedBytes += Buffer.byteLength(raw);
      wire.received++;
      route.send(raw);
    };
    route.onMessage(async raw => {
      try {
        const msg = JSON.parse(raw);
        wire.sentBytes += Buffer.byteLength(raw);
        wire.sent++;
        if (msg.type === "HELLO_V2") send(JSON.stringify({ type: "READY_V2",
          protocolVersion: PROTOCOL_VERSION_V2, connectionId: "local-touch", userId: "offline",
          authenticated: false, resumeToken: "mobile-frame-fixture" }));
        if (msg.type === "PING_V2") send(JSON.stringify({ ...msg, type: "PONG_V2" }));
        if (msg.type === "SANDBOX_CREATE_V2") {
          room = new SandboxRoomV2({ ownerUserId: "offline", seed, catalog, ws: { readyState: 1, send },
            players: msg.players.map(p => ({ name: p.name, ...p.deckSelection })) });
          room.sendCreated(msg.requestId);
        }
        if (msg.type === "SANDBOX_COMMAND_V2") {
          wire.commands++;
          room.enqueue(msg);
          await room.whenIdle();
        }
      } catch (error) { errors.push(error.message); }
    });
  });
  return wire;
}

function httpCounters(session) {
  const requests = new Map();
  const total = { requests: 0, encodedBytes: 0, images: 0, imageBytes: 0, failures: 0, bySize: {} };
  session.on("Network.responseReceived", e => {
    if (new URL(e.response.url).origin !== origin) return;
    if (e.response.status >= 400) total.failures++;
    const variant = new URL(e.response.url).pathname.match(/\/(thumb|board|detail)-\d+\.webp$/)?.[1];
    requests.set(e.requestId, e.type === "Image" ? variant ?? "other" : "nonImage");
  });
  session.on("Network.loadingFinished", e => {
    const type = requests.get(e.requestId);
    if (!type) return;
    requests.delete(e.requestId);
    total.requests++;
    total.encodedBytes += e.encodedDataLength;
    if (type !== "nonImage") {
      total.images++;
      total.imageBytes += e.encodedDataLength;
      const group = total.bySize[type] ??= { count: 0, bytes: 0 };
      group.count++;
      group.bytes += e.encodedDataLength;
    }
  });
  return total;
}

function intervals(series) {
  const gaps = series.slice(1).map((t, i) => t - series[i]).sort((a, b) => a - b);
  return { frames: series.length, gapsOver50ms: gaps.filter(v => v > 50).length,
    p95ms: gaps[Math.ceil(gaps.length * 0.95) - 1] ?? null, maxMs: gaps.at(-1) ?? null };
}

// Retain only compositor timestamps and the two phase boundaries. A main-thread
// callback alone cannot establish that the compositor produced a frame.
async function measure(page, session, phase, action) {
  const stamps = [], marks = {};
  const collect = ({ value }) => {
    for (const e of value) {
      if (e.name === "DrawFrame") stamps.push(e.ts);
      if (e.name.startsWith("hra-")) marks[e.name] = e.ts;
    }
  };
  session.on("Tracing.dataCollected", collect);
  await session.send("Tracing.start", {
    categories: "disabled-by-default-devtools.timeline.frame,blink.user_timing",
    transferMode: "ReportEvents",
  });
  let result;
  try {
    await page.evaluate(({ phase, hand, base, ready }) => {
      const frames = [], values = new Set();
      const before = document.querySelector(hand)?.scrollLeft ?? 0;
      let start = 0, tick, firstChange, flightFrames = 0, pulseFrames = 0, visibleCards = 0, ended = false;
      const frame = () => {
        frames.push(performance.now() - start);
        const row = document.querySelector(hand);
        const flight = document.querySelector(".hra-flight");
        if (flight && Number(getComputedStyle(flight).opacity) > .1) flightFrames++;
        const pulse = document.querySelector('[data-arena-cue="deploy"]');
        if (pulse) {
          const r = pulse.getBoundingClientRect();
          const opacity = Number(getComputedStyle(pulse).opacity);
          if (r.right > 0 && r.left < innerWidth && r.top < innerHeight && r.bottom > 0 && opacity > 0) {
            if (!pulseFrames) performance.mark("hra-pulse-start");
            pulseFrames++;
            values.add(opacity);
            performance.mark("hra-pulse-last");
          }
        }
        if (phase === "swipe" && row) values.add(Math.round(row.scrollLeft));
        const active = phase === "open" ? row && document.querySelector(ready)
          : phase === "swipe" ? row && row.scrollLeft > before : document.querySelector(base);
        if (active && firstChange === undefined) {
          performance.mark("hra-observed");
          firstChange = performance.now() - start;
        }
        if (!ended) tick = requestAnimationFrame(frame);
      };
      const begin = () => {
        start = performance.now();
        performance.mark("hra-start");
        tick = requestAnimationFrame(frame);
      };
      window.addEventListener("touchstart", begin, { once: true, passive: true, capture: true });
      window.finishMobileSample = () => {
        ended = true;
        cancelAnimationFrame(tick);
        performance.mark("hra-stop");
        const cards = document.querySelector(hand)?.querySelectorAll("[data-card-id]") ?? [];
        for (const card of cards) {
          const r = card.getBoundingClientRect();
          if (r.left < innerWidth && r.right > 0 && r.bottom > 0 && r.top < innerHeight) visibleCards++;
        }
        return { frames, firstChange, changes: values.size, flightFrames, pulseFrames, visibleCards, duration: performance.now() - start };
      };
    }, { phase, hand, base, ready });
    await action();
    result = await page.evaluate(() => window.finishMobileSample());
  } finally {
    const done = new Promise(resolve => session.once("Tracing.tracingComplete", resolve));
    await session.send("Tracing.end");
    await done;
    session.off("Tracing.dataCollected", collect);
  }
  const draws = stamps.filter(t => t >= marks["hra-start"] && t <= marks["hra-stop"]).sort((a, b) => a - b);
  const { frames, ...indicators } = result;
  const nextDraw = draws.find(t => t >= marks["hra-observed"]);
  const duringPulse = draws.filter(t => t >= marks["hra-pulse-start"] && t <= marks["hra-pulse-last"]);
  const sample = { phase, ...indicators, callbacks: intervals(frames), draws: intervals(draws.map(t => t / 1000)),
    afterChangeDrawMs: nextDraw ? (nextDraw - marks["hra-start"]) / 1000 : null, pulseDraws: duringPulse.length };
  assert(draws.length >= 1 && frames.length >= 2 && result.firstChange !== undefined, JSON.stringify(sample));
  return sample;
}

async function swipe(session, row) {
  const { x, y, width, height } = await row.boundingBox();
  const touch = (type, fraction) => session.send("Input.dispatchTouchEvent", {
    type, touchPoints: type === "touchEnd" ? [] : [{ x: x + width * fraction, y: y + height / 2 }],
  });
  await touch("touchStart", .95);
  for (let i = 1; i <= 12; ++i) {
    await touch("touchMove", .95 - i * .075);
    await delay(16);
  }
  await touch("touchEnd", 0);
  await delay(220);
}

let stage = "opening";
async function run(browser, threads) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
    locale: "en-US", reducedMotion: "no-preference", acceptDownloads: false, serviceWorkers: "block" });
  context.setDefaultTimeout(20_000);
  const errors = [];
  try {
    await context.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    const wire = await practice(context, errors);
    const page = await context.newPage();
    page.on("pageerror", error => errors.push(error.message));
    const session = await context.newCDPSession(page);
    const http = httpCounters(session);
    await session.send("Network.enable");
    await session.send("Network.setCacheDisabled", { cacheDisabled: true });
    await session.send("Emulation.setCPUThrottlingRate", { rate: cpu });
    await session.send("Emulation.setHardwareConcurrencyOverride", { hardwareConcurrency: threads });
    await page.addInitScript(() => {
      localStorage.setItem("hero-rush:battle-feedback", JSON.stringify({ sound: false, motion: true }));
      localStorage.setItem("hero-rush:battle-compact-cards", "true");
    });
    const button = (scope, name) => scope.getByRole("button", { name, exact: true });
    await page.goto(origin + "/battle", { waitUntil: "domcontentloaded" });
    await button(page, "Practice").tap();
    await button(page, "Start practice").tap();
    const openingHand = page.locator(ui("opening-hand"));
    const keep = button(openingHand, "Keep hand");
    stage = "first mulligan";
    await keep.waitFor();
    const first = await openingHand.locator(ui("mulligan-six-card-grid") + " button").first().elementHandle();
    await keep.tap();
    await first.waitForElementState("hidden");
    await first.dispose();
    await keep.waitFor();
    const opening = structuredClone(http);
    assert.equal(opening.bySize.detail?.count ?? 0, 0, "Mulligan loads 960px images before inspection");
    stage = "second mulligan";
    const open = await measure(page, session, "open", async () => {
      await keep.tap();
      await page.locator(ready).waitFor();
      await page.locator(hand).waitFor();
      await delay(220);
    });
    assert(open.visibleCards > 0);
    const on = threads > 2;
    assert.equal(await page.locator(".hra-match").getAttribute("data-arena-motion"), "on");
    assert.equal(await page.locator(".hra-match").getAttribute("data-motion-quality"), on ? "full" : "lite");
    stage = "swipe";
    const row = page.locator(hand);
    const scroll = await measure(page, session, "swipe", async () => swipe(session, row));
    assert(scroll.changes > 1, JSON.stringify(scroll));
    const last = row.locator('[data-card-id][aria-disabled="false"]').last();
    const point = await last.evaluate(card => {
      const r = card.getBoundingClientRect();
      const x = r.x + r.width / 2, y = r.y + r.height / 2;
      return card.contains(document.elementFromPoint(x, y)) ? {x, y} : null;
    });
    assert(point, "Last hand card unreachable");
    await page.touchscreen.tap(point.x, point.y);
    const deploy = button(page.locator(controls + " " + ui("card-actions")), "Deploy");
    await deploy.waitFor();
    stage = "deploy";
    const effect = await measure(page, session, "deploy", async () => {
      await deploy.tap();
      await page.locator(base).waitFor();
      await delay(460);
    });
    assert(effect.flightFrames > 0, JSON.stringify(effect));
    assert(on ? effect.changes > 1 && effect.pulseDraws > 0 : !effect.pulseFrames, JSON.stringify(effect));
    await page.locator('[data-arena-cue]').waitFor({ state: "detached" });
    assert.equal(wire.commands, 3);
    const deployed = structuredClone(http);
    stage = "inspect a full card after measuring";
    await row.locator('[data-card-id]').last().tap();
    await button(page, "Card details").tap();
    const full = page.locator(ui("floating-card-detail") + " [data-full-card] img").first();
    await full.waitFor();
    await full.evaluate(img => img.decode());
    const detail = await full.evaluate(img => ({ width: img.naturalWidth, height: img.naturalHeight,
      variant: new URL(img.currentSrc).pathname.split("/").at(-1) }));
    assert.equal(detail.variant, "detail-960.webp");
    assert(detail.width > 480 && detail.height > detail.width);
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ viewport, cpu, threads, quality: on ? 'full' : 'lite', seed, browser: browser.version(),
      opening, deployed, detail, simulatedWebSocket: wire, open, scroll, effect }, (_, item) =>
      typeof item === "number" ? Number(item.toFixed(2)) : item, 2));
  } finally {
    if (errors.length) console.error(errors);
    await context.close();
  }
}
const browser = await chromium.launch({ headless: true, executablePath,
  args: ["--disable-background-networking", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"] });
try {
  for (const threads of [4, 2]) await run(browser, threads);
} catch (error) {
  console.error(stage, error.message?.slice(0, 700), error.stack?.split("\n").slice(-3).join("\n"));
  process.exitCode = 1;
} finally {
  await browser.close();
}
