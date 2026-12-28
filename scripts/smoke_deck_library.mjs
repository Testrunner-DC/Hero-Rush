#!/usr/bin/env node
// One local Vite preview. Replace account and cloud endpoints with isolated fixtures.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const [playwrightPath = process.env.PLAYWRIGHT_PATH, executablePath = process.env.CHROME_PATH] = process.argv.slice(2);
const { chromium } = createRequire(import.meta.url)(playwrightPath ? resolve(playwrightPath) : "playwright");
const origin = "http://127.0.0.1:5177";
const browser = await chromium.launch({ headless: true, executablePath });
const deck = { name: "Twin", main_deck: [{ card_no: "SD01-001", count: 2 }], rush_deck: [{ card_no: "SD01-019", count: 9 }], created_at: "2026-01-01" };
try {
  for (const [locale, width, height] of [["en", 1440, 900], ["zh", 390, 844], ["th", 844, 390]]) {
    const context = await browser.newContext({ locale, viewport: { width, height }, serviceWorkers: "block" });
    context.setDefaultTimeout(7000);
    const page = await context.newPage();
    const errors = [], starters = [];
    page.on("pageerror", e => errors.push(e.message));
    await context.route("**/*", r => {
      const url = new URL(r.request().url());
      if (url.origin !== origin) return r.abort();
      if (url.pathname.startsWith("/precon_sd")) starters.push(url.pathname);
      const stub = body => r.fulfill({ contentType: "text/javascript", body });
      if (url.pathname === "/src/hooks/useAuth.ts") return stub(`
        const user = { id: "fixture", username: "tester" };
        export const useAuth = () => ({ user, isAuthenticated: true, isLoading: false });
      `);
      if (url.pathname === "/src/services/favoriteService.ts") return stub("export const fetchFavorites = async () => ({data: []});");
      if (url.pathname === "/src/transport/supabase/client.ts") return stub(`
        export const isSupabaseConfigured = false;
        export const supabase = {
          auth: {
            onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
            getSession: async () => ({ data: { session: null } }),
          },
          from(table) {
            if (table !== "decks") throw Error("Unexpected table");
            return {
              select() { return this; },
              eq(key) { this.key = key; return this; },
              async order() {
                if (this.key === "user_id") { window.privateReads++; return { data: [] }; }
                window.publicReads++;
                return {data:[{ id: "cloud", title: "Twin", user_id: "fixture", is_published: true, users:{nickname:"Pilot"},
                  created_at: "2025-10-01", cards_json: '[{"card_no":"SD01-002","count":1}]' }]};
              },
            };
          },
          rpc(name, args) {
            if (name !== "execute_platform_command_v1") throw Error("Unexpected RPC");
            return new Promise(resolve => {
              window.writes.push(args);
              window.finish = ok => resolve(ok ? {data:{id:"ok"},error:null} : {data:null,error:new Error("fixture")});
            });
          },
        };
      `);
      return r.continue();
    });
    await context.routeWebSocket(url => url.origin !== "ws://127.0.0.1:5177", ws => ws.close());
    await page.addInitScript(({ locale, deck }) => {
      localStorage.setItem("hero-rush:locale", locale);
      if (!localStorage.getItem("marvel-tcg-decks")) localStorage.setItem("marvel-tcg-decks", JSON.stringify([deck]));
      window.publicReads = window.privateReads = 0;
      window.writes = [];
      Object.defineProperty(navigator, "clipboard", { value: { writeText: async text => { window.copied = text; } } });
    }, { locale, deck });
    page.on("dialog", d => d.type() === "confirm" ? d.dismiss() : d.accept());
    await page.goto(origin + "/plaza");
    const button = name => page.getByRole("button", { name });
    const detail = page.locator(".hra-deck-overlay");
    await page.getByText("Pilot", { exact: true }).click();
    await detail.waitFor();
    await button(/^(Share|分享|แชร์)$/).click();
    await page.waitForFunction(() => window.copied);
    const url = new URL(await page.evaluate(() => window.copied));
    const deletes = await detail.getByRole("button", { name: /^(Delete|删除|ลบ)$/ }).count();
    console.log(locale, { preconRequests: starters.length, publicDeleteButtons: deletes, sharePath: url.pathname,
      privateReads: await page.evaluate(() => window.privateReads) });
    assert.equal(deletes, 0, "a public deck must not be able to delete its local namesake");
    assert.equal(starters.length, 4);
    assert.equal(new Set(starters).size, 4);
    assert.equal(url.pathname, "/builder");
    assert.equal(await page.evaluate(() => window.privateReads), 0);
    const back = () => button(/^(Back to decks|返回卡组|กลับไปที่เด็ค)$/).click();
    await back();
    const search = page.getByPlaceholder(/Search decks|搜索卡组名称|ค้นหาชื่อเด็ค/);
    await search.fill("PiLoT");
    await page.locator(".hra-deck-grid h3").filter({ hasText: "Twin" }).waitFor();
    assert.equal(await page.locator(".hra-deck-grid h3").count(), 1);
    if (locale === "en") {
      await button(/^Publish my deck$/).click();
      assert.equal(await page.locator("form[aria-busy]").count(), 0);
    } else {
      await button(/^(My decks|我的卡组|เด็คของฉัน) \(/).click();
    }
    assert.equal(await page.evaluate(() => window.publicReads), 1);
    const exported = page.waitForEvent("download");
    await button(/^(Export image|生成卡组图|สร้างภาพเด็ค)$/).click();
    const image = await exported;
    assert.equal(image.suggestedFilename(), "Twin.png");
    assert.equal(await image.failure(), null);
    const chunks = [];
    for await (const chunk of await image.createReadStream()) chunks.push(chunk);
    assert.equal(Buffer.concat(chunks).subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
    await image.delete();
    await page.locator(".hra-deck-grid h3").filter({ hasText: "Twin" }).click();
    assert.equal(await detail.getByRole("button", { name: /^(Delete|删除|ลบ)$/ }).count(), 1);
    await button(/^(Share|分享|แชร์)$/).click();
    const localLink = await page.evaluate(() => window.copied);
    assert.notEqual(localLink, url.href);
    await back();
    await button(/^(Publish deck|发布卡组|เผยแพร่เด็ค)$/).click();
    const form = page.locator("form[aria-busy]");
    await form.locator("input").fill("My fixture");
    await form.locator("textarea").fill("Description");
    await form.evaluate(f => { f.requestSubmit(); f.requestSubmit(); });
    await page.waitForFunction(() => window.writes.length > 0);
    assert.equal(await form.locator("button[type=submit]").isDisabled(), true);
    assert.equal(await page.evaluate(() => window.writes.length), 1);
    await page.evaluate(() => window.finish(false));
    await form.getByRole("alert").waitFor();
    assert.equal(await form.locator("input").inputValue(), "My fixture");
    assert.equal(await form.locator("textarea").inputValue(), "Description");
    const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem("marvel-tcg-decks")));
    assert.deepEqual(await stored(), [deck]);
    await form.locator("button[type=submit]").click();
    await page.waitForFunction(() => window.writes.length === 2);
    const [first, second] = await page.evaluate(() => window.writes);
    assert.deepEqual(first, second, "unchanged retries must use the same command id");
    assert.equal(first.p_scope, "decks:fixture");
    assert.equal(first.p_kind, "deck.create");
    assert.deepEqual(JSON.parse(first.p_payload.cardsJson), deck.main_deck);
    await page.evaluate(() => window.finish(true));
    await form.waitFor({ state: "detached" });
    assert.deepEqual(await stored(), [deck]);

    await page.getByPlaceholder(/Paste a deck|粘贴卡组码|วางรหัสเด็ค/).fill(localLink);
    await button(/^(Import code|导入卡组码|นำเข้ารหัสเด็ค)$/).click();
    await detail.getByText("Twin 2", { exact: true }).waitFor();
    const [original, imported] = await stored();
    assert.deepEqual(original, deck);
    assert.deepEqual(imported.rush_deck, deck.rush_deck);
    assert.equal(imported.name, "Twin 2");
    await button(/^(Open in builder|加入组卡器|เปิดในหน้าจัดเด็ค)$/).click();
    await page.waitForURL("**/builder");
    await page.locator('.hra-builder input[value="Twin 2"]').waitFor({state:"attached"});
    assert.equal(await page.evaluate(() => window.privateReads), 0);
    await page.goto(localLink.replace("/builder#", "/plaza#"));
    await page.waitForURL("**/builder");
    await page.locator('.hra-builder input[value="Twin"]').waitFor({state:"attached"});
    assert.deepEqual(await stored(), [original, imported]);
    await page.goto(url.href);
    await page.waitForURL("**/builder");
    await page.locator('.hra-builder input[value="Twin 3"]').waitFor({ state: "attached" });
    await page.locator(".hra-deck-list article").filter({ hasText: "SD01-002" }).first().waitFor({ state: "attached" });
    assert.deepEqual(await stored(), [original, imported]);
    if (locale === "en") {
      const columns = page.getByRole("group", { name: "Cards per row" });
      await columns.getByRole("button", {name: "4", exact: true}).click();
      assert.equal(await columns.getByRole("button", {name: "4", exact: true}).getAttribute("aria-pressed"), "true");
      const grid = page.locator(".hra-builder [style*='grid-template-columns']").first();
      assert.equal(await grid.evaluate(node => getComputedStyle(node).gridTemplateColumns.split(" ").length), 4);
    }
    assert.deepEqual(errors, []);
    console.log(locale, "publication, retry, import and legacy share passed");
    await context.close();
  }
} finally { await browser.close(); }
