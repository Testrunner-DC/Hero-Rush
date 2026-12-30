// Two isolated accounts on the already running local preview. Never connects to Supabase.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const origin = "http://127.0.0.1:5177";
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || "playwright");
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, headless: true });
try {
  const players = [];
  for (const [name, nickname] of [["preview", "Admin"], ["rival", "Rival"]]) {
    const page = await browser.newPage({ locale: "zh-CN", serviceWorkers: "block" });
    page.setDefaultTimeout(10000);
    await page.route("**/*", r => new URL(r.request().url()).origin === origin ? r.continue() : r.abort());
    await page.routeWebSocket(url => url.origin !== "ws://127.0.0.1:5177", ws => ws.close());
    await page.addLocatorHandler(page.locator("dialog.hra-login-award[open]"),notice=>notice.locator("button").first().click());
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("response", r => {
      if (r.status() >= 400 && /\/(api|__preview)\//.test(r.url())) errors.push([r.status(), new URL(r.url()).pathname]);
    });
    if (name==="rival") await page.addInitScript(()=>sessionStorage.setItem("hra:preview-user","rival"));
    await page.goto(origin + "/profile");
    const menu = page.getByRole("button", { name: "账号菜单" });
    await menu.waitFor();
    await page.goto(origin + "/profile");
    await menu.waitFor();
    assert.ok((await menu.innerText()).includes(nickname));
    await menu.click();
    const admin = page.getByRole("button", { name: "管理后台", exact:true });
    if(name==="preview"){
      await admin.click();
      await page.locator("nav a[href='/admin/tournaments']").first().click();
      await page.getByRole("button",{name:"赛事管理与裁判席"}).click();
      await page.getByText(/雷霆杯/).first().waitFor();
    }else assert.equal(await admin.count(),0);
    const response = page.waitForResponse(r => new URL(r.url()).pathname === "/api/replays");
    await page.goto(origin + "/replays");
    assert.ok((await response).ok());
    await menu.waitFor();
    await page.goto(origin + "/battle");
    await page.getByRole("button", { name: "匹配", exact: true }).click();
    await page.getByRole("button", { name: "排位", exact: true }).click();
    await page.getByText("赛季排行榜", { exact: false }).first().waitFor();
    assert.ok(await page.getByRole("button", { name: "开始排位", exact: true }).isEnabled());
    await page.goto(origin + "/plaza");
    await menu.waitFor();
    players.push({ page, menu, errors });
    console.log(nickname, "profile, replays, ranked passed");
  }
  const [first, second] = players;
  await first.menu.click();
  await first.page.getByText("退出登录", { exact: true }).click();
  await first.menu.waitFor({ state: "hidden" });
  await first.page.goto(origin + "/profile");
  await first.page.locator("[data-preview-login]").first().waitFor();
  await second.page.reload();
  await second.menu.waitFor();
  for (const p of players) assert.deepEqual(p.errors, []);
  console.log("Guest guard, reload and independent sign-out passed");
} finally { await browser.close(); }
