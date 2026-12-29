#!/usr/bin/env node
// Usage: node scripts/smoke_preview_battle.mjs [path/to/playwright] [path/to/chrome]
// Alternatively set PLAYWRIGHT_PATH and CHROME_PATH. No browser or package downloads.
import { useFixture } from "./browser/entry.mjs";
import { testBattleSocket } from "./test_battle_socket.mjs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const origin = "http://127.0.0.1:5177";
const battle = origin + "/battle";
const fixture = await testBattleSocket();
const socketOrigin = fixture.origin;
const timeout = 20_000;
const [playwrightPath = process.env.PLAYWRIGHT_PATH, chrome = process.env.CHROME_PATH] = process.argv.slice(2);
const button = (page, name) => page.getByRole("button", { name, exact: true });
const board = page => page.locator('[data-counter="summon"]').waitFor();
const lobby = page => button(page, "创建房间").and(page.locator(":enabled")).waitFor();
const resume = page => button(page, "在此窗口恢复");

async function localContext(browser) {
  const context = await browser.newContext({
    locale: "zh-CN", viewport: { width: 1440, height: 900 }, serviceWorkers: "block", acceptDownloads: false,
  });
  context.setDefaultTimeout(timeout);
  await context.route("**/*", route => {
    if (new URL(route.request().url()).origin !== origin) return route.abort();
    return route.continue();
  });
  // Keep local HMR and game sockets native, including the HMR subprotocol.
  await fixture.connect(context, { routed: false });
  await context.routeWebSocket(url => url.origin !== socketOrigin && url.origin !== "ws://127.0.0.1:5177", ws => ws.close());
  return context;
}

async function player(browser, name) {
  const context = await localContext(browser);
  const page = await context.newPage();
  await page.addInitScript(name=>sessionStorage.setItem("hra:preview-user",name),name);
  await page.addInitScript(() => {
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      start.apply(this, args);
      if (this.loop) window.lastMusicDuration = this.buffer.duration;
    };
  });
  await page.goto(battle, { waitUntil: "domcontentloaded" });
  await lobby(page);
  return page;
}

// Exercise both success and failure even in workspaces with no English art.
// A marker image and manifest override live only inside this isolated context.
async function checkPrints(browser, available) {
  const context = await localContext(browser);
  const id = "BP01-002-MR";
  const marker = "test-only/english-marker.webp";
  const markerUrl = origin + "/card-assets/" + marker;
  let requests = 0;
  await context.route(origin + "/card-assets/card-assets.manifest.json", async route => {
    const response = await route.fetch({ maxRedirects: 0 });
    const manifest = await response.json();
    manifest.cdnBaseUrl = "";
    manifest.basePath = "/card-assets";
    const entry = manifest.cards[id];
    delete entry.localEnglishOriginal;
    entry.localized = { en: { detailWebp: marker } };
    await route.fulfill({ response, json: manifest });
  });
  await context.route(markerUrl, route => {
    requests++;
    if (!available) return route.fulfill({ status: 404, body: "" });
    return route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="34"><rect width="24" height="34" fill="teal"/></svg>' });
  });
  const page = await context.newPage();
  await page.goto(origin + "/search?q=BP01-002", { waitUntil: "domcontentloaded" });
  const tile = page.locator("article").filter({ has: page.locator('[data-full-card="BP01-002-UR"]') }).first();
  await tile.getByRole("button", { name: "下一种罕贵卡图" }).click();
  const face = '[data-full-card="' + id + '"]';
  await page.locator("article " + face + " img").first().click();
  const names = new Set();
  for (const locale of ["zh", "en", "th", "zh"]) {
    await page.locator("header select").first().selectOption(locale);
    const english = locale !== "zh";
    await page.waitForFunction(({ face, english, available, markerUrl, locale }) => {
      const card = document.querySelector("aside " + face);
      const image = card?.querySelector("img");
      const active = document.querySelector('aside .hra-art-switch:not([data-print-language]) button[aria-pressed="true"]');
      const name = document.querySelector("aside h3")?.textContent ?? "";
      const script = { zh: /[\u4e00-\u9fff]/, en: /[A-Za-z]/, th: /[\u0e00-\u0e7f]/ };
      if (!image?.naturalWidth || active?.textContent !== "MR" || !script[locale].test(name)) return false;
      const panel = card.querySelector(".hr-full-face__panel");
      const useEnglish = english && available;
      return card.lang === (english ? "en" : "zh") &&
        image.dataset.faceLanguage === (english ? (available ? "en" : undefined) : "zh") &&
        image.hasAttribute("data-art-only") === (english && !available) &&
        (useEnglish ? image.currentSrc === markerUrl : image.currentSrc.endsWith("detail-960.webp")) &&
        Boolean(panel?.getClientRects().length) === (english && !available);
    }, { face, english, available, markerUrl, locale });
    names.add(await page.locator("aside h3").first().innerText());
    if (locale === "zh" && names.size === 1 && requests > 0) throw new Error();
  }
  if (names.size !== 3 || !requests) throw new Error();
  await context.close();
}

