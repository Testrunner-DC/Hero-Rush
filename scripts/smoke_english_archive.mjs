#!/usr/bin/env node
// Run against the existing local Vite preview with a registered English archive.
// Usage: node scripts/smoke_english_archive.mjs [path/to/playwright] [path/to/chrome]
import { strict as assert } from "node:assert";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const origin = "http://127.0.0.1:5177";
const [playwrightPath = process.env.PLAYWRIGHT_PATH, chrome = process.env.CHROME_PATH] = process.argv.slice(2);
const { chromium } = createRequire(import.meta.url)(playwrightPath ? resolve(playwrightPath) : "playwright");
const browser = await chromium.launch({ executablePath: chrome, headless: true });
try {
  const page = await browser.newPage({
    locale: "zh-CN", viewport: { width: 1440, height: 900 }, serviceWorkers: "block", acceptDownloads: false,
  });
  await page.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  await page.routeWebSocket(url => url.origin !== "ws://127.0.0.1:5177", ws => ws.close());
  await page.goto(origin + "/search?q=BP01-050", { waitUntil: "domcontentloaded" });
  const face = '[data-full-card="BP01-050-R"] img';
  await page.locator("article " + face).first().click();
  const summary = await page.evaluate(async () => {
    const { loadCardAssetManifest, faceLanguageFor, cachedCardAssets } = await import("/src/lib/cardAssets.ts");
    const manifest = await loadCardAssetManifest();
    let english = 0, chinese = 0;
    const entries = Object.values(manifest.cards);
    for (const entry of entries) {
      const faces = { [entry.primaryLanguage ?? "zh"]: entry.variants, ...entry.localized };
      if (faces.en) english++;
      if (faces.zh) chinese++;
      for (const locale of ["zh", "en", "th"]) {
        const target = locale === "zh" ? (faces.zh ? "zh" : "en") : (faces.en ? "en" : "zh");
        const variants = faces[target];
        for (const intent of ["thumb", "board", "detail"]) {
          const actual = cachedCardAssets(entry.cardId, undefined, intent, faceLanguageFor(locale))[0];
          if (actual.faceLanguage !== target || actual.url !== manifest.basePath + "/" + variants[intent + "Webp"]) {
            throw Error([entry.cardId, locale, intent, actual.url].join(" "));
          }
        }
      }
    }
    return { version: manifest.assetVersion, cards: entries.length, english, chinese, fallback: entries.length - english };
  });
  assert.equal(summary.cards, 595);
  assert.equal(summary.english, 576);
  assert.equal(summary.chinese, 456);
  const urls = {};
  for (const locale of ["zh", "en", "th", "zh"]) {
    await page.locator("header select").first().selectOption(locale);
    await page.waitForFunction(({ face, locale }) => {
      const img = document.querySelector("aside " + face);
      return img?.naturalWidth > 0 && img.currentSrc.endsWith("detail-960.webp")
        && img.dataset.faceLanguage === (locale === "zh" ? "zh" : "en")
        && img.currentSrc === img.src;
    }, { face, locale });
    urls[locale] = await page.locator("aside " + face).first().evaluate(img => img.currentSrc);
  }
  assert.notEqual(urls.zh, urls.en);
  assert.equal(urls.en, urls.th);
  console.log("Local English archive and trilingual print selection passed", summary);
} finally {
  await browser.close();
}
