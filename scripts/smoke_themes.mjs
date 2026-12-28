#!/usr/bin/env node
// node scripts/smoke_themes.mjs [path/to/playwright] [path/to/chrome] [--screenshots]
// Isolated guests on the existing local preview. No account or admin submissions.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";

const origin = "http://127.0.0.1:5177";
const shots = process.argv.includes("--screenshots");
const [path = process.env.PLAYWRIGHT_PATH, executablePath = process.env.CHROME_PATH] =
  process.argv.slice(2).filter(arg => arg !== "--screenshots");
const { chromium } = createRequire(import.meta.url)(path ? resolve(path) : "playwright");
const selectors = {
  home: ".hra-launch a[href='/battle']",
  battle: ".hra-lobby-access > button:enabled",
  settings: ".hra-theme-picker",
  help: "main header h1",
  chat: "main input[type=text]",
  login: "main form input[type=password], main [data-preview-login=preview]",
  admin: "main form input[type=password]",
};
const toggle = "[data-theme-toggle]";
const picker = ".hra-theme-picker [data-mode]";
const errors = [];
const browser = await chromium.launch({ headless: true, executablePath });

async function checkMode(page, mode) {
  await page.locator('html[data-theme="' + mode + '"]').waitFor();
  if (new URL(page.url()).pathname === "/settings") {
    await page.locator(picker + '[aria-pressed=true][data-mode="' + mode + '"]').waitFor();
    assert.equal(await page.locator(picker + '[aria-pressed=false]').count(), 1);
  }
}

// The system preference applies until a user explicitly picks a theme.
async function checkPreference(context, page) {
  await checkMode(page, "dark");
  await page.emulateMedia({ colorScheme: "light" });
  await checkMode(page, "light");
  await page.emulateMedia({ colorScheme: "dark" });
  await checkMode(page, "dark");
  await page.locator(toggle).click();
  await checkMode(page, "light");
  await page.reload();
  await page.locator(selectors.home).waitFor();
  await checkMode(page, "light");
  const other = await context.newPage();
  try {
    await other.goto(origin + "/settings");
    await checkMode(other, "light");
    await other.locator(picker + '[data-mode="dark"]').click();
    await checkMode(other, "dark");
    await checkMode(page, "dark");
    await page.locator(toggle).click();
    await checkMode(other, "light");
  } finally {
    await other.close();
  }
}

