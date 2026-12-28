#!/usr/bin/env node
// Run against the existing local Vite preview with a registered English archive.
// Usage: node scripts/smoke_english_archive.mjs [path/to/playwright] [path/to/chrome]
import { strict as assert } from "node:assert";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const origin = `http://127.0.0.1:${process.env.HRA_ARCHIVE_SMOKE_PORT || "5177"}`;
const wsOrigin = origin.replace(/^http:/, "ws:");
const [playwrightPath = process.env.PLAYWRIGHT_PATH, chrome = process.env.CHROME_PATH] = process.argv.slice(2);
const { chromium } = createRequire(import.meta.url)(playwrightPath ? resolve(playwrightPath) : "playwright");
const browser = await chromium.launch({ executablePath: chrome, headless: true });
try {
  const page = await browser.newPage({
    locale: "zh-CN", viewport: { width: 1440, height: 900 }, serviceWorkers: "block", acceptDownloads: false,
  });
  await page.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  await page.routeWebSocket(url => url.origin !== wsOrigin, ws => ws.close());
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
          const foreign = target !== faceLanguageFor(locale);
          if (Boolean(actual.artOnly) !== foreign || actual.faceLanguage !== (foreign ? undefined : target) || actual.url !== manifest.basePath + "/" + variants[intent + "Webp"]) {
            throw Error([entry.cardId, locale, intent, actual.url].join(" "));
          }
        }
      }
    }
    return { version: manifest.assetVersion, cards: entries.length, english, chinese, fallback: entries.length - english };
  });
  assert.equal(summary.cards, 755);
  assert.equal(summary.english, 736);
  assert.equal(summary.chinese, 754);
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
  // Reviewed prints keep a same-language face when the rules summary changes locale.
  const detail = page.locator(".hra-archive-side");
  const fragments = {
    "BP02-048-GR": ["跳过此卡战斗流程的应对步骤", "skip the Counter Step", "ข้ามขั้นตอนตอบโต้"],
    "PB02-018-PR": ["随机裁剪敌方基地", "1 random set card", "สุ่มตัดการ์ดคว่ำ"],
    "LP01-056-GR": ["此次舍弃的卡牌Lv合计", "combined Lv", "ผลรวม Lv"],
    "BP02-093-R": ["英文名称含【Doom】", "original R0", "R เดิมเป็น 0"],
    "BP02-094-R": ["敌方撤退区1张Lv3角色", "from your opponent's RETREAT", "กองถอยทัพของฝ่ายตรงข้าม"],
    "BP02-041-UR": ["由敌方选择", "your opponent chooses", "ฝ่ายตรงข้ามเลือก"],
  };
  for (const [print, [zh, en, th]] of Object.entries(fragments)) {
    await page.goto(origin + "/search?q=" + print.slice(0, 8));
    const selector = '[data-full-card="' + print + '"]';
    await page.locator("article " + selector).first().click();
    for (const [locale, fragment] of Object.entries({ zh, en, th })) {
      await page.locator("header select").first().selectOption(locale);
      await detail.getByText(fragment, { exact: false }).filter({ visible: true }).first().waitFor({ timeout: 5000 });
      await page.waitForFunction(({ selector, language }) => {
        const img = document.querySelector(selector);
        return img?.naturalWidth > 0 && img.currentSrc.endsWith("detail-960.webp") &&
          !img.hasAttribute("data-art-only") && img.dataset.faceLanguage === language;
      }, { selector: "aside " + selector + " img", language: locale === "zh" ? "zh" : "en" }, { timeout: 5000 });
    }
  }
  for (const [print, pending] of [["CB01-007-CR-v1", false], ["LP01-078-MR", true]]) {
    await page.goto(origin + "/search?q=" + print.slice(0, 8));
    await page.locator("main article").first().click();
    const expectedPaths = await page.evaluate(async print => {
      const { loadCardAssetManifest } = await import("/src/lib/cardAssets.ts");
      const entry = (await loadCardAssetManifest()).cards[print];
      return { primary: entry.variants.detailWebp, english: entry.localized?.en?.detailWebp ?? entry.variants.detailWebp };
    }, print);
    assert.equal(expectedPaths.primary === expectedPaths.english, pending);
    for (const locale of ["zh", "en", "th"]) {
      await page.locator("header select").first().selectOption(locale);
      const artOnly = pending && locale === "zh";
      const language = artOnly ? null : locale === "zh" ? "zh" : "en";
      const path = locale === "zh" ? expectedPaths.primary : expectedPaths.english;
      await page.waitForFunction(({ path, language, artOnly }) => [...document.querySelectorAll("aside img")].some(img =>
        img.naturalWidth > 0 && img.currentSrc.endsWith(path) &&
        img.getAttribute("data-face-language") === language && img.hasAttribute("data-art-only") === artOnly
      ), { path, language, artOnly }, { timeout: 5000 });
    }
  }
  console.log("Local card archives and trilingual print selection passed", summary);
} finally {
  await browser.close();
}
