// Run against the local account preview and an isolated feedback store.
import assert from "node:assert/strict";
import { randomUUID, scryptSync } from "node:crypto";
import { createRequire } from "node:module";
import { testBattleSocket } from "./test_battle_socket.mjs";

const [pkg = process.env.PLAYWRIGHT_PATH, chrome = process.env.CHROME_PATH] = process.argv.slice(2);
const { chromium } = createRequire(import.meta.url)(pkg || "playwright");
const origin = "http://127.0.0.1:5177";
const password = randomUUID();
process.env.ADMIN_USERNAME = "feedback-test";
process.env.ADMIN_PASSWORD_SCRYPT = "local:" + scryptSync(password, "local", 32).toString("hex");
const fixture = await testBattleSocket();
const api = fixture.origin.replace("ws:", "http:");
const receipts = [];
let credentials, input, browser;

try {
  browser = await chromium.launch({ executablePath: chrome, headless: true });
  const context = await browser.newContext({ locale: "zh-CN", serviceWorkers: "block" });
  await context.addInitScript(() => sessionStorage.setItem("hra:preview-user", "guest"));
  await context.route("**/*", async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin) return route.abort();
    if (!url.pathname.startsWith("/api/")) return route.continue();
    const response = await route.fetch({ url: api + url.pathname + url.search });
    if (url.pathname === "/api/feedback" && request.method() === "POST") {
      assert.equal(response.status(), 200, await response.text());
      credentials = request.headers().authorization;
      input = request.postDataJSON();
      receipts.push((await response.json()).id);
      if (receipts.length === 1) return route.abort();
    }
    return route.fulfill({ response });
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.setDefaultTimeout(10000);

  const pageUrl = origin + "/settings?visible=1#appearance";
  await page.goto(pageUrl);
  await page.locator("[data-login]").waitFor();
  await page.getByRole("button", { name: "站内反馈", exact: true }).click();
  const form = page.getByRole("dialog", { name: "反馈" });
  const description = "卡组界面的筛选器没有保存选择";
  await form.getByLabel("问题类型").selectOption("decks");
  await form.getByLabel("问题描述").fill(description);
  const send = form.getByRole("button", { name: "发送反馈" });
  await send.click();
  await form.getByRole("alert").waitFor();
  assert.equal(await form.getByLabel("问题描述").inputValue(), description);
  await send.click();
  await form.getByRole("status").getByText(/工单号/).waitFor();
  assert.equal(receipts.length, 2);
  assert.equal(receipts[0], receipts[1]);
  assert.deepEqual(input, { category: "decks", page: "/settings", description, requestId: input.requestId });
  const [ticket] = await fixture.storeV2.issues.search({ category: "decks" });
  assert.equal(ticket.id, receipts[0]);
  assert.equal(ticket.description, description);
  assert.equal("matchId" in ticket, false);
  const adminLogin = await fetch(api + "/api/admin/login", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username: process.env.ADMIN_USERNAME, password }),
  });
  assert.equal(adminLogin.status, 200);
  const { token } = await adminLogin.json();
  const adminSearch = category => fetch(api + "/api/admin/issues?category=" + category, { headers: { Authorization: "Bearer " + token } });
  assert.deepEqual(await (await adminSearch("decks")).json(), [ticket]);
  assert.deepEqual(await (await adminSearch("cards")).json(), []);

  await form.getByRole("button", { name: "我的反馈" }).click();
  await form.getByText(receipts[0], { exact: false }).waitFor();
  assert.equal(await form.getByText(description).count(), 0);
  const anotherGuest = await (await fetch(api + "/api/feedback/guest", { method: "POST" })).json();
  const anotherHistory = await fetch(api + "/api/my-issues", { headers: { Authorization: "Resume " + anotherGuest.resumeToken } });
  assert.deepEqual(await anotherHistory.json(), []);
  const sendDirect = body => fetch(api + "/api/feedback", {
    method: "POST", headers: { Authorization: credentials, "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  assert.equal((await sendDirect({ ...input, description: "不同描述" })).status, 409);
  assert.equal((await sendDirect({ ...input, page: "/settings?visible=1" })).status, 400);
  assert.equal((await fetch(api + "/api/feedback/example-match", { headers: { Authorization: credentials } })).status, 401);
  await form.getByRole("button", { name: "关闭", exact: true }).click();

  await page.locator("[data-login]").click();
  const login = page.getByRole("dialog", { name: "账号" });
  await login.waitFor();
  assert.equal(page.url(), origin + "/settings?visible=1&login=1#appearance");
  await page.keyboard.press("Escape");
  await login.waitFor({ state: "hidden" });
  assert.equal(page.url(), pageUrl);

  const profile = origin + "/profile?tab=overview#details";
  await page.goto(profile);
  await login.locator('[data-preview-login="preview"]').click();
  await page.getByRole("button", { name: "账号菜单" }).waitFor();
  await login.waitFor({ state: "hidden" });
  assert.equal(page.url(), profile);
  await page.getByRole("button", { name: "站内反馈", exact: true }).click();
  await form.getByRole("button", { name: "我的反馈" }).click();
  await form.getByText("暂无反馈", { exact: true }).waitFor();

  await page.goto(origin + "/login#recover=local-test-token");
  await login.getByLabel("粘贴之前在个人页保存的恢复链接或凭证。").waitFor();
  assert.equal(await login.getByLabel("粘贴之前在个人页保存的恢复链接或凭证。").inputValue(), "local-test-token");
  assert.equal(page.url(), origin + "/?login=recovery");
  await page.keyboard.press("Escape");
  await login.waitFor({ state: "hidden" });
  assert.equal(page.url(), origin + "/");
  assert.deepEqual(errors, []);
  console.log("Site feedback passed: anonymous retry, validation, scoped identity and private history. Login stayed in a dialog and preserved the route.");
} finally {
  await browser?.close();
  await fixture.close();
}
