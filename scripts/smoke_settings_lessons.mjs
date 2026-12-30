import assert from "node:assert/strict";
import {openBrowser} from "./battle_browser.mjs";
import {openSettings} from "./browser/settings.mjs";

const browser = await openBrowser();
const origin = "http://127.0.0.1:5177";
const errors = [];
const ids = ["opening","deploy","call","move","attach","layout","response","breach"];
try {
  const p = await browser.newPage({locale:"zh-CN", serviceWorkers:"block", viewport:{width:1366,height:860}});
  p.setDefaultTimeout(10000);
  p.on("pageerror",error=>errors.push(error.message));
  await p.addInitScript(()=>sessionStorage.setItem("hra:preview-user","guest"));
  await p.addLocatorHandler(p.locator("dialog.hra-login-award[open]"), d=>d.locator("button").first().click());
  await p.goto(origin+"/help");
  const dot = p.locator(".hra-gear-dot");
  const gear = p.locator("[data-settings-toggle]");
  const panel = p.locator(".hra-quick-panel");
  const options = p.locator(".hra-lesson-list button");
  const link = p.locator(".hra-lesson-focus a");
  const back = p.getByRole("link",{name:"返回教学",exact:true});
  const lobbyVisits = [];
  p.on("framenavigated", f=>{if (new URL(f.url()).pathname === "/battle") lobbyVisits.push(f.url());});
  await dot.waitFor();
  await openSettings(p);
  assert.equal(await panel.locator("[data-notifications]").count(),0);
  await panel.locator("button[aria-haspopup=dialog]").click();
  await p.locator(".hra-news-dialog[open]").waitFor();
  await p.keyboard.press("Escape");
  await dot.waitFor({state:"detached"});
  for (const [locale,width,title] of [["th",320,"สอนเล่น"],["en",390,"Tutorial"],["zh",1366,"教学"]]) {
    await p.setViewportSize({width,height:800});
    await openSettings(p);
    await panel.locator("select").selectOption(locale);
    await p.keyboard.press("Escape");
    await p.locator(".hra-guide-head h1").filter({hasText:title}).waitFor();
    assert.equal(await gear.getAttribute("aria-expanded"),"false");
    assert.equal(await options.count(),ids.length);
    for (const [i,id] of ids.entries()) {
      await options.nth(i).click();
      assert.equal(await link.getAttribute("href"),"/battle/sandbox?lesson="+id);
      assert.ok((await options.nth(i).innerText()).includes(await p.locator(".hra-lesson-focus h3").innerText()));
      const previews = p.locator(".hra-step-tabs button");
      const zone = p.locator(".hra-demo-zones button");
      const count = [2,2,2,2,3,3,7,5][i];
      assert.equal(await previews.count(),count);
      await previews.last().click();
      assert.equal(await previews.last().getAttribute("aria-pressed"),"true");
      await previews.first().click();
      for(let j=0;j<count;j++) {
        assert.equal(await previews.nth(j).getAttribute("aria-pressed"),"true");
        await zone.click();
      }
      assert.equal(await zone.count(),0);
      await p.locator(".hra-demo-board>div+div button").click();
      assert.equal(await previews.first().getAttribute("aria-pressed"),"true");
      assert.ok(await p.locator(".hra-teaching").evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    }
    const phase = p.locator(".hra-phase-example");
    const picks = phase.locator(".hra-example-controls button");
    for(const [i,moves] of [[0],[0],[1,0],[0,2,1,3],[0,1,0,0],[1,4]].entries()) {
      await p.locator(".hra-turn button").nth(i).click();
      if(i===3)assert.ok(await picks.last().isDisabled());
      for(const [j,action] of moves.entries()){
        await picks.nth(action).click();
        assert.equal(await phase.locator("output").getAttribute("data-complete"),String(j===moves.length-1));
      }
      await phase.locator(".hra-lesson-actions button").first().click();
      assert.equal(await phase.locator("output").getAttribute("data-complete"),"false");
    }
    const card = p.locator(".hra-card-map");
    const fields = p.locator(".hra-guide-basics .hra-example-controls").first();
    const notes = new Set();
    for (const button of await card.locator("button").all()){
      await button.click();
      assert.equal(await fields.locator("[aria-pressed=true]").innerText(),await button.getAttribute("aria-label"));
      notes.add(await p.locator(".hra-guide-basics p[aria-live]").innerText());
    }
    assert.equal(notes.size,5);
    await card.locator('img[data-face-language="'+(locale==="zh"?"zh":"en")+'"]').waitFor();
    const positions = p.locator(".hra-guide-diagram").nth(1).locator(".hra-example-controls").locator("button");
    await positions.first().click();
    for(const [i,n] of [1,3,4].entries()){
      await p.locator(".hra-range-choice button").nth(i).click();
      assert.equal(await p.locator(".hra-mini-field [data-reachable=true]").count(),n);
    }
    await positions.last().click();
    await p.locator(".hra-mini-field button").last().click();
    assert.ok((await p.locator(".hra-guide-basics output").first().innerText()).includes("5"));
    assert.equal(await p.locator(".hra-mini-field [data-reachable=true]").count(),1);
    const duel = p.locator(".hra-guide-diagram").filter({has:p.locator(".hra-duel-result")});
    const abilities = duel.locator(".hra-example-controls").last().locator("button");
    const result = duel.locator(".hra-duel-result p");
    const tie = await result.innerText();
    await abilities.first().click();
    assert.notEqual(await result.innerText(),tie);
    await duel.locator("button").first().click();
    for(const i of [1,2]){
      await abilities.nth(i).click();
      assert.equal(await duel.locator("[data-scored=true]").count(),7+i);
    }
    await duel.locator("button").nth(2).click();
    assert.equal(await duel.locator("[data-scored=true]").count(),7);
    await duel.locator("button").nth(3).click();
    assert.equal(await duel.locator("[data-scored=true]").count(),9);
    await duel.locator("button").nth(1).click();
    for(const button of await abilities.all())await button.click();
    assert.equal(await result.innerText(),tie);
    assert.ok(await p.locator(".hra-teaching").evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  }
  await link.click();
  await p.locator("[data-preview-login=preview]").click();
  await back.waitFor();
  assert.equal(p.url(),origin+"/battle/sandbox?lesson=breach");
  await p.getByText("破绽决胜 ·",{exact:false}).first().waitFor();
  await back.click();
  await openSettings(p);
  await panel.locator('a[href="/rewards"]').waitFor();
  await panel.locator("[data-notifications] b").waitFor();
  assert.equal(await dot.count(),1);
  await panel.locator("button[aria-haspopup=dialog]").click();
  await p.locator(".hra-news-dialog[open]").waitFor();
  await p.keyboard.press("Escape");
  await openSettings(p);
  assert.equal(await panel.locator(".hra-log-dot").count(),0);
  assert.equal(await dot.count(),1);
  await panel.locator("[data-notifications]").click();
  await panel.locator('a[href="/chat"]').waitFor();
  await p.keyboard.press("Escape");
  const hit = name => p.getByRole("button",{name}).first().click();
  const solve = async id=>{
    const step = i=>p.locator('[data-exercise="'+id+'"][data-step="'+i+'"]').first().waitFor({timeout:4500});
    await step(1);
    if (id==="opening") {
      await p.locator(".hra-opening-cards button[aria-pressed]").first().click();
      await step(2);
      await hit(/^调度 1/);
    } else if(id==="attach"){
      await hit(/发动效果 ·/);
      await step(2);
      await hit(/^发动效果$/);
      await step(3);
      await hit(/确认目标/);
    } else if(id==="response" || id==="breach"){
      await hit(/保持阵型/);
      await step(2);
      await hit(/火力投放/);
      await step(3);
      await hit(/先锋区 · 破绽目标/);
      await step(4);
      await hit(/跳过应对/);
      await step(5);
      if(id==="response"){
        await hit(/发动效果 ·/);
        await step(6);
        await hit(/^发动效果$/);
        await step(7);
        await hit(/确认目标/);
      } else {
        await hit(/跳过应对/);
        await p.locator('.hra-result-sheet').waitFor();
      }
    } else {
      await hit(/火力投放/);
      await step(2);
      if(id==="deploy") await hit(/^基地部署$/);
      else await hit(/先锋区 · 合法落点/);
      if(id==="layout") { await step(3); await hit(/确认阵型/); }
    }
    await p.locator("button").filter({hasText:/✓\s*重试本题/}).first().waitFor();
  };
  for(const [i,id] of ids.entries()){
    await options.nth(i).click();
    const label = await p.locator(".hra-lesson-focus h3").innerText();
    await link.click();
    await p.waitForURL(origin+"/battle/sandbox?lesson="+id);
    await p.getByRole("button",{name:"重试本题"}).first().waitFor();
    try {
      await solve(id);
      if (id==="deploy") {
        await p.locator('[data-exercise="deploy"] a').click();
        await p.locator('[data-exercise="call"][data-step="1"]').waitFor();
        await p.getByRole("combobox",{name:"切换练习"}).selectOption("deploy");
        await p.locator('[data-exercise="deploy"][data-step="1"]').waitFor();
        await back.click();
      } else if (id === "breach") await p.locator('.hra-result-sheet a[href="/help#breach"]').click();
      else await back.click();
      await options.nth(i).locator("span").waitFor();
      assert.equal(await options.nth(i).getAttribute("aria-pressed"),"true");
    } catch (error) {
      throw Error(id+" "+error.message.slice(0,220)+" "+(await p.locator("body").innerText()).slice(-230));
    }
    console.log(id,label,"solved");
  }
  assert.equal(await p.locator(".hra-lessons small").innerText(),"8 / 8");
  await p.locator('.hra-guide-head a[href="/battle/sandbox?lesson=guided"]').click();
  await p.locator('[data-ui-contract="hero-rush-v2-practice-guide"]').waitFor();
  assert.deepEqual(lobbyVisits,[]);
  assert.deepEqual(errors,[]);
  console.log("PASS gear, shared unread marker, sign-in return, 3 locales, range, 8 exercises and guided match");
} finally { await browser.close(); }
