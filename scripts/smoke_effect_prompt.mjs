import assert from "node:assert/strict";
import { fixture } from "./browser/boardPosition.mjs";
import { battlePage, openBrowser } from "./battle_browser.mjs";

const browser = await openBrowser();
try {
  for (const [locale, width, height] of [["zh",1680,1050],["en",390,844],["th",667,350],["th",1024,610],["zh",320,568]]) {
    const mobile = width < 1024;
    const { context, page, errors } = await battlePage(browser,locale,mobile);
    await page.setViewportSize({ width, height });
    const { view, actor, front, rear, enemy } = fixture();
    await page.emulateMedia({reducedMotion:width === 320 ? "reduce" : "no-preference"});
    await page.evaluate(() => {
      window.moves = [];
      const animate = Element.prototype.animate;
      Element.prototype.animate = function (frames, timing) {
        if (this.matches(".hra-cast,.hra-cast-copy,.hra-cast-actions"))
          window.moves.push([this.className, frames[0].translate, timing.delay ?? 0]);
        return animate.call(this,frames,timing);
      };
    });
    const show = async v => page.evaluate(async model => {
      window.show(model,"prompt");
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    }, v);
    const commands = () => page.evaluate(() => window.commands.splice(0));
    const tap = async el => mobile ? el.tap() : el.click();
    const ability = {type:"ACTIVATE_EFFECT", sourceCardId:front, effectIds:["flash-arrow","base-discovery"]};
    const own = { ...view, availableActions:["ACTIVATE_EFFECT"], legalActions:[ability] };
    const icon = page.locator(".hra-power-button");
    const cast = page.locator(".hra-cast");
    const confirm = cast.locator("[data-confirm-effect]");
    const decline = cast.locator("[data-decline-effect]");
    const fits = async () => {
      await cast.locator('img[data-face-language="'+(locale==="zh"?"zh":"en")+'"]').waitFor();
      await cast.evaluate(el => Promise.allSettled(el.getAnimations({subtree:true}).map(a=>a.finished)));
      assert.ok(await cast.evaluate(el => {
        const r = el.getBoundingClientRect();
        const edge = Math.max(...Array.from(document.querySelectorAll('[data-ui-contract$=mirrored-field] :is([data-card-id],[data-slot])'),
          t => t.getBoundingClientRect().right));
        const tilted = getComputedStyle(el).rotate !== "none";
        return (innerWidth < 1024 ? !tilted && Math.abs(r.left + r.right - innerWidth) < 2 : tilted && r.left > edge) &&
          [...el.children].every(child => getComputedStyle(child).transform === "none") &&
          r.top>=0 && r.bottom<=innerHeight && r.left>=0 && r.right<=innerWidth &&
          el.querySelector("[data-confirm-effect]").getBoundingClientRect().bottom<=innerHeight;
      }),locale+" panel outside viewport");
      assert.equal(await page.locator(".hra-fx-history, .hra-near").count(),0);
    };
    const hawk = structuredClone(own);
    hawk.players[actor].field.vanguard[0].definitionId = "SD03-006-SR";
    hawk.legalActions = [{...ability,effectIds:["grappling-arrow"]}];
    await show(hawk);
    await icon.waitFor();
    const unit = page.locator('[data-card-id="'+front+'"]');
    await tap(unit);
    assert.equal(await page.locator("[data-ability],.hra-near").count(),0);
    await tap(icon);
    await fits();
    const moves = await page.evaluate(() => window.moves);
    if (width === 320) assert.deepEqual(moves,[]);
    else {
      assert.deepEqual(moves.map(m=>m[0]),["hra-cast","hra-cast-copy","hra-cast-actions"]);
      assert.ok(moves[1][2] > 0 && moves[2][2] > moves[1][2] && moves[0][1] !== "0px 16px");
    }
    const rule = await cast.locator(".hra-cast-rule p").innerText();
    assert.doesNotMatch(rule,/唯一|常驻|起动|Unique|ACTI|พิเศษ/i);
    assert.match(rule,/2/);
    if(locale === "zh") {
      assert.equal(rule,"【战区/回合1次】：舍弃我方卡组顶2张卡。如此做后，我方抽1张卡。");
      assert.equal(await cast.locator(".hra-cast-heading").innerText(),"起动");
    }
    await tap(decline);
    await show({...own,revision:7});
    assert.equal(await icon.count(),1);
    assert.equal(await icon.evaluate(el=>el.closest("[data-attachment-host]").dataset.attachmentHost),front);
    await tap(icon);
    await fits();
    assert.ok(await confirm.isDisabled());
    await tap(decline);
    assert.deepEqual(await commands(),[]);
    await tap(icon);
    await tap(cast.locator(".hra-cast-options button").last());
    await tap(confirm);
    assert.deepEqual(await commands(),[{type:"ACTIVATE_EFFECT",sourceCardId:front,effectId:"base-discovery"}]);
    const response={ ...view, revision:10, flow:{kind:"BATTLE_RESPONSE",priority:actor,actor:1-actor},
      availableActions:["PASS_PRIORITY","ACTIVATE_KEYWORD"],legalActions:[{type:"ACTIVATE_KEYWORD",keyword:"intercept",sourceCardId:rear}] };
    await show(response);
    assert.equal(await page.locator(".hra-space-hint").isVisible(),!mobile);
    await tap(icon);
    await page.keyboard.press("Space");
    assert.deepEqual(await commands(),[]);
    await tap(confirm);
    assert.deepEqual(await commands(),response.legalActions);
    const counter = structuredClone(response);
    const side = counter.players[actor];
    while (side.hand.length < 12) side.hand.push({...side.hand[0],instanceId:"extra-"+side.hand.length});
    side.handCount = side.hand.length;
    const source = side.hand[mobile ? side.hand.length-1 : 0];
    source.definitionId = "SD04-001-UR";
    counter.availableActions = ["PASS_PRIORITY","ACTIVATE_EFFECT"];
    counter.legalActions = [{...ability,sourceCardId:source.instanceId,effectIds:["mischief-attach"]}];
    await show(counter);
    const handPower = page.locator("[data-hand-edge] .hra-power-button");
    assert.equal(await icon.count(),1);
    assert.equal(await handPower.evaluate(el=>el.previousElementSibling.dataset.cardId),source.instanceId);
    await handPower.scrollIntoViewIfNeeded();
    await tap(handPower);
    await fits();
    await tap(confirm);
    assert.deepEqual(await commands(),[{type:"ACTIVATE_EFFECT",sourceCardId:source.instanceId,effectId:"mischief-attach"}]);
    await show({ ...counter, flow:{...counter.flow,priority:1-actor} });
    assert.equal(await icon.count(),0);
    await show({ ...response, flow:{...response.flow,priority:1-actor} });
    assert.equal(await icon.count(),0);
    await show(own);
    await tap(icon);
    await show({ ...view,revision:11 });
    assert.equal(await cast.count(),0);
    const pendingDecision = {id:"offer",kind:"OPTIONAL_EFFECT",actor,choices:["resolve","skip"],min:1,max:1,
      continuation:{kind:"RESUME_OPTIONAL_EFFECT",effect:{sourceCardId:front,effectId:"test"}}};
    const trigger={ ...view,revision:12,legalActions:[],availableActions:["ANSWER_DECISION"],pendingDecision };
    await show(trigger);
    const warning = cast.locator(".hra-no-target");
    assert.equal(await warning.count(),0);
    await show({...trigger,pendingDecision:{...pendingDecision,continuation:{
      ...pendingDecision.continuation, effect:{...pendingDecision.continuation.effect,noLegalTarget:true}
    }}});
    await fits();
    assert.equal(await warning.innerText(),{zh:"无法合法目标",en:"No legal target",th:"ไม่มีเป้าหมายที่เลือกได้"}[locale]);
    await page.keyboard.press("Escape");
    await tap(page.locator(".hra-restore-cast"));
    assert.deepEqual(await commands(),[]);
    await tap(decline);
    assert.deepEqual(await commands(),[{type:"ANSWER_DECISION",decisionId:"offer",cardIds:["skip"]}]);
    await show({...trigger, revision:13,pendingDecision:{...pendingDecision,id:"offer2"}});
    assert.equal(await warning.count(),0);
    await tap(confirm);
    assert.deepEqual(await commands(),[{type:"ANSWER_DECISION",decisionId:"offer2",cardIds:["resolve"]}]);
    await show({...trigger,revision:14,pendingDecision:{...pendingDecision,actor:1-actor}});
    assert.equal(await cast.count(),0);
    assert.equal(await page.locator('[data-card-id="'+enemy+'"] .hra-power-button').count(),0);
    await show({...view,revision:15,flow:{kind:"BATTLE_ADJUST",actor},availableActions:["SUBMIT_BATTLE_LAYOUT"],legalActions:[]});
    assert.equal(await page.locator(".hra-space-hint").isVisible(),!mobile);
    assert.ok(await page.locator(".hra-arrange .hra-commit").isVisible());
    const currentEffects = [{id:"a",sourceCardId:front,effectId:"flash-arrow",optional:true},
      {id:"b",sourceCardId:rear,effectId:"base-discovery"}];
    const order = {...trigger,revision:16,pendingDecision:{id:"order",kind:"ORDER_TRIGGERS",actor,
      min:2,max:2,choices:["a","b"],continuation:{kind:"RESUME_TRIGGER_ORDER",currentEffects}}};
    await show(order);
    const rows = page.locator(".hra-order li");
    const skip = page.locator(".hra-order [data-skip]");
    assert.equal(await skip.count(),1);
    assert.equal(await rows.last().locator("button").count(),3);
    await tap(skip);
    assert.equal(await skip.getAttribute("aria-pressed"),"true");
    await tap(skip);
    assert.equal(await skip.getAttribute("aria-pressed"),"false");
    await tap(skip);
    await tap(rows.first().locator("button").last());
    assert.equal(await rows.last().locator("[data-skip]").getAttribute("aria-pressed"),"true");
    assert.deepEqual(await commands(),[]);
    await tap(confirm);
    assert.deepEqual(await commands(),[{type:"ANSWER_DECISION",decisionId:"order",cardIds:["b","a"],skippedTriggerIds:["a"]}]);
    assert.deepEqual(errors,[]);
    await context.close();
    console.log(locale,width,"ability, branch, intercept, cancellation, priority, optional trigger passed");
  }
} finally { await browser.close(); }
