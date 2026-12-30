// Run against the single local preview. Use disposable in-memory matches and admin credentials.
import assert from "node:assert/strict";
import { randomUUID, scryptSync } from "node:crypto";
import { createRequire } from "node:module";
import { testBattleSocket } from "./test_battle_socket.mjs";

const [pkg = process.env.PLAYWRIGHT_PATH, chrome = process.env.CHROME_PATH] = process.argv.slice(2);
const origin = "http://127.0.0.1:5177";
const { chromium } = createRequire(import.meta.url)(pkg || "playwright");
const password = randomUUID();
process.env.ADMIN_USERNAME = "archive-test";
process.env.ADMIN_PASSWORD_SCRYPT = "local:" + scryptSync(password, "local", 32).toString("hex");
const fixture = await testBattleSocket();
const api = fixture.origin.replace("ws:", "http:");
const button = (page, name) => page.getByRole("button", { name, exact: true });
const errors = [];
let browser, id;
let drop = true;
const receipts = [];

async function client(width) {
  const context = await browser.newContext({ viewport: { width, height: 850 }, locale: "zh-CN",
    serviceWorkers: "block", isMobile: width < 600, hasTouch: width < 600 });
  if (width<600) await context.addInitScript(()=>sessionStorage.setItem("hra:preview-user","rival"));
  await fixture.connect(context, { routed: false });
  await context.route("**/*", async route => {
    const request = route.request(), url = new URL(request.url());
    if (url.origin !== origin) return route.abort();
    if (!url.pathname.startsWith("/api/")) return route.continue();
    const response = await route.fetch({ url: api + url.pathname + url.search });
    if (url.pathname.startsWith("/api/feedback/")) {
      assert.equal(response.status(), 200, await response.text());
      id = url.pathname.split("/").pop();
      if (request.method() === "POST") {
        assert.deepEqual(Object.keys(request.postDataJSON()).sort(), ["actual","cardNo","event","expected","requestId","step"]);
        receipts.push((await response.json()).id);
        if (drop) { drop = false; return route.abort(); }
      }
    }
    await route.fulfill({ response });
  });
  const page = await context.newPage();
  page.setDefaultTimeout(13000);
  await page.addLocatorHandler(page.locator("dialog.hra-login-award[open]"), award => award.locator("button").first().click());
  page.on("pageerror", e => errors.push(e.message));
  return page;
}
try {
  browser = await chromium.launch({ executablePath: chrome, headless: true });
  const [a,b] = await Promise.all([client(1440),client(390)]);
  await a.goto(origin + "/profile");
  await button(a,"账号菜单").waitFor();
  await Promise.all([a,b].map(page => page.goto(origin + "/battle")));
  await button(a,"创建房间").click();
  const code = await a.locator("section strong").filter({hasText:/^[A-F0-9]{6}$/}).innerText();
  await b.getByLabel("房间码", {exact:true}).fill(code);
  await button(b,"加入房间").click();
  await Promise.all([a,b].map(page=>button(page,"准备").click()));
  await Promise.all([a,b].map(page => page.locator(".hra-toss:not([data-tossing])").waitFor()));
  const chooser = await a.locator("[data-choose-order]").count() ? a : b;
  await chooser.locator('[data-choose-order="second"]').click();
  await Promise.all([a,b].map(page => button(page,"不调度").click()));
  await Promise.all([a,b].map(page => page.locator('[data-counter="summon"]').waitFor()));
  await button(b,"对局记录").click();
  await button(b,"反馈").click();
  const dialog = b.getByRole("dialog",{name:"反馈"});
  await dialog.getByLabel("操作").selectOption({index:1});
  await dialog.locator("input").fill("SD03-018");
  await dialog.getByLabel("预期结果").fill("第一次");
  await dialog.getByLabel("实际结果").fill("第二次");
  await button(dialog,"提交反馈").click();
  await dialog.getByRole("alert").waitFor();
  await button(dialog,"关闭").click();
  await button(b,"反馈").click();
  await dialog.getByLabel("操作").and(dialog.locator(":enabled")).waitFor();
  assert.equal(await dialog.getByLabel("操作").inputValue(), "1");
  assert.equal(await dialog.getByLabel("实际结果").inputValue(), "第二次");
  await button(dialog,"提交反馈").click();
  await dialog.getByText(/工单号/).waitFor();
  assert.equal(receipts.length,2);
  assert.equal(receipts[0],receipts[1]);
  console.log("Mobile guest retry returned the same ticket");
  await button(a.locator("main"),"反馈").click();
  await a.getByRole("dialog",{name:"反馈"}).getByLabel("操作").waitFor();
  await a.keyboard.press("Escape");
  a.once("dialog",d=>d.accept());
  await button(a,"投降").click();
  await a.getByRole("status").filter({hasText:"投降"}).waitFor();
  await a.goto(origin + "/replays#match=" + id + "&step=2&event=1");
  await button(a.locator(".hra-history"),"反馈").click();
  const replay = a.getByRole("dialog",{name:"反馈"});
  await replay.getByLabel("操作").waitFor();
  assert.match(await replay.locator("select option:checked").last().innerText(),/^2\.1/);
  await replay.getByLabel("预期结果").fill("回放预期");
  await replay.getByLabel("实际结果").fill("回放实际");
  await button(replay,"提交反馈").click();
  await replay.getByText(/工单号/).waitFor();
  console.log("Player replay report selected event 2.1");
  const admin = await client(1366);
  await admin.addInitScript(()=>sessionStorage.setItem("hra:preview-user","rival"));
  await admin.goto(origin + "/admin");
  await admin.locator('[autocomplete="username"]').fill("archive-test");
  await admin.locator('input[type=password]').fill(password);
  await button(admin,"登录后台").click();
  await admin.locator("main a[href='/admin/matches/archive']").first().click();
  await admin.locator('input[name="matchId"]').first().fill(id);
  await button(admin,"查询").click();
  await button(admin,"查看回放").waitFor();
  await admin.getByRole("button").filter({hasText:receipts[0]}).click();
  await admin.getByLabel("回放进度").waitFor();
  assert.equal(await admin.getByLabel("回放进度").inputValue(),"1");
  await admin.getByRole("button").filter({hasText:receipts[2]}).click();
  await admin.locator('input[type=range][value="2"]').waitFor();
  await admin.getByLabel("定位操作").selectOption("3");
  assert.equal(await admin.getByLabel("回放进度").inputValue(), "3");
  const desk = admin.getByRole("region", { name:"反馈工单" });
  assert.equal(await desk.locator("article").count(),2);
  const main = desk.locator("article").filter({has:admin.getByRole("button").filter({hasText:receipts[2]})});
  const child = desk.locator("article").filter({hasText:receipts[0]});
  async function change(row,action,value,label) {
    await row.getByText("处理工单").click();
    await row.getByLabel("工单操作").selectOption(action);
    await row.locator("input[name=value]").fill(value);
    await button(row,"保存处理").click();
    await row.locator("b").filter({hasText:label}).waitFor();
  }
  await change(main,"assign","QA","处理中");
  await change(child,"merge",receipts[2],"已合并");
  await change(main,"fix","f123456","待复测");
  await change(main,"pass","已验证修复","已结案");
  await button(replay,"关闭").click();
  await a.goto(origin + "/replays");
  await b.goto(origin + "/battle");
  for (const [page,own,other] of [[a,receipts[2],receipts[0]],[b,receipts[0],receipts[2]]]) {
    await page.locator("[data-site-feedback]").click();
    const mine = page.getByRole("dialog",{name:"反馈"});
    await button(mine,"我的反馈").click();
    await mine.getByText("已验证修复").waitFor();
    const text = await mine.innerText();
    assert.ok(text.includes(own) && !text.includes(other) && !text.includes("f123456"));
    assert.equal(text.includes("已合并"),page === b);
  }
  console.log("Both reporters see the shared public result under only their own ID");
  const original = structuredClone(await fixture.storeV2.loadReplay(id));
  const copies = fixture.storeV2.issues.reads.filter(r => r.copy).length;
  const frames = [];
  admin.on("websocket", ws => {
    if (!ws.url().endsWith("/ws/")) return;
    ws.on("framereceived", ({payload}) => {
      const {type, revision, matchId} = JSON.parse(String(payload));
      if (type === "SANDBOX_CREATED_V2" || type === "COMMAND_ACCEPTED_V2") frames.push({type,revision,matchId});
    });
  });
  await button(main,"沙盒复现").click();
  await button(admin,"不调度").waitFor();
  assert.equal(fixture.storeV2.issues.reads.filter(r => r.copy).length, copies+1);
  assert.deepEqual(fixture.storeV2.issues.reads.at(-1).copy,{issueId:receipts[2],step:2,event:1});
  await button(admin,"不调度").click();
  await button(admin,"GM 面板").click();
  assert.equal(await button(admin,"案例").count(),0);
  await button(admin,"重试争议操作").click();
  await button(admin,"不调度").waitFor();
  assert.deepEqual(frames.map(f=>[f.type,f.revision]),[["SANDBOX_CREATED_V2",1],["COMMAND_ACCEPTED_V2",2],["SANDBOX_CREATED_V2",3]]);
  assert.ok(frames.every(f=>f.matchId !== id && f.matchId === frames[0].matchId));
  assert.deepEqual(await fixture.storeV2.loadReplay(id), original);
  fixture.storeV2.matches.delete(id);
  await admin.reload();
  await admin.getByText(/对局尚未归档或录像已过保留期/).waitFor();
  assert.equal(await button(admin,"GM 面板").count(),0);
  assert.equal(fixture.storeV2.issues.reads.filter(r => r.copy).length, copies+1);
  console.log("Audited private copy restored before action 2, retried without mutating archive");
  assert.deepEqual(errors,[]);
  console.log("Admin reviewed the two distinct reported actions in the same match");
} finally {
  await browser?.close();
  await fixture.close();
}
