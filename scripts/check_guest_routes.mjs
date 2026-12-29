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
const routes = { "/": ".hra-welcome", "/search": ".hra-archive", "/builder": ".hra-builder", "/battle": "dialog[open]" };
async function measure(path, selector) {
  const context = await browser.newContext({ serviceWorkers: "block", locale: "en-US" });
  let release;
  const manifestReady = new Promise(resolve => { release = resolve; });
  try {
    const page = await context.newPage();
    const scripts = new Map(), data = [], errors = [];
    page.on("pageerror", e => errors.push(e.message));
    let sockets = 0;
    await context.routeWebSocket(/.*/, socket => { sockets++; socket.close(); });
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
      assert.equal(sockets, 0);
      assert.equal(await page.locator(".hra-lobby").count(),0);
      await page.locator('dialog input[type="password"]').first().waitFor();
      // Authenticated room warm-up is exercised by smoke_lobby_flow.mjs.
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
