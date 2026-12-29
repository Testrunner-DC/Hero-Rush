import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createGameV2, projectBattleViewV2 } from "@hero-rush/game-core";
import { battlePage, openBrowser } from "./battle_browser.mjs";

const data = name => JSON.parse(readFileSync(new URL("../public/" + name + ".json", import.meta.url), "utf8"));
const deck = { mainDeck: data("precon_sd03").cards, rushDeck: Array(9).fill("SD03-019-U") };
const game = structuredClone(createGameV2({ matchId:"record", seed:"record", cardDefinitions:data("cards").cards,
  players:[{...deck,name:"A"},{...deck,name:"B"}] }));
for (const p of game.players) p.field.vanguard.push(p.deck.pop());
Object.assign(game,{status:"playing",turnNumber:2,activePlayer:0,flow:{kind:"ACTION",actor:0},decision:null});
const view = projectBattleViewV2(game,0,"record");
const {instanceId:attackerId,definitionId} = view.players[0].field.vanguard[0];
const targetId = view.players[1].field.vanguard[0].instanceId;
const events = [
  ...Array.from({length:74},(_,i)=>({type:"TURN_CARDS_DRAWN",actor:1,count:i%3+1})),
  {type:"TURN_ENDED",actor:1,nextActor:0,turnNumber:2},
  {type:"ATTACK_DECLARED",actor:0,attackerId,target:{kind:"character",cardId:targetId}},
  {type:"PRIORITY_PASSED",actor:1,scope:"battle"},
  {type:"CARD_VALUE_CHANGED",targetCardId:targetId,valueType:"power",delta:-500},
  {type:"CHARACTER_BATTLE_RESOLVED",attackerId,targetId,winnerCardId:attackerId,tied:false},
];
const browser = await openBrowser();
try {
  for (const mobile of [false,true]) {
    const {context,page,errors} = await battlePage(browser,"zh",mobile);
    await page.evaluate(([view,rows])=>{
      window.appendRecord = (...extra) => {
        rows = rows.concat(extra).slice(-80);
        window.show({...view,revision:rows.length},"log",false,rows);
      };
      window.appendRecord();
    },[view,events]);
    const open = () => page.getByRole("button",{name:"对局记录",exact:true}).click();
    if(mobile) await open();
    const log = page.locator(".hra-feed");
    const rows = log.locator("li[data-entry]");
    await rows.last().waitFor();
    assert.equal(await rows.count(),24);
    assert.equal(await log.locator("h3").count(),2);
    assert.ok(await log.evaluate(el=>el.scrollHeight-el.clientHeight-el.scrollTop<2));
    assert.match(await rows.last().innerText(),/攻击.*\n.*赢得/s);
    assert.doesNotMatch(await rows.last().innerText(),/500/);
    await rows.last().locator("summary").click();
    assert.match(await rows.last().innerText(),/500/);
    await log.evaluate(el=>el.scrollTop=10);
    await page.waitForFunction(()=>document.querySelectorAll(".hra-feed li").length===72);
    const anchor = () => log.evaluate(el=>{
      const row = [...el.children].find(c=>c.offsetTop+c.offsetHeight>el.scrollTop);
      return [row.dataset.entry,row.offsetTop-el.scrollTop];
    });
    const previous = await anchor();
    if(mobile) await page.locator(".hra-match-log button").first().click();
    await page.evaluate(()=>window.appendRecord({type:"TURN_CARDS_DRAWN",actor:0,count:2},{type:"TURN_CARDS_DRAWN",actor:0,count:1}));
    if(mobile) await open();
    await page.locator(".hra-record-latest").waitFor();
    assert.deepEqual(await anchor(),previous);
    await page.locator(".hra-record-latest").click();
    await page.waitForFunction(()=>document.querySelectorAll(".hra-feed li").length===24);
    assert.equal(await log.locator("details[open]").count(),1);
    assert.match(await rows.last().innerText(),/抽取 1/);
    await log.locator("li").filter({hasText:"赢得"}).locator("button").first().click();
    const panel = mobile ? "floating-card-detail" : "card-inspector";
    await page.locator('[data-ui-contract$="'+panel+'"] [data-full-card="'+definitionId+'"]').waitFor();
    assert.deepEqual(await page.evaluate(()=>window.commands),[]);
    assert.deepEqual(errors,[]);
    await context.close();
  }
  console.log("Record window, combat grouping, reading position and card inspection passed on desktop and mobile");
} finally {
  await browser.close();
}
