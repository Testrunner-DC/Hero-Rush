import assert from "node:assert/strict";
import { openBrowser } from "./battle_browser.mjs";

const origin = "http://127.0.0.1:5177";
const browser = await openBrowser();
try {
  for (const [locale, width, theme, terms, privacy] of [
    ["zh", 1366, "light", "服务条款", "隐私政策"],
    ["zh", 375, "dark", "服务条款", "隐私政策"],
    ["en", 390, "light", "Terms of Service", "Privacy Policy"],
    ["th", 320, "dark", "ข้อกำหนดการใช้บริการ", "นโยบายความเป็นส่วนตัว"]
  ]) {
    const page = await browser.newPage({viewport:{width,height:800},serviceWorkers:"block"});
    page.setDefaultTimeout(8000);
    const errors=[];
    page.on("pageerror",error=>errors.push(error.message));
    await page.route("**/*",route=>new URL(route.request().url()).origin===origin ? route.continue() : route.abort());
    await page.addInitScript(([lang,mode])=>{
      sessionStorage.setItem("hra:preview-user","guest");
      localStorage.setItem("hero-rush:locale", lang);
      localStorage.setItem("hero-rush:theme", mode);
    },[locale,theme]);
    await page.goto(origin);
    await page.locator("[data-login]").waitFor();
    const footer=page.locator(".hra-site-footer");
    await footer.scrollIntoViewIfNeeded();
    assert.match(await footer.innerText(),/MARVEL/);
    if(process.env.HRA_POLICY_SHOTS) await footer.screenshot({path:".tmp/footer-"+width+".png"});
    assert.equal(await footer.locator("[data-site-support],.hra-support").count(),0);
    await footer.locator("[data-site-changes]").click();
    await page.locator(".hra-news-dialog[open] article").first().waitFor();
    await page.keyboard.press("Escape");
    await page.locator("[data-settings-toggle]").click();
    await page.locator(".hra-quick-panel").waitFor();
    assert.equal(await page.locator(".hra-log-dot").count(),0);
    await page.locator(".hra-quick-panel button[aria-haspopup=dialog]").click();
    await page.locator(".hra-news-dialog[open]").waitFor();
    await page.keyboard.press("Escape");
    for (const [path,title] of [["/terms",terms],["/privacy",privacy]]) {
      await footer.locator('a[href="'+path+'"]').click();
      await page.waitForURL(origin+path);
      const doc=page.locator(".hra-policy");
      await doc.locator("h1").waitFor();
      assert.equal(await footer.count(),0);
      assert.equal(await doc.locator("h1").innerText(),title);
      assert.equal(await doc.locator(".hra-policy-body section").count(),7);
      if(path==="/privacy") assert.match(await doc.innerText(),/Supabase/);
      assert.ok(await doc.evaluate(el=>el.scrollWidth<=el.clientWidth+1 && el.scrollTop===0));
      const contact=doc.locator('a[href$="#feedback"]');
      await contact.scrollIntoViewIfNeeded();
      const position=await doc.evaluate(el=>el.scrollTop);
      await contact.click();
      await page.locator("dialog[open] textarea").waitFor();
      assert.equal(page.url(),origin+path+"#feedback");
      await page.keyboard.press("Escape");
      await page.waitForURL(origin+path);
      assert.equal(await doc.evaluate(el=>el.scrollTop),position);
      await page.reload();
      await doc.locator("h1").waitFor();
      assert.equal(await page.locator("dialog[open]").count(),0);
      if(process.env.HRA_POLICY_SHOTS && path==="/privacy") await page.screenshot({path:".tmp/privacy-"+width+".png"});
      await page.goto(origin);
      await footer.waitFor();
    }
    await page.locator("[data-site-feedback]").click();
    await page.locator("dialog[open] textarea").waitFor();
    await page.keyboard.press("Escape");
    assert.deepEqual(errors,[]);
    console.log(locale,width,theme,"guest policies, feedback, changelog and shared read status OK");
    await page.close();
  }
} finally { await browser.close(); }
