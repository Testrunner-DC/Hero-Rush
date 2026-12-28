// Exercise built files without starting another preview. Only the catalog and
// static build files are served, with no external account or game connections.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const root = fileURLToPath(new URL("../dist/", import.meta.url));
const budgets = JSON.parse(readFileSync(new URL("../contracts/performance-budgets.v2.json", import.meta.url), "utf8"));
const origin = "http://127.0.0.1:5177";
const [pw = process.env.PLAYWRIGHT_PATH, executablePath = process.env.CHROME_PATH] = process.argv.slice(2);
const { chromium } = createRequire(import.meta.url)(pw ? resolve(pw) : "playwright");
const browser = await chromium.launch({ headless: true, executablePath });
const routes = { "/": ".hra-welcome", "/search": ".hra-archive", "/builder": ".hra-builder", "/battle": ".hra-lobby" };
async function measure(path, selector) {
  const context = await browser.newContext({ serviceWorkers: "block", locale: "en-US" });
  let release;
  const manifestReady = new Promise(resolve => { release = resolve; });
  try {
    const page = await context.newPage();
    const scripts = new Map(), data = [], errors = [];
    page.on("pageerror", e => errors.push(e.message));
    const rooms = [];
    await context.routeWebSocket(/.*/, socket => {
      socket.onMessage(raw => {
        const { type, protocolVersion, requestId } = JSON.parse(raw.toString());
        if (type === "HELLO_V2") socket.send(JSON.stringify({
          type: "READY_V2", protocolVersion, connectionId: "fixture", userId: "guest",
          authenticated: false, resumeToken: "fixture-resume-token",
        }));
        if (type === "PRIVATE_ROOM_CREATE_V2") {
          rooms.push(requestId);
          socket.send(JSON.stringify({ type: "PRIVATE_ROOM_CREATED_V2", protocolVersion, requestId, roomCode: "CAFE55" }));
        }
      });
    });
    await context.route("**/*", async route => {
      const url = new URL(route.request().url());
      const file = url.pathname.slice(1);
      if (url.origin !== origin) return route.abort();
      if (route.request().isNavigationRequest()) return route.fulfill({ path: resolve(root, "index.html") });
      if (file === "card-assets/card-assets.manifest.json") {
        data.push(file);
        await manifestReady;
        return route.fulfill({ json: { schemaVersion: 1, assetVersion: "test", basePath: "/card-assets", cards: {} } });
      }
      if (/^assets\/[\w.-]+\.(js|css)$/.test(file) || /^(cards|precon_sd\d+)\.json$/.test(file)) {
        if (file.endsWith(".js")) scripts.set(file, readFileSync(resolve(root, file)));
        if (file.endsWith(".json")) data.push(file);
        return route.fulfill({ path: resolve(root, file) });
      }
      return route.fulfill({ status: 204 });
    });
    await page.goto(origin + path, { waitUntil: "domcontentloaded" });
    // Hold back optional images past first render, within their 5s timeout.
    await page.locator(selector).first().waitFor({ timeout: 3500 });
    release();
    if (path === "/battle") await page.locator("option[value='official:SD01']").first().waitFor({ state: "attached", timeout: 5000 });
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
    assert.deepEqual(errors, []);
    const gzip = [...scripts.values()].reduce((n, body) => n + gzipSync(body).length, 0);
    console.log(path, gzip, "gzip JS bytes,", data.length, "data requests,", [...scripts.keys()].map(f => f.slice(7, -12)).join(" "));
    assert.ok(gzip <= budgets.guestRouteJsGzipMaxBytes[path], path + " exceeded cold JS budget");
    assert.ok(data.length <= budgets.initialDataRequestsMax, path + " exceeded data request budget");
    assert.equal(data.filter(name => name === "card-assets/card-assets.manifest.json").length, 1);
    assert.equal(data.filter(name => name === "cards.json").length, path === "/" ? 0 : 1);
    assert.equal(new Set(data).size, data.length);
    if (path === "/battle") {
      // Stop at the waiting room. No match snapshot has been sent yet.
      const before = new Set(scripts.keys());
      await Promise.all([
        page.waitForResponse(r => r.request().resourceType() === "script" && r.ok(), { timeout: 5000 }),
        page.locator(".hra-lobby-access > button:enabled").click({ timeout: 3000 }),
      ]);
      await page.locator(".hra-lobby-wait strong").waitFor({ timeout: 3000 });
      assert.equal(await page.locator(".hra-lobby-wait strong").innerText(), "CAFE55");
      assert.equal(rooms.length, 1);
      await page.waitForLoadState("networkidle", { timeout: 5000 });
      const added = [...scripts.keys()].filter(f => !before.has(f));
      console.log("Room warm-up:", added.map(f => f.slice(7, -12)).join(" "));
      assert.ok(added.length > 0);
      assert.deepEqual(errors, []);
    }
  } finally {
    release();
    await context.close();
  }
}
try {
  for (const [path, selector] of Object.entries(routes)) await measure(path, selector);
} finally {
  await browser.close();
}
