import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { testBattleSocket } from "./test_battle_socket.mjs";

const [pkg = process.env.PLAYWRIGHT_PATH, chrome = process.env.CHROME_PATH] = process.argv.slice(2);
const { chromium } = createRequire(import.meta.url)(pkg ? resolve(pkg) : "playwright");
const origin = "http://127.0.0.1:5177";
const fixture = await testBattleSocket();
let browser;
try {
  browser = await chromium.launch({ headless: true, executablePath: chrome || undefined });
  for (const width of [1440, 375]) {
    const context = await browser.newContext({ viewport: { width, height: width > 600 ? 900 : 740 },
      locale: "zh-CN", serviceWorkers: "block", hasTouch: width < 600, isMobile: width < 600 });
    await context.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    await fixture.connect(context, { routed: false });
    const page = await context.newPage();
    page.setDefaultTimeout(7000);
    const errors = [];
    let state;
    page.on("websocket", ws => ws.on("framereceived", ({ payload }) => {
      const message = JSON.parse(payload);
      if (message.type === "COMMAND_REJECTED_V2") errors.push(message.code);
      if (message.state?.players) state = message.state;
    }));
    page.on("pageerror", e => errors.push(e.message));
    const click = locator => width > 600 ? locator.click() : locator.tap();
    const button = name => page.getByRole("button", { name, exact: true });
    const press = label => click(button(label));
    const editor = page.locator("[data-gm-editor]");
    const open = async () => { await press("GM 面板"); await editor.waitFor(); };
    await page.goto(origin + "/battle");
    await press("自由练习");
    await click(page.locator('[data-opening-order="first"]'));
    await press("开始练习");
    await open();
    await press("双方跳过调度");
    await editor.locator("input[type=search]").fill("SD03-018");
    assert.ok(await editor.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    await press("点选空战区");
    await press("取消放置");
    await open();
    await editor.locator("input[type=search]").fill("SD03-018");
    await press("点选空战区");
    await click(page.locator('[data-gm-land=vanguard]'));
    await page.locator('[data-seat="0"] [data-zone="vanguard"] [data-card-id]').first().waitFor();
    await open();
    await press("单卡");
    await editor.getByText(/实际数值/).waitFor();
    await press("回合");
    await editor.getByLabel("回合", { exact: true }).fill("4");
    await press("设为行动方并进入所选阶段");
    await open();
    await editor.getByText(/T4 ·/).waitFor();
    await press("案例");
    const downloading = page.waitForEvent("download");
    await press("导出案例 JSON");
    const download = await downloading;
    const file = await download.path();
    const original = state;
    await press("批量");
    await press("批量抽牌");
    await editor.locator('input[type=checkbox]').first().waitFor();
    await editor.locator("fieldset:not(:disabled)").waitFor();
    assert.equal(state.players[0].handCount, original.players[0].handCount + 2);
    const drawn = state;
    await press("案例");
    await editor.locator("input[type=file]").setInputFiles(file);
    await editor.getByText(new RegExp("r" + (drawn.revision+1) + "$")).waitFor();
    assert.deepEqual(state.players, original.players);
    await press("关闭 · T");
    await press("撤销");
    await button("重做").and(page.locator(":enabled")).waitFor();
    assert.deepEqual(state.players, drawn.players);
    assert.deepEqual(errors, []);
    console.log(width, "GM placement, turn, file and history controls passed");
    await context.close();
  }
} finally {
  await browser?.close();
  await fixture.close();
}
