#!/usr/bin/env node
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createGameV2, projectBattleViewV2 } from "../packages/game-core/dist/index.js";
import { battlePage, openBrowser } from "./battle_browser.mjs";

const data = name => JSON.parse(readFileSync(new URL("../public/" + name + ".json", import.meta.url), "utf8"));
const deck = { mainDeck: data("precon_sd03").cards, rushDeck: Array(9).fill("SD03-019-U") };
const game = structuredClone(createGameV2({ matchId: "effect-history", seed: "effects", cardDefinitions: data("cards").cards,
  players: [{ ...deck, name: "A" }, { ...deck, name: "B" }] }));
const actor = game.activePlayer;
Object.assign(game, { status: "playing", decision: null, flow: { kind: "ACTION", actor } });
for (const player of game.players) player.field.vanguard.push(player.deck.pop());
const view = structuredClone(projectBattleViewV2(game, actor, "test"));
const source = view.players[actor].field.vanguard[0];
const target = view.players[1 - actor].field.vanguard[0];
target.effectivePower = target.power - 1000;
const event = { type: "EFFECT_PRESENTED", activation: "trigger", actor, effectId: "flash-arrow",
  definitionId: source.definitionId, sourceCardId: source.instanceId, effectLabel: "闪光箭" };
const value = { type: "CARD_VALUE_CHANGED", targetCardId: target.instanceId, sourceCardId: source.instanceId,
  valueType: "power", delta: -1000 };

