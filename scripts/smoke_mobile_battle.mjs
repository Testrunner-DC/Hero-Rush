#!/usr/bin/env node
// node scripts/smoke_mobile_battle.mjs [path/to/playwright] [path/to/chrome]
// Uses only an existing local preview. No downloads, profile, traces or screenshots.
import { testBattleSocket } from "./test_battle_socket.mjs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const origin = "http://127.0.0.1:5177";
const fixture = await testBattleSocket();
const [playwrightPath = process.env.PLAYWRIGHT_PATH, chrome = process.env.CHROME_PATH] = process.argv.slice(2);
const portrait = { width: 320, height: 568 };
const landscape = { width: 667, height: 350 };
const locales = [
  ["zh-CN", "练习", "开始练习", "查看卡牌", "最小化", "恢复起始手牌调度", "不调度", "基地部署", "返回大厅"],
  ["en-US", "Practice", "Start practice", "Card details", "Minimize", "Resume mulligan", "Keep hand", "Deploy", "Lobby"],
  ["th-TH", "ฝึกเล่น", "เริ่มฝึก", "ดูการ์ด", "ย่อ", "กลับไปเปลี่ยนมือ", "เก็บมือเดิม", "วางฐาน", "กลับห้องต่อสู้"],
];
const button = (scope, name) => scope.getByRole("button", { name, exact: true });
const ui = name => '[data-ui-contract="hero-rush-v2-' + name + '"]';

// Playwright's locator.tap() can scroll an unreachable control into view. Check
// physical hit testing first, then touch the point without moving the viewport.
async function center(locator, minimumSize = 0) {
  const point = await locator.evaluate((element, min) => {
    const rect = element.getBoundingClientRect();
    const x = rect.x + rect.width / 2;
    const y = rect.y + rect.height / 2;
    if (Math.min(rect.width, rect.height) < min || !element.contains(document.elementFromPoint(x, y))) return null;
    return { x, y };
  }, minimumSize);
  if (!point) throw new Error();
  return point;
}

async function swipeHand(page, hand) {
  const before=await hand.evaluate(row=>row.scrollLeft);
  const { x, y, width, height } = await hand.boundingBox();
  const client = await page.context().newCDPSession(page);
  try {
    const touch = (type, offset) => client.send("Input.dispatchTouchEvent", {
      type, touchPoints: type === "touchEnd" ? [] : [{ x: x + width * offset, y: y + height / 2 }],
    });
    await touch("touchStart", 0.95);
    for (let i = 1; i <= 12; i++) {
      await touch("touchMove", 0.95 - 0.9 * i / 12);
      await delay(16);
    }
    await touch("touchEnd", 0);
  } finally {
    await client.detach();
  }
  await page.waitForTimeout(650);
  const [left,remaining]=await hand.evaluate(row=>[row.scrollLeft,row.scrollWidth-row.scrollLeft-row.clientWidth]);
  if(left<=before)throw Error("Touch scroll stalled at "+left+"; remaining "+remaining);
  if(remaining>2)await swipeHand(page,hand);
}

