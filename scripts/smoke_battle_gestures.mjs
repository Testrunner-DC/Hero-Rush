import assert from "node:assert/strict";
import { fixture } from "./browser/boardPosition.mjs";
import { battlePage, openBrowser } from "./battle_browser.mjs";

const browser = await openBrowser();
const { view, actor, id, front, rear, summon, enemy } = fixture();
const paid = { ...view, legalActions: [{ ...summon, requiresPayment: true, destinations: ["vanguard","base"] }] };
const payment = { ...view, revision: view.revision + 1, legalActions: [], availableActions: ["ANSWER_DECISION","CANCEL_SUMMON_PAYMENT"],
  decisionCards: [{ ...view.players[actor].field.vanguard[0], paymentValue: 4 }],
  pendingDecision: { id:"pay", actor, kind:"SUMMON_PAYMENT", min:1, max:1, requiredLevel:4, choices:[front],
    continuation:{kind:"RESUME_SUMMON_PAYMENT",cardId:id} } };
const next = { ...payment, revision: view.revision + 2, pendingDecision: { id:"dest", actor, kind:"SUMMON_DESTINATION",
  min:1, max:1, choices:["zone:vanguard"], continuation:{kind:"RESUME_SUMMON_DESTINATION",cardId:id} } };
const adjust = { ...view, flow:{kind:"BATTLE_ADJUST",actor}, legalActions:[], availableActions:["SUBMIT_BATTLE_LAYOUT"] };
const point = async el => {
  const box = await el.boundingBox();
  assert.ok(box, String(el));
  return { x: Math.round(box.x+box.width/2), y: Math.round(box.y+box.height/2) };
};
try {
  for (const mobile of [false,true]) {
    const { context, page, errors } = await battlePage(browser, "en", mobile);
    const show = (v, busy=false) => page.evaluate(async ([v,busy]) => {
      window.show(v,"gestures",busy);
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    },[v,busy]);
    const card = id => page.locator('main button[data-card-id="'+id+'"]');
    const slot = zone => page.locator('main [data-perspective=self] [data-zone="'+zone+'"]');
    const button = name => page.getByRole("button",{name,exact:true});
    const expectSent = async (...commands) => assert.deepEqual(await page.evaluate(() => window.commands.splice(0)),commands);
    const cdp = mobile && await context.newCDPSession(page);
    const touch = (type,p) => cdp.send("Input.dispatchTouchEvent",{type,touchPoints:p?[p]:[]});
    const drag = async (from,to,abort=false) => {
      const a = await point(from), b = await point(to);
      if (mobile) {
        await touch("touchStart",a);
        await touch("touchMove",{ x:a.x, y:a.y-23 });
        await touch("touchMove",b);
        await touch(abort?"touchCancel":"touchEnd");
      } else {
        await page.mouse.move(a.x,a.y);
        await page.mouse.down();
        await page.mouse.move(b.x,b.y,{steps:6});
        if (abort) await page.keyboard.press("Escape");
        await page.mouse.up();
      }
      assert.equal(await page.locator(".hra-lift, main[data-drag-card]").count(),0);
    };
    await show(view);
    await card(id).waitFor();
    if (mobile) {
      await touch("touchStart",await point(card(id)));
      await page.locator('[data-ui-contract$=floating-card-detail]').waitFor();
      await touch("touchEnd");
      await page.keyboard.press("Escape");
      await expectSent();
    }
    await drag(card(id),slot("flankRight"),true);
    await expectSent();
    await drag(card(id),slot("flankRight"));
    await expectSent({type:"SUMMON_CHARACTER",cardId:id,destination:"flankRight"});
    await show({...view, revision:17});
    await card(id).click();
    await button("Call").click();
    await page.getByText("Choose a highlighted position", {exact:true}).waitFor();
    await page.locator('[data-ui-contract$=base-destination-hit-layer]').click();
    await expectSent({type:"SUMMON_CHARACTER",cardId:id,destination:"base"});
    await show({...paid,revision:18,legalActions:[...paid.legalActions,{type:"DEPLOY_BASE",cardId:id}]});
    await card(id).click();
    await page.locator('[data-ui-contract$=base-destination-hit-layer]').click();
    await expectSent();
    await button("Call to base").click();
    await expectSent({type:"SUMMON_CHARACTER",cardId:id});
    await show({ ...view,revision:20,legalActions:[{type:"MOVE_BATTLE_BASE",cardId:front,from:"vanguard",destinations:["base"]}] });
    await drag(card(front),slot("base"));
    await expectSent({type:"MOVE_BATTLE_BASE",cardId:front,from:"vanguard",destination:"base"});
    await show(adjust);
    await drag(card(front),card(rear));
    assert.equal(await slot("rear").locator('[data-card-id="'+front+'"]').count(),1);
    await button("Reset").click();
    await button("Keep formation").waitFor();
    await drag(card(front),slot("flankLeft"));
    await button("Confirm formation").click();
    await expectSent({type:"SUBMIT_BATTLE_LAYOUT",layout:{vanguard:null,rear,flankLeft:front,flankRight:null}});
    await show(paid);
    await drag(card(id),slot("vanguard"));
    await expectSent({type:"SUMMON_CHARACTER",cardId:id});
    await show(payment);
    await drag(card(front),page.locator("[data-payment-tray]"));
    await button("Confirm retreat").click();
    await expectSent({type:"ANSWER_DECISION",decisionId:"pay",cardIds:[front]});
    await show(next,true);
    await expectSent();
    await show(next);
    await show(next);
    await expectSent({type:"ANSWER_DECISION",decisionId:"dest",cardIds:["zone:vanguard"]});
    await show(paid);
    await card(id).click();
    await card(front).click();
    await expectSent({type:"SUMMON_CHARACTER",cardId:id});
    await show(payment);
    assert.equal(await card(front).getAttribute("data-exact-cost"),"true");
    await card(front).click();
    await page.keyboard.press("Space");
    await expectSent({type:"ANSWER_DECISION",decisionId:"pay",cardIds:[front]});
    await show(next);
    await expectSent({type:"ANSWER_DECISION",decisionId:"dest",cardIds:["zone:vanguard"]});
    await show(paid);
    await drag(card(id),slot("vanguard"));
    await show(payment);
    await page.keyboard.press("Space");
    await expectSent({type:"SUMMON_CHARACTER",cardId:id});
    await card(front).click();
    assert.equal(await button("Confirm retreat").locator("kbd").isVisible(),!mobile);
    await page.keyboard.press("Space");
    await show({...next,pendingDecision:{...next.pendingDecision,choices:["zone:base"]}});
    await expectSent({type:"ANSWER_DECISION",decisionId:"pay",cardIds:[front]});
    const target = {kind:"character",cardId:enemy};
    const attack = {...view,revision:5,flow:{kind:"BATTLE_ATTACK",actor,zone:"vanguard",attackerId:front},
      availableActions:["DECLARE_ATTACK"],legalActions:[{type:"DECLARE_ATTACK",attackerId:front,targets:[target]}]};
    await show(attack);
    await card(enemy).click();
    await expectSent();
    await card(front).click();
    await card(enemy).click();
    await expectSent({type:"DECLARE_ATTACK",attackerId:front,target});
    await drag(card(front),card(enemy));
    await expectSent({type:"DECLARE_ATTACK",attackerId:front,target});
    const flankView = structuredClone(attack);
    flankView.revision = 25;
    flankView.players[actor].field.flankLeft = flankView.players[actor].field.vanguard.splice(0);
    flankView.players[actor].field.flankLeft[0].effectiveRange = 6;
    flankView.flow = {kind:"BATTLE_FLANK_CHOICE",actor,choices:["flankLeft","flankRight"]};
    flankView.availableActions = ["CHOOSE_FLANK_ATTACKER"];
    flankView.legalActions = [];
    await show(flankView);
    await drag(card(front),card(enemy));
    await expectSent({type:"CHOOSE_FLANK_ATTACKER",zone:"flankLeft"});
    await show({...flankView, revision: 27, flow:{kind:"BATTLE_ATTACK",actor,zone:"flankLeft",attackerId:front},
      availableActions:attack.availableActions, legalActions:attack.legalActions});
    await expectSent({type:"DECLARE_ATTACK",attackerId:front,target});
    await show({...flankView,revision:28});
    await card(front).click();
    await expectSent({type:"CHOOSE_FLANK_ATTACKER",zone:"flankLeft"});
    await show({...flankView, revision: 30, flow:{kind:"BATTLE_ATTACK",actor,zone:"flankLeft",attackerId:front},
      availableActions:attack.availableActions, legalActions:attack.legalActions});
    await card(enemy).click();
    await expectSent({type:"DECLARE_ATTACK",attackerId:front,target});
    await show({...view,revision:6,availableActions:["ANSWER_DECISION"],pendingDecision:{
      id:"aim",actor,kind:"EFFECT_TARGETS",min:1,max:1,choices:[enemy],prompt:"Target",
      continuation:{kind:"RESUME_EFFECT_TARGETS",activationFlow:"action",sourceCardId:front,effectId:"flash-arrow"}}});
    await drag(card(front),card(enemy));
    await button("Confirm targets").click();
    await expectSent({type:"ANSWER_DECISION",decisionId:"aim",cardIds:[enemy]});
    if (!mobile) {
      await show(paid);
      await card(id).click();
      const a=await point(card(id)), b=await point(button("Call"));
      await button("Call").click();
      await show(payment);
      await card(front).click();
      const c=await point(card(front)), d=await point(button("Confirm retreat"));
      const dist=(p,q)=>Math.hypot(p.x-q.x,p.y-q.y);
      const travel=dist(a,b)+dist(b,c)+dist(c,d);
      assert.ok(travel < 1232, String(travel));
      console.log("Paid call path",Math.round(travel),"px");
    }
    assert.deepEqual(errors,[]);
    console.log(mobile?"Touch":"Mouse","drag, cancellation, formation, payment, destination, attacks and effects passed");
    await context.close();
  }
} finally { await browser.close(); }