const browser = await openBrowser();
try {
  for (const [locale, mobile] of [["zh", false], ["th", true], ["en", true]]) {
    const { page, context, errors } = await battlePage(browser, locale, mobile);
    const show = async (v, events = []) => page.evaluate(async ([v, events]) => {
      window.show(v, "board", false, events);
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    }, [v, events]);
    await show(view);
    await page.evaluate(() => {
      window.samples=[];
      const start = AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start = function(...args){
        start.apply(this,args);
        if(!this.loop) window.samples.push(args[1]);
      };
    });
    // Let the compact board attach its gesture listeners before unlocking audio.
    await page.locator(mobile ? '[data-ui-contract$=mobile-controls]' : '[data-ui-contract$=match-controls]').waitFor();
    await page.keyboard.press("ArrowRight");
    await page.waitForFunction(() => performance.getEntriesByType("resource").some(r=>r.name.includes("/arena.wav")));
    await page.waitForTimeout(250);
    const board = page.locator('[data-ui-contract$="battlefield"]');
    const banner = page.locator('[data-ui-contract$="effect-presentation"]');
    const original = await board.boundingBox();
    const manual = [{...event,activation:"action"}];
    await show({...view,revision:view.revision+1},manual);
    assert.equal(await banner.count(),0);
    assert.equal(await page.locator('[data-arena-cue="effect"],.hra-playback').count(),0);
    await page.waitForFunction(()=>window.samples.includes(4.72));
    await show({...view,revision:view.revision+2},[{...event,activation:"response"}]);
    assert.equal(await banner.count(),0);
    await page.waitForFunction(()=>window.samples.includes(7.19));
    await page.waitForTimeout(370);
    const opposing = {...event,activation:"action",actor:1-actor,sourceCardId:target.instanceId,definitionId:target.definitionId};
    await show({...view,revision:view.revision+3},[opposing]);
    await banner.waitFor();
    await show({...view,revision:view.revision+4});
    await banner.waitFor({state:"detached"});
    await page.waitForTimeout(370);
    await show({ ...view, revision: view.revision + 5 }, [event, value, event, event, event, event, event]);
    await banner.waitFor();
    await page.locator(".hra-playback .hra-cast").evaluate(el =>
      Promise.allSettled(el.getAnimations({subtree:true}).filter(a=>a instanceof Animation && !(a instanceof CSSAnimation)).map(a=>a.finished)));
    await page.waitForFunction(()=>window.samples.includes(.59));
    const bounds = await banner.boundingBox();
    assert(bounds.x >= 0 && bounds.x + bounds.width <= page.viewportSize().width + 1);
    assert.equal(await banner.evaluate(el => getComputedStyle(el).pointerEvents), "none");
    assert.match(await banner.innerText(), /-1000/);
    assert.match(await banner.innerText(), /› 5/);
    assert.deepEqual(await board.boundingBox(), original);
    if (!mobile) {
      await page.locator('button[data-card-id="' + target.instanceId + '"]').hover();
      await page.locator(".hra-stat-history").waitFor();
      assert.match(await page.locator(".hra-stat-history").innerText(), /-1000/);
    }
    const pendingDecision = { id: "one", kind: "EFFECT_TARGETS", prompt: "", actor, min: 1, max: 1,
      choices: [target.instanceId], continuation: { kind: "RESUME_EFFECT_TARGETS", sourceCardId: source.instanceId,
        effectId: event.effectId, activationFlow: "battle_response" } };
    await show({ ...view, revision: view.revision + 6, pendingDecision, availableActions: ["ANSWER_DECISION"] });
    await page.locator('.hra-fx-history[data-waiting="true"]').waitFor();
    await show({ ...view, revision: view.revision + 7 });
    await banner.waitFor({ state: "detached" });
    const after = structuredClone(view);
    const side = after.players[actor];
    side.deckCount-=3;
    side.retreat.push({...source,instanceId:"mill-1"},{...source,instanceId:"mill-2"});
    side.hand.push({...target,instanceId:"fresh"});
    side.handCount++;
    after.revision=view.revision+8;
    await page.evaluate(() => {
      window.discards=[];
      const animate=Element.prototype.animate;
      Element.prototype.animate=function(frames,options){
        if(this.matches('.hra-flight[data-landing=discard]'))
          window.discards.push({ delay:options.delay, path:frames[0].translate });
        return animate.call(this,frames,options);
      };
    });
    await show(after,[{type:"CARDS_DISCARDED",cardIds:["mill-1","mill-2"]},{type:"TURN_CARDS_DRAWN",actor,count:1}]);
    const discards=await page.evaluate(()=>window.discards);
    assert.deepEqual(discards.map(d=>d.delay),[0,105]);
    assert.ok(discards.every(d=>d.path!=="0px 0px"));
    await show({...view,revision:after.revision+1});
    const limit=structuredClone(view);
    limit.revision=after.revision+2;
    const discarded=limit.players[actor].hand.pop();
    limit.players[actor].retreat.push(discarded);
    await show(limit,[{type:"CARDS_DISCARDED_TO_LIMIT",actor,cardIds:[discarded.instanceId]}]);
    assert.equal(await page.evaluate(()=>window.discards.length),3);
    const gain = structuredClone(limit);
    gain.revision++;
    gain.players[actor].rushDeckCount -= 2;
    gain.players[actor].timeline.push(...[1,2].map(n => ({...source,definitionId:"SD03-019-U",instanceId:"rush-"+n})));
    await show(gain);
    assert.equal(await page.locator('[data-rush-travel=gain]').count(),2);
    assert.equal(await page.locator('[data-timeline-shift=gain]').textContent(),"+2");
    await page.waitForSelector("[data-timeline-shift]",{state:"detached",timeout:2000});
    await show({...limit,revision:gain.revision+1});
    assert.equal(await page.locator('[data-rush-travel=loss]').count(),2);
    assert.equal(await page.locator('[data-timeline-shift=loss]').textContent(),"−2");
    await page.waitForSelector("[data-timeline-shift]",{state:"detached",timeout:2000});
    assert.equal(await page.locator("[data-rush-travel]").count(),0);
    const sacrifice = { ...event, effectId:"noble-sacrifice", definitionId:"SD03-015-R",
      activation:"trigger", confirmed:true, actor };
    await show({...limit,revision:gain.revision+2},[sacrifice]);
    await page.waitForTimeout(120);
    assert.equal(await page.locator('[data-arena-cue="effect"],.hra-playback').count(),0);
    await show({...limit,revision:gain.revision+3},[{...sacrifice,actor:1-actor}]);
    await banner.waitFor();
    assert.deepEqual(errors, []);
    assert.deepEqual(await page.evaluate(() => window.commands), []);
    await context.close();
    console.log(locale, "effect history, nonblocking placement and decisions passed");
  }
} finally {
  await browser.close();
}
