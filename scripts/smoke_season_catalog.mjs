// Only the existing local preview is used. No credentials or external resources.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const origin = "http://127.0.0.1:5177";
const [path = process.env.PLAYWRIGHT_PATH, executablePath = process.env.CHROME_PATH] = process.argv.slice(2);
const { chromium } = createRequire(import.meta.url)(path ? resolve(path) : "playwright");
const browser = await chromium.launch({ headless: true, executablePath });
try {
  for (const [locale, width, catalog, mode, play] of [
    ["zh-CN", 1440, "冲击卡", "排位", "开始排位"],
    ["en-US", 375, "Rush Point", "Ranked", "Find ranked match"],
    ["th-TH", 320, "การ์ดรัชพอยต์", "จัดอันดับ", "เริ่มจัดอันดับ"],
  ]) {
    const context = await browser.newContext({ locale, viewport: { width, height: 760 },
      isMobile: width < 600, hasTouch: width < 600, serviceWorkers: "block" });
    context.setDefaultTimeout(10000);
    await context.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    await context.routeWebSocket(url => url.origin !== "ws://127.0.0.1:5177", ws => ws.close());
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    const button = name => page.getByRole("button", { name, exact: true });
    const fits = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), locale + " overflow " + page.url());
    await page.goto(origin + "/search?q=BP01-050");
    await page.locator("article.hra-print").filter({ hasText: "BP01-050" }).first().click();
    const detail = page.locator(width < 650 ? "dialog[open]" : ".hra-archive-side");
    const switcher = detail.locator("[data-print-language]");
    const initial = locale === "zh-CN" ? "zh" : "en";
    const loaded = lang => detail.locator('img[data-face-language="' + lang + '"]').first().waitFor();
    await loaded(initial);
    for (const lang of [initial === "zh" ? "en" : "zh", initial]) {
      await switcher.locator('button[lang="' + lang + '"]').click();
      await loaded(lang);
      assert.equal(await switcher.locator('[aria-pressed="true"]').getAttribute("lang"), lang);
      await fits();
    }
    await page.goto(origin + "/search?q=SD05-019");
    const results = page.locator("[data-reference-results]");
    await page.locator("article.hra-print").filter({ hasText: "SD05-019" }).getByText("SD05-019 · " + catalog, { exact: true }).waitFor();
    assert.equal(await results.count(), 0);
    await fits();
    await page.goto(origin + "/search?q=CB01");
    await results.locator("li").first().waitFor();
    assert.equal(await results.locator("li").count(), 1);
    await results.getByText("CB01-007").waitFor();
    await page.locator("article.hra-print").filter({ hasText: "CB01-001" }).waitFor();
    await page.goto(origin + "/battle");
    await button(mode).click();
    assert.ok(await button(play).isDisabled());
    await fits();

    // Use a synthetic token and table only inside this context. Live auth is covered separately.
    await context.route(url => url.origin === origin && url.pathname === "/src/main.tsx", async route => {
      const response = await route.fetch();
      const imports = (await response.text()).split("\n").filter(line => line.startsWith("import ") || line.startsWith("var React")).join("\n");
      await route.fulfill({ response, body: imports + `
        import RankedPanel from "/src/components/battle-v2/RankedPanel.tsx";
        const h = React.createElement;
        ReactDOM.createRoot(document.getElementById("root")).render(
          h(LocaleProvider, null, h(RankedPanel, {token: "local-test"})));
      ` });
    });
    const me = { rank: 1, name: "TestPlayerWithLongName", points: 1516, wins: 1, losses: 0, draws: 0, delta: 16 };
    await context.route(origin + "/api/ranked", route => route.fulfill({
      json: { season: "2026-12", players: 1, me, leaders: [me] },
    }));
    await page.reload();
    await page.locator("summary").click();
    await page.getByText(me.name).waitFor();
    assert.ok((await page.locator("body").innerText()).includes("+16"));
    await fits();
    assert.deepEqual(errors, []);
    console.log(locale, width, "catalog, guest restriction, synthetic standings passed");
    await context.close();
  }
} finally {
  await browser.close();
}