// Render the real replay component in a local, isolated Vite entry with
// synthetic public frames. No account, saved match or auth state required.
async function checkReplayBoard(browser) {
  const context = await localContext(browser);
  try {
    const page = await context.newPage();
    await page.setViewportSize({ width: 360, height: 780 });
    const side = { deck: 40, hand: 6, covered: 1, rush: 0, retreat: 0, base: [], rear: [], vanguard: [], flankLeft: [], flankRight: [] };
    const replay = {
      fact: { matchId: "demo-match", rulesetVersion: "test-rule", engineVersion: "test-engine", cardDataVersion: "test-data", finishReason: "game_rule", turnCount: 2, finishedAt: "2026-12-27T00:00:00Z", players: [{ seat: 0, displayName: "One" }, { seat: 1, displayName: "Two" }] },
      events: [[{ type: "CHARACTER_SUMMONED", actor: 0, destination: "vanguard" }],
        [{ type: "TURN_ENDED", actor: 0, nextActor: 1 }], [{ type: "BASE_DEPLOYED", actor: 1, drawnCount: 1 }]],
      frames: [0, 1, 2, 3].map(step => ({
        step, turn: step < 2 ? 1 : 2, active: step < 2 ? 0 : 1,
        sides: [{ ...side, vanguard: step ? [["BP01-002-MR", 3500]] : [] }, { ...side, covered: step === 3 ? 2 : 1 }],
      })),
    };
    await useFixture(context, "replay.jsx");
    await context.route(origin + "/api/replays**", route => {
      const path = new URL(route.request().url()).pathname;
      if (path === "/api/replays") {
        const next = new URL(route.request().url()).searchParams.has("before");
        const players = replay.fact.players.map(p => ({ ...p, firstPlayer: p.seat === 0 }));
        const summary = { ...replay.fact, players, viewerSeat: 0, winnerSeat: 0, viewerDeckKey: "one", mode: "casual", replayStatus: "available" };
        return route.fulfill({ json: next
          ? { items: [{ ...summary, matchId: "demo-2", winnerSeat: 1, viewerDeckKey: "two", mode: "private", replayStatus: "unavailable" }], nextBefore: null }
          : { items: [summary], nextBefore: "cursor" } });
      }
      if (path === "/api/replays/demo-match") return route.fulfill({ json: replay });
      return route.fulfill({ status: 403, json: { error: "synthetic" } });
    });
    // Always exercise the manual-copy fallback without touching the system clipboard.
    await page.addInitScript(() => Object.defineProperty(navigator, "clipboard", { value: undefined }));
    stage = "窄屏回放加载";
    await page.goto(origin + "/replays#match=demo-match", { waitUntil: "domcontentloaded" });
    stage = "窄屏胜率和加载更多";
    await page.getByText("100%", { exact: true }).waitFor();
    await button(page, "加载更多").click();
    await page.getByText("50%", { exact: true }).waitFor();
    await page.getByText("录像已不可用", { exact: true }).waitFor();
    await page.getByLabel("我的卡组", { exact: true }).selectOption("two");
    await page.getByText("0%", { exact: true }).waitFor();
    await page.getByLabel("对手昵称").fill("One");
    await page.getByText("符合条件的对局 0 场").waitFor();
    await button(page, "清除筛选").click();
    await page.getByText("50%", { exact: true }).waitFor();
    await button(page, "下一步").click();
    stage = "打开回放中的明牌";
    const board = page.getByRole("region", { name: "公开场面" });
    await board.getByText("3500").click();
    stage = "加载完整原图";
    await page.waitForFunction(() => document.querySelector("dialog[open] img")?.currentSrc.endsWith("detail-960.webp"));
    await button(page, "关闭").click();
    stage = "翻转公开棋盘";
    await button(page, "翻转棋盘").click();
    if (!(await board.locator("strong").first().innerText()).includes("One")) throw new Error();
    stage = "按回合查找盖放数量";
    await page.getByLabel("跳转回合").selectOption("2");
    await board.getByText("盖放 2", { exact: true }).waitFor();
    stage = "只复制当前公开步骤的定位链接";
    await button(page, "复制当前步骤链接").click();
    const link = await page.getByLabel("回放链接").inputValue();
    if (link !== origin + "/replays#match=demo-match&step=3&event=1") throw new Error();
    stage = "复制不含身份信息的问题模板";
    await button(page, "复制问题模板").click();
    const report = await page.getByLabel("问题模板", { exact: true }).inputValue();
    if (!report.includes(link) || !report.includes("test-engine") || !report.includes("实际结果")
      || /One|Two|synthetic-local-test|BASE_DEPLOYED/.test(report)) throw new Error();
    stage = "从步骤链接重新打开回放";
    await page.goto(link, { waitUntil: "domcontentloaded" });
    await page.reload({ waitUntil: "domcontentloaded" });
    await board.getByText("盖放 2", { exact: true }).waitFor();
    if (await page.getByLabel("回放进度").inputValue() !== "3") throw new Error();
    stage = "重播与暂停";
    await page.getByLabel("播放速度").selectOption("2");
    await button(page, "重播").click();
    await button(page, "暂停").click();
    if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) throw new Error();
    stage = "无回放权限时清空旧棋盘";
    await page.goto(origin + "/replays#match=forbidden", { waitUntil: "domcontentloaded" });
    await page.getByRole("alert").filter({ hasText: "没有这场对局的回放权限" }).waitFor();
    if (await board.count()) throw new Error();
  } finally {
    await context.close();
  }
}

