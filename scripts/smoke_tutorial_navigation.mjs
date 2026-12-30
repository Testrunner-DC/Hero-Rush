import assert from "node:assert/strict";
import { openBrowser } from "./battle_browser.mjs";

const browser = await openBrowser();
const origin = "http://127.0.0.1:5177";
try {
  const page = await browser.newPage({locale:"zh-CN", serviceWorkers:"block"});
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on("pageerror", e=>errors.push(e.message));
  await page.addInitScript(()=>sessionStorage.setItem("hra:preview-user","rival"));
  await page.addLocatorHandler(page.locator("dialog.hra-login-award[open]"), d=>d.locator("button").first().click());
  for (const [route,width,height] of [["battle",1605,907],["tournaments",375,812]]) {
    await page.setViewportSize({width,height});
    await page.goto(origin+"/"+route);
    await page.locator(".hra-lobby-cover .hra-duel").waitFor();
    // A hard navigation to /help would discard the other route's stylesheet.
    await page.locator('.hra-mast a[href="/help"]').click();
    const result=page.locator(".hra-duel-result");
    await result.waitFor({state:"attached"});
    const boxes = await result.evaluate(el=>{
      const rect=node=>node.getBoundingClientRect().toJSON();
      return {comparison:rect(el.parentElement),lesson:rect(document.querySelector(".hra-course")),
        basics:rect(document.querySelector(".hra-guide-basics"))};
    });
    const {comparison,lesson,basics}=boxes;
    console.log(route,width,"practice ends",lesson.bottom,"comparison starts",comparison.top);
    assert.ok(comparison.top>=lesson.bottom && comparison.bottom<=basics.bottom+1 &&
      comparison.left>=basics.left-1 && comparison.right<=basics.right+1,"Comparison outside its tutorial section");
    const step=page.locator(".hra-lesson-list button").nth(1);
    await step.click();
    await page.locator('.hra-lesson-focus a[href$="lesson=deploy"]').waitFor();
    const duel=page.locator(".hra-guide-diagram").filter({has:result});
    await duel.getByRole("button",{name:"破绽",exact:true}).click();
    await duel.getByRole("button",{name:"猛袭",exact:true}).click();
    assert.equal(await result.locator("[data-scored=true]").count(),9);
    assert.ok(await page.locator(".hra-teaching").evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    console.log(route,width,"deployment lesson and 9/9 example accessible");
  }
  assert.deepEqual(errors,[]);
} finally {await browser.close();}
