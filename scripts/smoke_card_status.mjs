import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { battlePage, openBrowser } from "./battle_browser.mjs";
import { createGameV2, projectBattleViewV2, projectObserverBattleViewV2 } from "@hero-rush/game-core";

const read = name => JSON.parse(readFileSync(new URL("../public/"+name+".json",import.meta.url),"utf8"));
const deck = {mainDeck:read("precon_sd03").cards, rushDeck:Array(9).fill("SD03-019-U")};
const state = structuredClone(createGameV2({matchId:"badges",seed:"status",cardDefinitions:read("cards").cards,
  players:[{...deck,name:"A"},{...deck,name:"B"}]}));
const actor = state.activePlayer;
Object.assign(state,{status:"playing",flow:{kind:"ACTION",actor},decision:null});
const side = state.players[actor], foe = state.players[1-actor];
side.deck.push(...side.hand.splice(0));
function place(zone,no){
  const ix = side.deck.findIndex(id => state.cards[id].cardNo==="SD03-"+no);
  assert.ok(ix>=0);
  const [id] = side.deck.splice(ix,1);
  zone.push(id);
  return id;
}
const hero = place(side.field.vanguard,"006");
const base = place(side.baseCards,"014");
const blocked = place(side.field.rear,"002");
const other = foe.deck.pop();
foe.field.flankLeft.push(other);
state.cards[other].printedKeywords=["assault","airRaid"];
const second = foe.deck.pop();
foe.field.flankRight.push(second);
state.cards[second].printedKeywords=["quickAttack","onslaught"];
const covered = place(side.baseCovered,"006");
place(side.hand,"001");
const clean = projectBattleViewV2(state,actor,"test");
state.cards[blocked].printedKeywords=["intercept","unique"];
state.usage.suppressedCardIds=[blocked];
state.usage.attackBlockedCardIds.push(blocked);
state.usage.movementBlockedCardIds.push(blocked);
state.usage.extraAttacks=[base];
state.usage.lossBonuses=[{targetCardId:base,amount:1000}];
state.usage.summonPaymentBlockedCardIds.push(base);
state.usage.activationCredits=[hero+":test"];
state.keywordGrants.push({id:"g1",keyword:"combo",targetCardId:hero,sourceCardId:blocked,duration:"turn"});
state.modifiers.push({id:"mod",type:"power",value:500,sourceCardId:covered,targetCardId:hero,duration:"turn"},
  {id:"rng",type:"range",value:-1,sourceCardId:other,targetCardId:hero,duration:"turn"});
const view = projectBattleViewV2(state,actor,"test");
const observer = projectObserverBattleViewV2(state,"public","test");
const browser = await openBrowser();
try {
 for(const locale of ["zh","en","th"]) for(const short of [false,true]){
  const {page,errors,context} = await battlePage(browser,locale);
  await page.evaluate(value=>localStorage.setItem("hero-rush:battle-compact-cards",String(value)),short);
  await page.reload();
  await page.waitForFunction(()=>window.show);
  const tile = id=>page.locator('article button[data-card-instance="'+id+'"]');
  const show = async(v,watch=false)=>page.evaluate(async ([view,watch])=>{
    const board=watch?(await import("/src/features/battle/presentation/spectatorBoard.ts")).spectatorBoard(view):view;
    window.show(board,"test",watch,[],watch);
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
  },[v,watch]);
  await show(view);
  for (const [width,height] of [[1680,1050],[390,844],[844,390]]){
    await page.setViewportSize({width,height});
    await page.locator(width===1680?'[data-ui-contract$="match-controls"]':'[data-ui-contract$="mobile-controls"]').waitFor();
    await tile(hero).locator('[data-keyword=combo][data-state=gained]').waitFor();
    assert.equal(await tile(hero).getAttribute("data-short"),short||width<1024?"true":null);
    for(const kind of ["up","down","extra"]) assert.equal(await tile(hero).locator('[data-mark="'+kind+'"]').count(),1);
    assert.equal(await tile(base).locator("[data-state=inactive]").count(),1);
    assert.match(await tile(blocked).getAttribute("title"), /已失去|lost|สูญเสีย/);
    assert.equal(await tile(blocked).locator("[data-state=printed][data-keyword=unique]").count(),1);
    assert.equal(await tile(blocked).locator("[data-state=disabled]").innerText(),locale==="zh"?"拦截":"B");
    assert.equal(await tile(hero).locator("[data-keyword=combo]").innerText(),locale==="zh"?"+连击":"+DA");
    assert.equal(await tile(base).locator("[data-keyword=counter]").innerText(),locale==="zh"?"应对":"C");
    for(const [id, names] of [[other,["A","AS"]],[second,["QA","O"]],[blocked,["U","B"]]]) {
      if (locale!=="zh") assert.deepEqual(await tile(id).locator("[data-keyword]").allTextContents(),names);
    }
    assert.ok((await tile(hero).getAttribute("aria-label")).includes({zh:"连击",en:"DOUBLE ATTACK",th:"โจมตีสองครั้ง"}[locale]));
    assert.equal(await page.locator('[data-hand-edge] .hra-card-status, [data-card-id="'+covered+'"] .hra-card-status').count(),0);
    assert.equal(await tile(hero).locator(".hra-card-status").evaluate(el=>getComputedStyle(el).pointerEvents),"none");
    const issues = await page.locator(".hra-card-status").evaluateAll(nodes=>nodes.flatMap(el=>{
      const box=el.getBoundingClientRect();
      const list=[...el.querySelectorAll(".hra-card-marks > span,.hra-card-words > b")];
      const obstacles=[...el.parentElement.querySelectorAll(":scope > .font-mono, .hr-compact-card__name"),...el.parentElement.parentElement.parentElement.querySelectorAll(".hra-power-button svg")];
      return list.flatMap((item,i)=>{
        const b=item.getBoundingClientRect();
        const overlap=[...obstacles,...list.slice(i+1)].some(node=>{
          const r=node.getBoundingClientRect();
          return Math.min(b.right,r.right)-Math.max(b.left,r.left)>1 && Math.min(b.bottom,r.bottom)-Math.max(b.top,r.top)>1;
        });
        return b.left<box.left-1||b.right>box.right+1||b.top<box.top-1||b.bottom>box.bottom+1||overlap
          ? [item.outerHTML.slice(0,75)] : [];
      });
    }));
    assert.deepEqual(issues,[],[locale,short,width,...issues].join(" "));
    if (process.env.HRA_STATUS_IMAGE && width===1680) {
      await page.waitForTimeout(350);
      await page.locator('article[data-perspective=self]').screenshot({path:".tmp/status-"+locale+"-"+short+".png"});
    }
    if(width===1680) {
      await tile(hero).hover();
      await page.locator(".hra-stat-history").filter({hasText:{zh:"连击",en:"DOUBLE ATTACK",th:"โจมตีสองครั้ง"}[locale]}).waitFor();
    }
  }
  await show(observer,true);
  await tile(hero).locator("[data-mark=up]").waitFor();
  assert.equal(await page.locator(".hra-power-button").count(),0);
  assert.ok(!JSON.stringify(observer).includes(covered));
  await show(clean);
  assert.equal(await tile(hero).locator("[data-mark],[data-state=gained]").count(),0);
  assert.deepEqual(await page.evaluate(()=>window.commands),[]);
  assert.deepEqual(errors,[]);
  await context.close();
  console.log("Card status passed",locale,short);
 }
}finally{await browser.close()}