async function checkPreferences(browser) {
  const context = await localContext(browser);
  try {
    const page = await context.newPage();
    const visit = path => page.goto(origin + path, { waitUntil: "domcontentloaded" });
    await visit("/settings");
    for (const name of ["显示卡牌图片", "保留组牌草稿", "紧凑模式"]) {
      await page.getByRole("switch", { name, exact: true }).click();
    }
    await page.getByLabel("默认排序方式").selectOption("power");
    await page.getByLabel("每行卡牌数").selectOption("4");
    await visit("/search");
    const list = page.getByRole("list", { name: "卡牌搜索结果" });
    await list.getByRole("listitem").first().waitFor();
    if (await list.locator("img").count() || await list.evaluate(node => getComputedStyle(node).gridTemplateColumns.split(" ").length) !== 4) throw new Error();
    if (await page.locator('select:has(option[value="power"])').first().inputValue() !== "power") throw new Error();
    await visit("/builder");
    const add = page.getByRole("button", { name: /^增加 / }).first();
    await add.waitFor();
    if (await page.locator("article img").count() || !await page.locator('[style*="repeat(8,"]').count()) throw new Error();
    await page.getByLabel("卡组名称").fill("Draft test");
    await add.click();
    await page.getByRole("button", { name: /^减少 / }).last().waitFor();
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.locator('input[value="Draft test"]').waitFor();
    const remove = page.locator("aside article").getByRole("button", { name: /^减少 / }).last();
    await remove.waitFor();
    stage = "组牌器列出不支持的卡号";
    const unsupported = "A0011M9991P9992";
    const dialog = page.getByRole("dialog", { name: "导入卡组" });
    const warning = dialog.getByRole("alert").filter({ hasText: "PB02-999, BP02-999" });
    await button(page, "导入").click();
    await dialog.getByRole("textbox").fill(unsupported);
    await button(dialog, "导入").click();
    await warning.waitFor();
    await button(dialog, "取消").click();
    stage = "分享链接缺卡时保留原草稿";
    await visit("/builder?code=" + unsupported);
    await warning.waitFor();
    await button(dialog, "取消").click();
    await page.locator('input[value="Draft test"]').waitFor();
    await remove.waitFor();
    stage = "确认清空草稿";
    page.once("dialog", dialog => dialog.dismiss());
    await button(page, "清空").click();
    if (!await remove.isVisible()) throw new Error();
    page.once("dialog", dialog => dialog.accept());
    await button(page, "清空").click();
    await remove.waitFor({ state: "hidden" });
    await visit("/builder#deck=" + Buffer.from("Bad Rush|SD01-001:1|rush=SD01-001:9").toString("base64"));
    const restore = button(page, "恢复自动配冲击卡");
    await restore.click();
    await restore.waitFor({ state: "hidden" });
    stage = "我的卡组缺卡提示随语言更新";
    await visit("/plaza");
    await page.getByRole("button", { name: /^我的卡组 \(/ }).click();
    await page.getByPlaceholder("粘贴卡组码或分享链接").fill(unsupported);
    await button(page, "导入卡组码").click();
    const alert = page.getByRole("alert").filter({ hasText: "PB02-999, BP02-999" });
    await alert.filter({ hasText: "主卡组" }).waitFor();
    for (const [lang, label] of [["en", "Unsupported main-deck"], ["th", "เด็คหลัก"]]) {
      await page.locator("header select").first().selectOption(lang);
      await alert.filter({ hasText: label }).waitFor();
    }
  } finally {
    await context.close();
  }
}

async function keepHands(a, b) {
  await Promise.all([a,b].map(page=>page.locator(".hra-toss:not([data-tossing])").waitFor()));
  const faces = await Promise.all([a,b].map(page=>page.locator(".hra-coin").getAttribute("data-reverse")));
  if (faces[0] !== faces[1]) throw new Error("双方看到的翻币结果不一致");
  const [chooser,peer] = await a.locator("[data-choose-order]").count() ? [a,b] : [b,a];
  if (await peer.locator("[data-choose-order]").count()) throw new Error("双方不能同时决定先后手");
  await chooser.locator('[data-choose-order="second"]').click();
  await Promise.all([chooser.getByText("你是后攻",{exact:true}).waitFor(),peer.getByText("你是先攻",{exact:true}).waitFor()]);
  await button(peer, "不调度").waitFor();
  await Promise.all([a, b].map(page => button(page, "不调度").click()));
  await Promise.all([board(a), board(b)]);
  for (const page of [a, b]) {
    if (await page.locator('[data-ui-contract="hero-rush-v2-practice-guide"], [data-emphasis="guide"]').count()) throw new Error("Unexpected practice guide in online match");
  }
}

async function stableTakeover(oldPage, newPage) {
  await Promise.all([resume(oldPage).waitFor(), board(newPage)]);
  // Stay beyond the first automatic retry. A replaced tab must not reclaim the seat.
  let reclaimed = false;
  const observe = ws => { if (ws.url() === socketOrigin + "/ws/") reclaimed = true; };
  oldPage.on("websocket", observe);
  try {
    await delay(1800);
    if (reclaimed || !await resume(oldPage).isVisible() || await resume(newPage).isVisible()) throw new Error();
  } finally {
    oldPage.off("websocket", observe);
  }
}

let stage = "检查本地预览";
let browser;
try {
  const response = await fetch(origin + "/api/health", { redirect: "error", signal: AbortSignal.timeout(5000) });
  const health = await response.json();
  if (!response.ok || health.service !== "hero-rush-authoritative-server" || health.battleV2Enabled !== true) throw new Error();

  stage = "加载 Playwright，请检查 PLAYWRIGHT_PATH";
  const { chromium } = createRequire(import.meta.url)(playwrightPath ? resolve(playwrightPath) : "playwright");
  stage = "启动无痕浏览器，请检查 CHROME_PATH";
  browser = await chromium.launch({
    headless: true, executablePath: chrome || undefined,
    args: ["--disable-background-networking", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"],
  });
  stage = "账号进入大厅";
  const [a, b] = await Promise.all([player(browser, "preview"), player(browser, "rival")]);
  stage = "创建好友房";
  await button(a, "创建房间").click();
  const code = await a.locator("section strong").filter({ hasText: /^[A-F0-9]{6}$/ }).innerText();
  stage = "好友邀请链接仅预填房间码";
  await a.evaluate(() => Object.defineProperty(navigator, "clipboard", { value: undefined }));
  await button(a, "复制邀请链接").click();
  const invite = await a.getByLabel("邀请链接", { exact: true }).inputValue();
  if (invite !== battle + "#room=" + code) throw new Error();
  await b.goto(invite);
  const room = b.getByLabel("房间码", { exact: true });
  await b.waitForURL(battle);
  await b.locator('input[value="' + code + '"]').waitFor();
  if (await room.inputValue() !== code || await b.getByLabel("昵称", { exact: true }).count() !== 0) throw new Error();
  stage = "确认加入好友房";
  await button(b, "加入房间").click();
  await Promise.all([a,b].map(page=>button(page,"准备").click()));
  stage = "双端调度";
  await keepHands(a, b);

  stage = "双方思考时间随当前操作席位同步";
  const running = page => page.locator('[data-clock-seat][data-running="true"]');
  const runningSeat = await running(a).getAttribute("data-clock-seat");
  if (runningSeat !== await running(b).getAttribute("data-clock-seat")) throw new Error();
  const initialTime = await running(a).textContent();
  await a.waitForFunction(initial => document.querySelector('[data-clock-seat][data-running="true"]')?.textContent !== initial, initialTime);
  stage = "手机窄屏双方计时与投降按钮互不遮挡";
  await b.setViewportSize({ width: 360, height: 780 });
  await b.waitForFunction(() => {
    const labels = [...document.querySelectorAll("[data-clock-seat]")];
    const surrender = [...document.querySelectorAll("button")].find(node => node.textContent === "投降");
    return labels.length === 2 && surrender && labels.every(node => {
      const box = node.getBoundingClientRect();
      return box.width > 0 && box.left >= 0 && box.right < surrender.getBoundingClientRect().left && box.bottom <= 55;
    });
  });
  await b.setViewportSize({ width: 1440, height: 900 });
  stage = "断线通知";
  await a.goto("about:blank");
  const dropped = b.getByRole("status").filter({ hasText: "对手已断线" });
  await dropped.waitFor();
  if (await running(b).count() || !/\d+:\d+/.test(await dropped.innerText())) throw new Error();
  stage = "同一标签页恢复对局";
  await a.goto(battle, { waitUntil: "domcontentloaded" });
  await Promise.all([board(a), board(b), dropped.waitFor({ state: "hidden" })]);

  if (await running(a).getAttribute("data-clock-seat") !== runningSeat || await running(b).getAttribute("data-clock-seat") !== runningSeat) throw new Error();
  stage = "新窗口接管";
  // A same-origin opener gives the new window its own copy of the player session.
  // Exercise the browser's normal behavior without accessing storage or frames.
  const [other] = await Promise.all([
    a.waitForEvent("popup"),
    a.evaluate(() => { window.open("/battle", "_blank"); }),
  ]);
  await stableTakeover(a, other);
  stage = "原窗口手动恢复";
  await resume(a).click();
  await stableTakeover(other, a);
  await other.close();
  await dropped.waitFor({ state: "hidden" });

  stage = "投降与双方结算";
  a.once("dialog", dialog => dialog.type() === "confirm" && dialog.message().includes("投降") ? dialog.accept() : dialog.dismiss());
  await button(a, "投降").click();
  await Promise.all([a, b].map(async (page, i) => {
    await page.getByRole("heading", { name: i ? "胜利" : "战败", exact: true }).waitFor();
    await page.waitForFunction(duration => Math.abs(window.lastMusicDuration - duration) < .1, i ? 15 : 24);
    await page.getByRole("status").filter({ hasText: "投降" }).waitFor();
    if (await running(page).count() || await page.locator("[data-clock-seat]").count() !== 2) throw new Error();
  }));
  stage = "换牌再战，双方确认后重新调度";
  await a.getByRole("button",{name:/^再战卡组/}).click();
  await a.getByRole("dialog",{name:"我的卡组"}).getByRole("button",{name:/SD02/}).click();
  await button(a, "再来一局").click();
  await button(a, "等待对方确认").waitFor();
  await b.getByText("对方邀请你再战", { exact: true }).waitFor();
  await button(b, "接受再战").click();
  await keepHands(a, b);
  await Promise.all([a,b].map(page => page.waitForFunction(() => Math.abs(window.lastMusicDuration - 32) < .1)));
  stage = "再战后退出邀请";
  b.once("dialog", dialog => dialog.accept());
  await button(b, "投降").click();
  await button(b, "再来一局").click();
  await button(a, "接受再战").waitFor();
  await button(b, "返回对战大厅").click();
  await lobby(b);
  await a.getByText("再战邀请已失效", { exact: true }).waitFor();
  stage = "双方返回大厅";
  await button(a, "返回对战大厅").click();
  await lobby(a);
  console.log("本地双客户端验证通过。登录开房、邀请链接、确认加入、调度、双方计时、断线恢复、跨窗口接管、投降结算、换牌再战、取消邀请和返回大厅均正常。");
  stage = "同一印次切换中英泰，英文测试图可用";
  await checkPrints(browser, true);
  stage = "同一印次切换中英泰，英文测试图返回 404";
  await checkPrints(browser, false);
  console.log("三语印次检查通过。浏览器隔离测试验证了英泰共图与缺图回退，未读写真实英文卡图。");
  stage = "窄屏回放、翻转、原图与跳回合";
  await checkReplayBoard(browser);
  console.log("窄屏回放验证通过。公开场面、完整卡图、翻转、跳回合、步骤链接、问题模板、倍速与权限提示均正常。");
  stage = "查卡偏好、组牌草稿和清空确认";
  await checkPreferences(browser);
  console.log("查卡偏好、紧凑组牌、草稿恢复、缺卡导入提示与清空确认均正常。");
} catch {
  // Playwright errors may contain DOM, request URLs or room codes. Report only the step.
  console.error("本地双客户端验证失败，步骤为「" + stage + "」。");
  process.exitCode = 1;
} finally {
  await browser?.close();
  await fixture.close();
}