async function inspect(page, screen, locale, width, mode) {
  await checkMode(page, mode);
  const label = [locale, width, screen, mode].join("-");
  await page.waitForFunction(() => {
    const marks = Array.from(document.querySelectorAll('img[src="/hra.svg"]'));
    return marks.length > 0 && marks.every(img => img.alt === "HeroRushArena" &&
      img.complete && img.naturalWidth > 0 && img.getBoundingClientRect().width >= 55);
  });
  if (screen === "home" && locale === "zh") {
    assert.equal(await page.locator(".hra-cover-copy p").textContent(), "世界危在旦夕，我们需要英雄。");
  }
  if (screen === "home" || screen === "battle" || screen === "help") {
    await page.waitForFunction(({lang, screen}) => {
      const faces = Array.from(document.querySelectorAll(".hra-lineup img, .hra-duel img, .hra-guide-art img"));
      return faces.length === (screen === "home" ? 3 : 2) && faces.every(img => img.complete && img.naturalWidth > 0 &&
        img.dataset.cardAssetSource !== "placeholder" && img.dataset.faceLanguage === lang);
    }, {lang: locale === "zh" ? "zh" : "en", screen});
  }
  if (screen === "battle") {
    assert.ok(await page.locator(".hra-lobby-cover h1").evaluate(title => {
      const style = getComputedStyle(title);
      const marker = getComputedStyle(title, "::before");
      return style.fontStyle === "italic" && parseFloat(marker.width) > 0 &&
        title.getBoundingClientRect().right < title.parentElement.getBoundingClientRect().left + title.parentElement.clientWidth * .4;
    }), "Lobby heading must retain the shared title marker and leave the illustration clear");
  }
  const result = await page.locator(".hra-shell").evaluate(async shell => {
    await document.fonts.ready;
    const frame = shell.querySelector(":scope > main");
    const panel = frame.firstElementChild;
    const overflow = [];
    // Nav and topic rails scroll by design. Inspect the page, clipped panels,
    // and the controls themselves so hidden overflow doesn't hide regressions.
    const targets = [document.documentElement, shell, frame, panel, ...shell.querySelectorAll(
      ".hra-mast, .hra-tools, .hra-lobby-layout, .hra-shortcuts, .hra-theme-picker, main section, main form, main button, main a"
    )];
    for (const el of targets) {
      if (!el.clientWidth) continue;
      const rect = el.getBoundingClientRect();
      const inRail = el.closest(".overflow-x-auto");
      // The cover artwork and skewed button backdrops extend past their boxes.
      // Measure the copy separately so translated labels still have to fit.
      let tooWide = el.scrollWidth > el.clientWidth + 2;
      if (el.matches(".hra-cover, .hra-lobby-modes button")) {
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        const text = document.createRange();
        tooWide = false;
        while (walker.nextNode()) {
          text.selectNodeContents(walker.currentNode);
          if (Array.from(text.getClientRects()).some(r => r.left < rect.left - 2 || r.right > rect.right + 2)) {
            tooWide = true;
            break;
          }
        }
      }
      if (tooWide || (!inRail && (rect.left < -2 || rect.right > innerWidth + 2))) {
        overflow.push([el.tagName, el.className, el.clientWidth, el.scrollWidth]);
      }
    }
    const style = getComputedStyle(shell);
    return { overflow, paper: style.backgroundColor, ink: style.color, height: frame.clientHeight,
      surface: getComputedStyle(panel.querySelector(".hra-lobby-layout") ?? panel).backgroundColor,
      locale: document.documentElement.lang.split("-")[0], screen: shell.dataset.page };
  });
  assert.equal(result.screen, screen);
  assert.equal(result.locale, locale);
  assert.ok(result.height > 0, label);
  if (result.overflow.length) errors.push([label, result.overflow]);
  if (shots) await page.screenshot({ path: ".tmp/theme-" + label + ".jpg", type: "jpeg", quality: 85 });
  return result;
}

async function scenario(locale, width, height) {
  const mobile = width < 600;
  const context = await browser.newContext({
    locale, viewport: { width, height }, isMobile: mobile, hasTouch: mobile,
    colorScheme: "dark", reducedMotion: "reduce", serviceWorkers: "block", acceptDownloads: false,
    storageState: { cookies: [], origins: [{ origin, localStorage: [
      { name: "hero-rush:music", value: JSON.stringify({ enabled: false, volume: 0 }) },
    ] }] },
  });
  try {
    context.setDefaultTimeout(10000);
    await context.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    await context.routeWebSocket(url => url.origin !== "ws://127.0.0.1:5177", ws => ws.close());
    context.on("weberror", e => errors.push([locale, width, e.error().message]));
    const page = await context.newPage();
    await page.goto(origin);
    await page.locator(selectors.home).waitFor();
    await checkPreference(context, page);
    let mode = "light";
    for (const [screen, ready] of Object.entries(selectors)) {
      if (screen === "battle") await page.locator(selectors.home).click();
      else if (screen !== "home") await page.goto(origin + "/" + screen);
      await page.locator(ready).waitFor();
      const inspectMode = () => inspect(page, screen, locale.split("-")[0], width, mode);
      const first = await inspectMode();
      mode = mode === "light" ? "dark" : "light";
      const button = page.locator(screen === "settings" ? picker + '[data-mode="' + mode + '"]' : toggle);
      if (mobile) await button.tap();
      else await button.click();
      const second = await inspectMode();
      assert.notEqual(first.paper, second.paper, screen);
      assert.notEqual(first.ink, second.ink, screen);
      assert.notEqual(first.surface, second.surface, screen);
    }
    console.log(locale, width, "system, refresh, tabs, picker, 7 routes × 2 themes checked");
  } finally {
    await context.close();
  }
}

try {
  for (const locale of ["zh-CN", "en-US", "th-TH"]) {
    await scenario(locale, 320, 568);
    await scenario(locale, 1440, 900);
  }
  assert.equal(errors.length, 0, JSON.stringify(errors));
} finally {
  await browser.close();
}
