// Exercise the real SDK and UI against isolated account and socket fixtures.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
const [pw = process.env.PLAYWRIGHT_PATH, executablePath = process.env.CHROME_PATH] = process.argv.slice(2);
const { chromium } = createRequire(import.meta.url)(pw ? resolve(pw) : "playwright");
const origin = "http://127.0.0.1:5177", api = "https://fixture.example.org";
const browser = await chromium.launch({ headless: true, executablePath });
try {
  const ctx = await browser.newContext({ locale: "en-US", serviceWorkers: "block" });
  ctx.setDefaultTimeout(8000);
  const page = await ctx.newPage();
  const user = { id: "test-user", email: "fixture@users.hero-rush.local", user_metadata: { nickname: "Fixture" } };
  let imports = 0, logins = 0, logouts = 0;
  const errors = [], hellos = [];
  page.on("pageerror", error => errors.push(error.message));
  await ctx.routeWebSocket(url => url.origin !== "ws://127.0.0.1:5177" || url.pathname === "/ws/", ws => {
    ws.onMessage(raw => {
      const message = JSON.parse(raw.toString());
      if (message.type === "HELLO_V2") hellos.push(message.accessToken);
    });
  });
  await ctx.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin === origin) {
      if (url.pathname === "/src/transport/supabase/config.ts") {
        return route.fulfill({ contentType: "text/javascript", body: `
          export const configuredUrl = "${api}", configuredAnonKey = "fixture-key";
          export const isSupabaseConfigured = true, previewSession = false, sessionKey = "sb-fixture-auth-token";
        ` });
      }
      if (url.pathname === "/src/transport/supabase/client.ts") imports++;
      return route.continue();
    }
    if (url.origin !== api) return route.abort();
    const headers = { "access-control-allow-origin": origin, "access-control-allow-headers": "*" };
    if (route.request().method() === "OPTIONS") return route.fulfill({ headers, status: 204 });
    if (url.pathname === "/auth/v1/token") {
      logins++;
      return route.fulfill({ headers, json: { user, access_token: "fixture-token", refresh_token: "fixture-refresh",
        expires_in: 3600, token_type: "bearer" } });
    }
    if (url.pathname === "/auth/v1/logout") {
      logouts++;
      return route.fulfill({ headers, status: 204 });
    }
    if (url.pathname === "/auth/v1/user") return route.fulfill({ headers, json: user });
    if (url.pathname === "/rest/v1/users") return route.fulfill({ headers, json: { nickname: "Fixture" } });
    return route.fulfill({ headers, json: [] });
  });
  async function enterLobby(token) {
    const count = hellos.length;
    await page.locator('.hra-welcome a[href="/battle"]').first().click();
    if (!token) {
      await page.getByRole("dialog",{name:"Account"}).waitFor();
      assert.equal(await page.locator(".hra-lobby").count(),0);
      await page.getByRole("button",{name:/New here/}).click();
      const form=page.locator("dialog[open] form");
      await form.locator("input[type=text]").first().fill("Reader01");
      for(const path of ["/terms","/privacy"]){
        const popup=page.waitForEvent("popup");
        await form.locator('a[href="'+path+'"]').click();
        const doc=await popup;
        await doc.locator(".hra-policy h1").waitFor();
        await doc.close();
        assert.equal(await form.locator("input[type=text]").first().inputValue(),"Reader01");
      }
      assert.equal(hellos.length,count);
      await page.keyboard.press("Escape");
      await page.locator(".hra-welcome").waitFor();
      return;
    }
    await page.locator(".hra-lobby").waitFor();
    for (let i = 0; i < 100 && hellos.length === count; i++) await new Promise(resolve => setTimeout(resolve, 50));
    assert.deepEqual(hellos.slice(count), [token]);
    await page.locator('.hra-mast nav a[href="/battle"][aria-current="page"]').waitFor();
    await page.locator('.hra-mast > a[href="/"]').click();
  }
  await page.goto(origin);
  await enterLobby(undefined);
  await page.locator("[data-login]").click();
  await page.locator("form input[type=text]").fill("Fixture");
  await page.locator("form input[type=password]").fill("fixture-only");
  assert.equal(imports, 0);
  await page.locator("form button[type=submit]").click();
  const menu = page.getByRole("button", { name: "Account menu" });
  await menu.waitFor();
  assert.equal(imports, 1);
  await enterLobby("fixture-token");
  await menu.waitFor();
  await page.reload();
  await menu.waitFor();
  assert.match(await menu.innerText(), /Fixture/);
  await enterLobby("fixture-token");
  await menu.click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.locator("[data-login]").waitFor();
  await enterLobby(undefined);
  assert.deepEqual([logins, logouts], [1, 1]);
  assert.deepEqual(errors, []);
  console.log("Guest, login, restored session and sign-out sent the expected lobby identities.");
} finally {
  await browser.close();
}