let stage = "检查本地 5177 对战预览";
async function checkMobile(browser, [locale, practice, start, details, minimize, restore, keep, deploy, lobby]) {
  const step = name => { stage = locale + " · " + name; };
  step("无痕触屏环境");
  const context = await browser.newContext({
    locale, viewport: portrait, hasTouch: true, isMobile: true, serviceWorkers: "block", acceptDownloads: false,
  });
  try {
    context.setDefaultTimeout(12_000);
    await context.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    await fixture.connect(context);
    await context.routeWebSocket(url => url.origin !== fixture.origin && url.origin !== "ws://127.0.0.1:5177", ws => ws.close());
    const page = await context.newPage();
    await page.addLocatorHandler(page.locator("dialog.hra-login-award[open]"),notice=>notice.locator("button").first().click());
    await page.addInitScript(()=>sessionStorage.setItem("hra:preview-user","rival"));
    const compact = locale !== "en-US";
    await page.addInitScript(value => localStorage.setItem("hero-rush:battle-compact-cards", String(value)), compact);
    // Hold a real acknowledgement while tapping twice, without changing its payload.
    let saved = 0;
    let releaseSave;
    const held = new Promise(resolve => { releaseSave = resolve; });
    let savingId;
    let rejected = 0;
    let disconnect;
    let roomId;
    let roomSeed;
    let onResume;
    const resumed = new Promise(resolve => { onResume = resolve; });
    await page.routeWebSocket(fixture.origin + "/ws/", route => {
      const server = route.connectToServer();
      route.onMessage(data => {
        const msg = JSON.parse(data);
        if (msg.payload?.direction === "save" && ++saved === 1) savingId = msg.commandId;
        server.send(data);
      });
      server.onMessage(async data => {
        const msg = JSON.parse(data);
        if (msg.type === "SANDBOX_CREATED_V2" && !roomId) {
          roomId = msg.matchId;
          roomSeed = msg.practiceSeed;
          disconnect = () => Promise.all([route.close(), server.close()]);
        }
        if (msg.type === "SANDBOX_CREATED_V2" && msg.recovered) onResume(msg);
        if (msg.type === "COMMAND_REJECTED_V2" || msg.type === "ERROR_V2") rejected++;
        if (savingId && msg.commandId === savingId) await held;
        route.send(data);
      });
    });
    step("启动练习");
    await page.goto(origin + "/battle", { waitUntil: "domcontentloaded" });
    await button(page, practice).tap();
    const guideLabel = locale === "zh-CN" ? "开启新手操作引导" : locale === "en-US" ? "Guide me through each move" : "แนะนำการเล่นทีละขั้น";
    const guides = page.getByRole("checkbox", { name: guideLabel });
    if (await guides.isChecked()) throw new Error();
    await guides.check();
    await page.locator('[data-opening-order="random"]').tap();
    await button(page, start).tap();
    const guide = page.locator(ui("practice-guide"));
    const hint = name => page.locator(ui("practice-guide") + '[data-step="' + name + '"]').waitFor();

    step("起手调度与卡牌详情");
    const openingHand = page.locator(ui("opening-hand"));
    const choices = openingHand.locator(ui("mulligan-six-card-grid") + " button");
    await choices.nth(5).waitFor();
    if (await choices.count() !== 6) throw new Error();
    await hint("keep");
    const firstSeat = await guide.getAttribute("data-seat");
    const handNames = () => choices.locator(":scope > strong[title]").allTextContents();
    const opening = await handNames();
    if (opening.length !== 6) throw new Error("Opening names: " + opening.length);
    await choices.first().tap();
    await hint("replace");
    await button(openingHand.locator("header"), details).tap();
    const sidebar = page.locator(ui("floating-card-detail"));
    await sidebar.locator("[data-full-card] img").first().waitFor();
    if (locale === "zh-CN") await page.keyboard.press("Escape");
    else await sidebar.locator("button").first().tap();
    await sidebar.waitFor({ state: "detached" });
    await openingHand.locator('button[aria-pressed="true"]').waitFor();
    await button(openingHand, minimize).tap();
    await button(page, restore).tap();
    await openingHand.locator('button[aria-pressed="true"]').tap();
    for (let i = 0; i < 2; i++) {
      step("不调度 " + (i + 1));
      const previous = await choices.first().elementHandle();
      await button(openingHand, keep).tap();
      // Both players can receive the same printed cards. Wait for the old
      // instance to unmount before tapping the next player's identical label.
      await previous.waitForElementState("hidden");
      await previous.dispose();
      if (i === 0) {
        await hint("keep");
        if (await guide.getAttribute("data-seat") === firstSeat) throw new Error();
      }
    }
    await page.locator('[data-counter="deploy"][aria-label$="1/1"]').waitFor();

    step("引导只标记当前操作方");
    await hint("chooseBase");
    const edge = await guide.getAttribute("data-seat") === "0" ? "bottom" : "top";
    await page.locator(ui("touch-hand") + '[data-hand-edge="' + edge + '"] [data-emphasis="guide"]').first().waitFor();
    if (await page.locator(ui("touch-hand") + ':not([data-hand-edge="' + edge + '"]) [data-emphasis="guide"]').count()) throw new Error();
    if (await page.locator('[data-emphasis="guide"]:not([aria-description])').count()) throw new Error();
    step("保存调度后的局面");
    const [gm, save, replace, load, close] = locale === "zh-CN"
      ? ["GM 面板", "保存局面", "覆盖存点", "回到存点", "关闭 · T"]
      : locale === "en-US" ? ["GM controls", "Save position", "Replace position", "Restore position", "Close · T"]
      : ["แผง GM", "บันทึกสถานะ", "บันทึกทับ", "กลับไปจุดบันทึก", "ปิด · T"];
    await button(page, gm).tap();
    if (!await button(page, load).isDisabled()) throw new Error("Unexpected checkpoint");
    step("等待存点回执时阻止重复操作");
    const saveButton = button(page, save);
    const savePoint = await center(saveButton);
    await saveButton.tap();
    if (!await saveButton.isDisabled()) throw new Error("Save button still active");
    await page.touchscreen.tap(savePoint.x, savePoint.y);
    releaseSave();
    await button(page, replace).waitFor();
    if (saved !== 1) throw new Error("Expected one save command, observed " + saved);
    await button(page, close).tap();

    step("断线后找回同一练习房、种子与存点");
    const previousGuide = await guide.elementHandle();
    await disconnect();
    await previousGuide.waitForElementState("hidden");
    await previousGuide.dispose();
    await hint("chooseBase");
    const resumedRoom = await Promise.race([resumed, delay(2000)]);
    if (!roomSeed || resumedRoom?.matchId !== roomId || resumedRoom.practiceSeed !== roomSeed ||
      resumedRoom.sandboxHistory?.checkpointTurns?.[0] == null) throw new Error("Practice session not restored");
    await button(page, gm).tap();
    if (!await button(page, load).isEnabled()) throw new Error("Checkpoint not restored");
    await button(page, close).tap();

    step("竖屏手牌横滑");
    const hand = page.locator(ui("touch-hand")).filter({ has: page.locator('[data-card-id][aria-disabled="false"]') });
    await hand.waitFor();
    const cards = hand.locator("[data-card-id]");
    if (await cards.locator(".hr-compact-card").count() !== await cards.count()) throw new Error("Hand face mode");
    await center(cards.first());
    const last = cards.last();
    if (!await last.evaluate(el => el.getBoundingClientRect().right > el.closest("section").getBoundingClientRect().right)) throw new Error();
    await swipeHand(page, hand);
    step("末张手牌触控");
    const target = await center(last);
    await page.touchscreen.tap(target.x, target.y);
    const controls = page.locator(ui("mobile-controls"));
    const action = button(controls.locator(ui("card-actions")), deploy);
    await action.waitFor();
    await page.locator(ui("practice-guide") + ':is([data-step="deploy"], [data-step="either"])').waitFor();
    await center(action, 44);

    step("横屏部署");
    await page.setViewportSize(landscape);
    await page.waitForFunction(selector => {
      const hand = document.querySelector(selector);
      if (!hand) return false;
      const bounds = hand.getBoundingClientRect();
      return innerWidth > innerHeight && bounds.top >= 0 && bounds.bottom <= innerHeight;
    }, ui("touch-hand") + ':has([aria-disabled="false"])');
    await center(last);
    const point = await center(action, 44);
    await page.touchscreen.tap(point.x, point.y);
    await controls.locator('[data-counter="deploy"][aria-label$="0/1"]').waitFor();
    await page.locator(ui("known-base-resource")).waitFor();
    if (await page.locator(ui("known-base-resource") + " .hr-compact-card").count() !== 1) throw new Error("Base face mode");
    step("练习撤销并重做基地部署");
    const [undo, redo] = locale === "zh-CN" ? ["撤销", "重做"] : locale === "en-US" ? ["Undo", "Redo"] : ["ย้อนกลับ", "ทำซ้ำ"];
    await button(page, undo).tap();
    await controls.locator('[data-counter="deploy"][aria-label$="1/1"]').waitFor();
    await button(page, redo).tap();
    await controls.locator('[data-counter="deploy"][aria-label$="0/1"]').waitFor();
    await page.locator(ui("known-base-resource")).waitFor();
    step("部署后存入 B 并切回 A");
    await button(page, gm).tap();
    const slots = page.locator('aside [role="group"]').filter({ has: page.locator('button[aria-pressed]') }).getByRole("button");
    await slots.nth(1).tap();
    await button(page, save).tap();
    await button(page, replace).waitFor();
    await slots.nth(0).tap();
    step("读档和撤销读档");
    await button(page, load).tap();
    await controls.locator('[data-counter="deploy"][aria-label$="1/1"]').waitFor();
    await last.waitFor();
    await hint("chooseBase");
    await button(page, undo).tap();
    await controls.locator('[data-counter="deploy"][aria-label$="0/1"]').waitFor();
    await page.locator(ui("known-base-resource")).waitFor();
    step("交替恢复 A 与 B");
    await button(page, gm).tap();
    await button(page, load).tap();
    await controls.locator('[data-counter="deploy"][aria-label$="1/1"]').waitFor();
    await button(page, gm).tap();
    await slots.nth(1).tap();
    await button(page, load).tap();
    await controls.locator('[data-counter="deploy"][aria-label$="0/1"]').waitFor();
    step("关闭引导并从 GM 恢复");
    await guide.getByRole("button").tap();
    await guide.waitFor({ state: "hidden" });
    if (await page.locator('[data-emphasis="guide"]').count()) throw new Error();
    await button(page, gm).tap();
    await guides.check();
    await button(page, close).tap();
    await guide.waitFor();
    step("同一开局重试与存点保护");
    await page.setViewportSize(portrait);
    const [replay, fresh, seed, useSeed] = locale === "zh-CN"
      ? ["重试同一开局", "随机重开", "随机种子", "用此种子重开"]
      : locale === "en-US" ? ["Replay opening", "Shuffle again", "Random seed", "Use seed"]
      : ["เล่นซ้ำด้วยมือเดิม", "สับไพ่ใหม่", "ค่าเริ่มต้นการสุ่ม", "ใช้ค่านี้"];
    await button(page, gm).tap();
    const seedBox = page.getByRole("textbox", { name: seed });
    const showSeed = async () => {
      await page.locator("summary").filter({ hasText: seed }).tap();
      return seedBox.inputValue();
    };
    const initialSeed = await showSeed();
    page.once("dialog", dialog => dialog.dismiss());
    await button(page, replay).tap();
    if (!initialSeed || !await button(page, load).isEnabled()) throw new Error();
    page.once("dialog", dialog => dialog.accept());
    await button(page, replay).tap();
    const verifyOpening = async () => {
      await hint("keep");
      if (await guide.getAttribute("data-seat") !== firstSeat || JSON.stringify(await handNames()) !== JSON.stringify(opening)) throw new Error("Opening changed");
    };
    await verifyOpening();
    step("随机重开并输入原种子");
    await button(openingHand, minimize).tap();
    await button(page, gm).tap();
    if (!await button(page, load).isDisabled()) throw new Error();
    await button(page, fresh).tap();
    await hint("keep");
    await button(openingHand, minimize).tap();
    await button(page, gm).tap();
    if (await showSeed() === initialSeed) throw new Error();
    await seedBox.fill("   ");
    if (!await button(page, useSeed).isDisabled()) throw new Error();
    await seedBox.fill(initialSeed);
    await button(page, useSeed).tap();
    await verifyOpening();
    if (rejected || saved !== 2) throw new Error("Unexpected command or rejection");
    step("返回大厅");
    await button(openingHand, minimize).tap();
    await page.getByRole("link", { name: lobby, exact: true }).tap();
    await button(page, practice).waitFor();
    console.log(locale + " 手机验证通过，操作引导、调度、完整卡详情、手牌横滑、旋转部署、撤销重做、防连点、断线恢复、存点保护、同局重试、随机重开、自定义种子和返回大厅均正常。");
  } finally {
    await context.close();
  }
}

let browser;
try {
  const response = await fetch(origin + "/api/health", { redirect: "error", signal: AbortSignal.timeout(5000) });
  const health = await response.json();
  if (!response.ok || health.service !== "hero-rush-authoritative-server" || !health.battleV2Enabled) throw new Error();
  stage = "加载 Playwright，请检查 PLAYWRIGHT_PATH";
  const { chromium } = createRequire(import.meta.url)(playwrightPath ? resolve(playwrightPath) : "playwright");
  stage = "启动无头 Chromium，请检查 CHROME_PATH";
  browser = await chromium.launch({
    headless: true, executablePath: chrome || undefined,
    args: ["--disable-background-networking", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"],
  });
  for (const scenario of locales) await checkMobile(browser, scenario);
} catch (error) {
  console.error(error.stack?.split("\n").slice(0, 4).join("\n"));
  console.error("本机手机对战验证失败，步骤为「" + stage + "」。");
  process.exitCode = 1;
} finally {
  await browser?.close();
  await fixture.close();
}
