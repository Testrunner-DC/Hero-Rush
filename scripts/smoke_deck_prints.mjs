#!/usr/bin/env node
// Usage: node scripts/smoke_deck_prints.mjs [path/to/playwright] [path/to/chrome]
// Isolated headless smoke. The only endpoint used is the existing loopback preview.
import { openSettings } from "./browser/settings.mjs";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const origin = "http://127.0.0.1:"+Number(process.env.HRA_PREVIEW_PORT??5177);
const [path = process.env.PLAYWRIGHT_PATH, executablePath = process.env.CHROME_PATH] = process.argv.slice(2);
const { chromium } = createRequire(import.meta.url)(path ? resolve(path) : "playwright");
const { cards } = JSON.parse(readFileSync(new URL("../public/cards.json", import.meta.url), "utf8"));
const hawkeye = cards.find(c => c.card_no === "LP01-042");
const rush = cards.find(c => c.card_type === 2 && c.card_no==="SD03-019");
assert.ok(hawkeye && rush, "LP01 character and starter Rush print required");
assert.equal(hawkeye.name, cards.find(c => c.card_no === "SD03-006").name);
const starter = JSON.parse(readFileSync(new URL("../public/precon_sd03.json", import.meta.url), "utf8"));
const counts = new Map();
for (const id of starter.cards) {
  const no = cards.find(card => card.id === id).card_no;
  counts.set(no, (counts.get(no) ?? 0) + 1);
}
const title = "Art test | ภาพ";
const token = Buffer.from(title.replaceAll("|", "%7C") + "|" + [...counts].map(([no, n]) => no + ":" + n).join(",")).toString("base64");
const browser = await chromium.launch({ headless: true, executablePath });
try {
  const context = await browser.newContext({ locale: "en-US", viewport: { width: 1600, height: 1000 }, serviceWorkers: "block" });
  context.setDefaultTimeout(15000);
  await context.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  await context.routeWebSocket(url => url.origin !== origin.replace("http:","ws:"), socket => socket.close());
  await context.addInitScript(() => {
    localStorage.setItem("marvel_tcg_settings", JSON.stringify({ autoSaveDeck: true, confirmClearDeck: false }));
    // Never read or replace the host machine's clipboard.
    Object.defineProperty(navigator, "clipboard", { value: { writeText: async value => { window.testCopy = value; } } });
  });
  const page = await context.newPage();
  const manifest = await (await context.request.get(origin + "/card-assets/card-assets.manifest.json")).json();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("dialog", async dialog => { await dialog.accept(); });
  const name = page.locator(".hra-cards-title input");
  const filter = page.getByRole("searchbox");
  const button = label => page.locator(".hra-builder-actions").getByRole("button", { name: label, exact: true });
  const category = label => page.getByRole("navigation", { name: "Card categories" }).getByRole("button", { name: label, exact: true });
  const pool = page.locator(".hra-pool article.hra-print");
  const card = async no => {
    await filter.fill(no);
    const result = page.locator('[data-pool-print="'+no+'"] article.hra-print');
    await result.waitFor();
    return result;
  };
  const face = async (tile, language, archivedPrint) => {
    const img = tile.locator('img[data-face-language="' + language + '"]');
    await img.waitFor();
    await img.scrollIntoViewIfNeeded();
    const info = await img.evaluate(async element => {
      await element.decode();
      return [element.currentSrc, element.naturalWidth, element.dataset.cardAssetSource];
    });
    assert.equal(new URL(info[0]).origin, origin);
    assert.ok(info[1] > 0);
    assert.notEqual(info[2], "placeholder");
    if (archivedPrint) {
      assert.equal(info[1], 240, archivedPrint.id + " should use the thumbnail");
      const entry = manifest.cards[archivedPrint.id];
      const meta = entry.localized?.en ? entry.localizedMetadata.en : entry;
      if(archivedPrint.archiveFace)assert.equal(meta.sourceHash ?? meta.contentHash, archivedPrint.archiveFace);
      const variants = entry.localized?.[language] ?? entry.variants;
      assert.equal(new URL(info[0]).pathname, manifest.basePath + "/" + variants.thumbWebp, archivedPrint.id + " must use its own face");
    }
    return info[0];
  };
  const language = async locale => {
    await openSettings(page);
    await page.locator(".hra-quick-panel select").selectOption(locale);
    await page.keyboard.press("Escape");
  };
  await page.goto(origin + "/builder#deck=" + token);
  await button("Save").waitFor();
  await page.waitForFunction(value => document.querySelector(".hra-cards-title input")?.value === value, title);
  assert.ok(await button("Save").isEnabled());

  await filter.fill(hawkeye.name);
  await page.locator('[data-pool-print="SD03-006"]').waitFor();
  assert.equal(await pool.count(),1);
  const product=page.getByRole("button",{name:"LP01",exact:true});
  await product.click();
  await page.locator('[data-pool-print="LP01-042"]').waitFor();
  assert.equal(await pool.count(),1);
  await product.locator("..").getByRole("button",{name:"All",exact:true}).click();
  await page.locator('[data-pool-print="SD03-006"]').waitFor();

  // A reprint shares the exact-name cap. Swapping one copy preserves a legal deck.
  // Leave one slot open so the 50-card limit cannot mask a broken exact-name cap.
  const unrelated = await card("SD03-002");
  await unrelated.locator(".hra-quantity button").first().click();
  assert.ok(await unrelated.locator(".hra-quantity button").last().isEnabled());
  const reprint = await card(hawkeye.card_no);
  const add = reprint.locator(".hra-quantity button").last();
  assert.ok(await add.isDisabled());
  const english = await face(reprint, "en", hawkeye);
  await language("th");
  await button("บันทึก").waitFor();
  assert.equal(await face(reprint, "en"), english);
  await language("zh");
  await button("保存").waitFor();
  assert.notEqual(await face(reprint, "zh", hawkeye), english, "LP01-042 has a verified Chinese face");
  await card("SD03-002");
  await unrelated.locator(".hra-quantity button").last().click();
  const original = await card("SD03-006");
  const chinese = await face(original, "zh");
  await language("en");
  await button("Save").waitFor();
  assert.notEqual(await face(original, "en"), chinese);
  await original.locator(".hra-quantity button").first().click();
  assert.ok(await button("Save").isDisabled());
  await card(hawkeye.card_no);
  assert.ok(await add.isEnabled());
  await add.click();
  assert.ok(await add.isDisabled());
  assert.ok(await button("Save").isEnabled());

  // Switch rarity in place without changing the number of cards or authorizing premium art.
  const variants = await card("SD03-001");
  await variants.getByRole("button", { name: "Next artwork", exact: true }).click();
  await variants.getByText(/Preview only/).waitFor();
  const preview = variants.locator('[data-ui-contract="hero-rush-card-variant-switcher"]');
  assert.equal(await preview.getAttribute("data-variant-index"), "1");
  assert.equal(await page.locator(".hra-deck-list").getByText(/Preview only/).count(),0);

  await category("Rush Points").click();
  await filter.fill("");
  assert.equal(await pool.count(),6);
  const lp=page.getByRole("button",{name:"LP01",exact:true});
  await lp.click();
  assert.equal(await pool.count(),0);
  await lp.locator("..").getByRole("button",{name:"All",exact:true}).click();
  const rushTile = await card(rush.card_no);
  await face(rushTile, "en", rush);
  await rushTile.getByRole("button", { name: "Use ×9" }).click();
  await rushTile.getByRole("button", { name: "Selected ×9" }).waitFor();
  await button("Save").click();
  const saved = await page.evaluate(key => JSON.parse(localStorage.getItem("marvel-tcg-decks")).find(d => d.name === key), title);
  const entry = no => saved.main_deck.find(e => e.card_no === no);
  assert.equal(entry("SD03-006").count, 2);
  assert.equal(entry(hawkeye.card_no).count, 1);
  assert.equal(entry("SD03-001").printId, undefined);
  assert.deepEqual(saved.rush_deck, [{ card_no: rush.card_no, count: 9 }]);
  await button("Share").click();
  await page.waitForFunction(() => Boolean(window.testCopy));
  const shared = await page.evaluate(() => window.testCopy);
  assert.ok(shared.startsWith(origin + "/builder#deck="));
  const code = shared.split("#deck=")[1];
  assert.equal(await page.evaluate(() => localStorage.getItem("hero-rush:deck-draft")), code);
  await button("Copy code").click();
  await page.waitForFunction(value => window.testCopy === value, code);

  const restored = async () => {
    await category("Characters").click();
    await card("SD03-001");
    assert.equal(await preview.getAttribute("data-variant-index"), "0");
    await category("Rush Points").click();
    await card(rush.card_no);
    await rushTile.getByRole("button", { name: "Selected ×9" }).waitFor();
    assert.ok(await button("Save").isEnabled());
    assert.equal(await name.inputValue(), title);
  };
  await page.reload();
  await restored();
  await button("Clear").click();
  await page.locator(".hra-builder-filters article button").filter({ hasText: title }).click();
  await restored();
  await button("Clear").click();
  await page.goto(shared);
  await restored();
  await page.getByRole("button", { name: "Auto-select Rush cards" }).click();
  await rushTile.getByRole("button", { name: "Use ×9" }).waitFor();
  assert.deepEqual(errors, []);
  console.log("Deck smoke passed", hawkeye.id, rush.id, "EN/TH faces, ZH switch, copy cap, artwork preview, save, draft and link");
  await context.close();
} finally {
  await browser.close();
}
