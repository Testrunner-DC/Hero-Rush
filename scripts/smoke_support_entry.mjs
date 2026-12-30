import assert from "node:assert/strict";
import { openBrowser } from "./battle_browser.mjs";

const origin = "http://127.0.0.1:5177";
const browser = await openBrowser();
try {
  for (const [locale, width, enabled, afdian, kofi, count] of [
    ["zh", 390, false, "demo", "demo", 0],
    ["en", 390, true, "", "https://example.invalid", 0],
    ["zh", 390, true, "demo", "demo", 2],
    ["th", 320, true, "", "demo", 1],
    ["en", 1280, true, "demo", "../invalid", 1],
  ]) {
    const page = await browser.newPage({viewport:{width,height:740},serviceWorkers:"block"});
    page.setDefaultTimeout(6000);
    const external = [];
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) {
        external.push(url.hostname);
        return route.abort();
      }
      if (url.pathname === "/src/components/support/config.ts") {
        return route.fulfill({contentType:"text/javascript", body:
          "export const supportConfig="+JSON.stringify({enabled,afdian,kofi})});
      }
      return route.continue();
    });
    await page.addInitScript(lang=>{
      sessionStorage.setItem("hra:preview-user","guest");
      localStorage.setItem("hero-rush:locale",lang);
    },locale);
    await page.goto(origin);
    await page.locator(".hra-site-footer").waitFor();
    const entry=page.locator("[data-site-support]");
    assert.equal(await entry.count(),count ? 1 : 0);
    if(count) {
      await entry.click();
      const box=page.locator("dialog.hra-support[open]");
      await box.waitFor();
      assert.ok(await box.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      const links=await box.locator("a").evaluateAll(nodes=>nodes.map(a=>[a.href,a.target,a.rel]));
      assert.equal(links.length,count);
      for(const [url,target,rel] of links) {
        assert.ok(["https://afdian.com/a/demo","https://ko-fi.com/demo"].includes(url));
        assert.equal(target,"_blank");
        assert.equal(rel,"noopener noreferrer");
      }
      await page.keyboard.press("Escape");
      await box.waitFor({state:"hidden"});
      assert.ok(await entry.evaluate(el=>document.activeElement===el));
    }
    assert.deepEqual(external.filter(h=>h==="afdian.com" || h==="ko-fi.com"),[]);
    await page.close();
    console.log(locale,width,"support channels:",count);
  }
} finally {await browser.close();}
