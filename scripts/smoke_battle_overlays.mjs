#!/usr/bin/env node
import assert from "node:assert/strict";
import { fixture } from "./browser/boardPosition.mjs";
import { battlePage, openBrowser } from "./battle_browser.mjs";

const browser = await openBrowser();
try {
  const { page, errors } = await battlePage(browser, "en");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const { actor, opening, view, id, summon, deploy, front, rear, enemy } = fixture();
  const show = (v, busy = false, events = []) => page.evaluate(async ([v, busy, events]) => {
    window.show(v, "board", busy, events);
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  }, [v, busy, events]);
  const commands = () => page.evaluate(() => window.commands.splice(0));
  const ui = name => page.locator('[data-ui-contract="hero-rush-v2-' + name + '"]');
  const button = name => page.getByRole("button", { name, exact: true });
  const self = page.locator('[data-perspective="self"]');
  const card = id => page.locator('button[data-card-id="' + id + '"]');
  const esc = () => page.keyboard.press("Escape");

  await show(opening);
  const hand = ui("mulligan-six-card-grid").locator("button");
  await hand.first().click();
  assert.equal(await hand.count(), 6);
  await esc();
  await ui("restore-decision").click();
  await button("Replace 1").click();
  assert.deepEqual(await commands(), [{ type:"SUBMIT_MULLIGAN",cardIds:[id] }]);
  await hand.first().focus();
  await page.keyboard.press("Space");
  assert.deepEqual(await commands(), [{ type: "SUBMIT_MULLIGAN", cardIds: [id] }]);
  await show(view);
  assert.equal(await ui("battlefield").locator("article [data-zone]:not([data-zone=base])").count(), 8);
  assert.equal(await ui("phase-strip").locator('[aria-current="step"]').count(), 1);
  assert.equal(await ui("action-info-lane").locator("[data-counter]").count(), 2);
  assert.equal(await self.getAttribute("data-seat"), String(actor));
  for (const perspective of ["self", "opponent"]) {
    const board = page.locator('[data-perspective="' + perspective + '"]');
    const y = async zone => (await board.locator('[data-zone="' + zone + '"]').boundingBox()).y;
    assert.equal(await y("rear") > await y("vanguard"), perspective === "self");
    assert.equal(await y("flankLeft"), await y("flankRight"));
  }

  const inspector = ui("card-inspector");
  await inspector.locator("[data-full-card]").waitFor();
  assert.equal(await ui("match-controls").locator(".hra-feed").count(), 1);
  await card(rear).hover();
  await page.mouse.move(20, 20);
  await inspector.locator('[data-full-card="' + view.players[actor].field.rear[0].definitionId + '"]').waitFor();
  await card(id).hover();
  await ui("card-inspector").locator('[data-full-card="' + view.players[actor].hand[0].definitionId + '"]').waitFor();
  assert.equal(await ui("card-inspector").locator(".hra-print-detail").count(), 0);
  await card(id).click();
  const base = ui("base-destination-hit-layer");
  await base.click();
  const dialog = page.getByRole("region", { name: "Choose base action" });
  await dialog.waitFor();
  assert.equal(await page.getByRole("dialog").count(), 0);
  await button("Cancel").focus();
  await page.keyboard.press("Shift+Tab");
  assert.ok(await button("Deploy face down").evaluate(el => el === document.activeElement));
  await page.keyboard.press("Tab");
  assert.ok(await button("Cancel").evaluate(el => el === document.activeElement));
  await page.keyboard.press("Tab");
  assert.ok(await dialog.evaluate(el => !el.contains(document.activeElement)));
  await esc();
  await ui("restore-decision").click();
  await button("Cancel").click();
  assert.deepEqual(await commands(), []);
  await base.click();
  await show(view, true);
  assert.ok(await button("Call to base").isDisabled());
  await show({ ...view, legalActions: [{ ...summon, destinations: ["flankRight"] }, deploy] });
  await dialog.waitFor({ state: "detached" });
  await base.click();
  assert.deepEqual(await commands(), [deploy]);
  await show(view);
  assert.equal(await dialog.count(), 0);
  await base.click();
  await button("Call to base").click();
  assert.deepEqual(await commands(), [{ type: "SUMMON_CHARACTER", cardId: id, destination: "base" }]);
  await base.click();
  await button("Deploy face down").click();
  assert.deepEqual(await commands(), [deploy]);

  // The identical card changes from direct placement to payment solely via
  // the projected hint. A local reservation never sends the destination before payment.
  await show({ ...view, matchId: "payment", legalActions: [{ ...summon, requiresPayment: true }] });
  await card(id).click();
  await base.click();
  assert.deepEqual(await commands(), [{ type: "SUMMON_CHARACTER", cardId: id }]);
  await show({ ...view, matchId: "payment-button", legalActions: [{ ...summon, requiresPayment: true }] });
  await card(id).click();
  await button("Call").click();
  assert.deepEqual(await commands(), [{ type: "SUMMON_CHARACTER", cardId: id }]);
  await show(view);

  const payment = { ...view, legalActions: [], availableActions: ["ANSWER_DECISION", "CANCEL_SUMMON_PAYMENT"],
    decisionCards: [{...view.players[actor].field.vanguard[0], paymentValue: 4}],
    pendingDecision: { id: "cost", kind: "SUMMON_PAYMENT", requiredLevel: 4, actor, min: 1, max: 1,
      choices: [front], continuation: { kind: "AFTER_SUMMON_PAYMENT", cardId: id } } };
  await show(payment);
  const dock = ui("decision-dock");
  await dock.waitFor();
  assert.equal(await page.getByRole("dialog").count(), 0);
  assert.ok(await button("Confirm retreat").isDisabled());
  await card(front).click();
  await esc();
  await ui("restore-decision").click();
  const desktop = page.viewportSize();
  await page.setViewportSize({ width: 390, height: 844 });
  await ui("mobile-controls").locator('[data-ui-contract$="decision-dock"]').waitFor();
  await button("Confirm retreat").click();
  assert.deepEqual(await commands(), [{type:"ANSWER_DECISION", decisionId:"cost", cardIds:[front]}]);
  await show({...payment, pendingDecision:{...payment.pendingDecision, kind:"DISCARD_TO_LIMIT", choices:[id], id:"limit"}});
  await card(id).click();
  await button("Discard").click();
  assert.deepEqual(await commands(), [{type:"ANSWER_DECISION", decisionId:"limit", cardIds:[id]}]);
  await page.setViewportSize(desktop);
  await show(view);
  await inspector.waitFor();
  const retreat = self.locator('button[aria-label^="View "]:not([aria-label*="/9"])').first();
  await retreat.click();
  await page.getByRole("dialog").waitFor();
  await esc();
  await page.getByRole("dialog").waitFor({ state: "detached" });
  assert.ok(await retreat.evaluate(el => el === document.activeElement));
  await retreat.click();
  await show({ ...view, matchId: "another" });
  assert.equal(await page.getByRole("dialog").count(), 0);
  assert.deepEqual(await commands(), []);
  await show(view);
  await button("End action phase").click();
  assert.deepEqual(await commands(), [{ type: "END_ACTION_PHASE" }]);
  const response = { ...view, legalActions: [], availableActions: ["PASS_PRIORITY"],
    flow: { kind: "TURN_RESPONSE", actor: 1 - actor, priority: actor } };
  const strikeTarget = {kind:"character",cardId:enemy};
  await show({...view, revision:101,flow:{kind:"BATTLE_ATTACK",actor,zone:"vanguard",attackerId:front},
    availableActions:["DECLARE_ATTACK"],legalActions:[{type:"DECLARE_ATTACK",attackerId:front,targets:[strikeTarget]}]});
  await card(front).click();
  await card(enemy).click();
  assert.deepEqual(await commands(),[{type:"DECLARE_ATTACK",attackerId:front,target:strikeTarget}]);
  const moveToBase = { ...view, revision: 104, availableActions: ["ANSWER_DECISION"], legalActions: [],
    pendingDecision: { id:"scarlet-move", actor, kind:"EFFECT_TARGETS", choiceKind:"mixed", min:2, max:2,
      choices:[front, "zone:base"], prompt:"Choose a character and destination",
      continuation:{kind:"RESUME_EFFECT_TARGETS",activationFlow:"action",sourceCardId:rear,effectId:"void-exile-move"} },
    decisionCards: [{ ...view.players[actor].field.vanguard[0], destinationChoices:["zone:base"] }] };
  await show(moveToBase);
  await card(front).click();
  await button("Confirm targets").click();
  assert.deepEqual(await commands(), [{ type:"ANSWER_DECISION", decisionId:"scarlet-move", cardIds:[front,"zone:base"] }]);
  await show({...view, revision:105, activePlayer:1-actor, turnNumber:2, flow:{kind:"ACTION",actor:1-actor}, legalActions:[], availableActions:[]});
  const turnBanner = page.locator('.hra-turn-notice[data-turn="2"]');
  await turnBanner.getByText("Opponent's turn", {exact: true}).waitFor();
  const center = await turnBanner.evaluate(el => {
    const arena = el.closest(".hra-pitch").getBoundingClientRect();
    const banner = el.getBoundingClientRect();
    return Math.hypot(arena.x + arena.width / 2 - banner.x - banner.width / 2, arena.y + arena.height / 2 - banner.y - banner.height / 2);
  });
  assert.ok(center < 15, `Turn banner is ${center}px from the battlefield center`);
  await show({...view, revision:106, activePlayer:actor, turnNumber:3});
  await page.locator('.hra-turn-notice[data-turn="3"]').getByText("Your turn", {exact: true}).waitFor();
  await show({...view, revision:107, turnNumber:3, flow:{kind:"BATTLE_ATTACK",actor,zone:"vanguard",attackerId:front},
    availableActions:["DECLARE_ATTACK"],legalActions:[{type:"DECLARE_ATTACK",attackerId:front,targets:[strikeTarget]}]});
  await card(front).click();
  await card(enemy).click();
  assert.deepEqual(await commands(),[{type:"DECLARE_ATTACK",attackerId:front,target:strikeTarget}]);
  const priority = {...response,revision:102,flow:{kind:"BATTLE_RESPONSE",actor,priority:actor}};
  await show({...priority, flow:{...priority.flow,priority:1-actor}});
  assert.ok(await card(enemy).evaluate(el=>el === document.activeElement));
  await show({...priority,revision:103});
  assert.ok(await card(enemy).evaluate(el=>el === document.activeElement));
  await page.keyboard.press("Space");
  assert.deepEqual(await commands(),[{type:"PASS_PRIORITY"}]);
  await show(response, true);
  await page.keyboard.press("Space");
  assert.ok(await button("Pass").isDisabled());
  await button("Pass").evaluate(el=>el.click());
  assert.deepEqual(await commands(), []);
  await show(response);
  await page.locator("kbd.hra-space-hint").waitFor();
  await page.evaluate(() => document.activeElement.blur());
  await page.keyboard.down("Space");
  await page.keyboard.down("Space");
  await page.keyboard.up("Space");
  assert.deepEqual(await commands(),[{type:"PASS_PRIORITY"}]);
  await page.keyboard.press("Shift+Space");
  await page.evaluate(() => document.body.appendChild(document.createElement("input")).focus());
  await page.keyboard.press("Space");
  await page.evaluate(() => document.activeElement.remove());
  assert.deepEqual(await commands(),[]);
  await button("Pass").click();
  assert.deepEqual(await commands(), [{ type: "PASS_PRIORITY" }]);
  await show({ ...response, flow: { kind: "BATTLE_ATTACK", actor, zone: "vanguard", attackerId: front },
    availableActions: ["PASS_ATTACK_OPPORTUNITY"] });
  await button("Skip attack").click();
  assert.deepEqual(await commands(), [{ type: "PASS_ATTACK_OPPORTUNITY", attackerId: front }]);
  console.log("Mulligan, mirrored board, base permissions, Escape, Tab, cancellation and match switch passed");

  const adjust = { ...view, revision: 2, flow: { kind: "BATTLE_ADJUST", actor }, legalActions: [],
    availableActions: ["SUBMIT_BATTLE_LAYOUT"] };
  await show(adjust);
  await page.keyboard.press("Space");
  assert.deepEqual(await commands(), [{type:"SUBMIT_BATTLE_LAYOUT",
    layout:{vanguard:front,rear,flankLeft:null,flankRight:null}}]);
  await card(front).click();
  await card(rear).click();
  await self.locator('[data-zone="rear"] button[data-card-id="' + front + '"]').waitFor();
  await card(front).click();
  await self.locator('[data-zone="flankRight"] button').click();
  assert.deepEqual(await commands(), []);
  await show(adjust, true);
  assert.ok(await ui("confirm-layout").isDisabled());
  await page.keyboard.press("Space");
  assert.deepEqual(await commands(), []);
  await show(adjust);
  await page.keyboard.press("Space");
  assert.deepEqual(await commands(), [{ type: "SUBMIT_BATTLE_LAYOUT",
    layout: { vanguard: rear, rear: null, flankLeft: null, flankRight: front } }]);
  console.log("Occupied and empty field swaps produced one exact command");
  assert.equal(await page.locator(".hra-match").getAttribute("data-arena-motion"), "on");
  {
    // A buffed hand card must land with its public strength, not its printed value.
    for (const [power,tier] of [[1000,"light"],[6500,"massive"]]) {
      const arrival = structuredClone(adjust);
      arrival.revision++;
      const owner = arrival.players[actor];
      const unit = owner.hand.shift();
      unit.effectivePower = power;
      owner.handCount--;
      owner.field.flankRight.push(unit);
      await show(arrival, false, [{type:"CHARACTER_SUMMONED",actor,cardId:unit.instanceId,destination:"flankRight"}]);
      const impact = await page.evaluate(() => {
        const pulse = document.querySelector('[data-arena-cue="summon"]');
        const flight = document.querySelector(".hra-flight");
        if (!pulse || !flight) return null;
        const css = getComputedStyle(pulse);
        return { flight:flight.dataset.impact, cue:pulse.dataset.impact,
          touch:parseFloat(getComputedStyle(flight).getPropertyValue("--flight-ms"))*.72,
          mark:parseFloat(css.getPropertyValue("--beat"))*.32+parseFloat(css.getPropertyValue("--cue-lag")) };
      });
      assert.equal(impact?.flight, tier);
      assert.equal(impact.cue, tier);
      assert(Math.abs(impact.touch-impact.mark) < 1, JSON.stringify(impact));
      await show(adjust);
    }
    console.log("Light and massive summons matched public power and landing timing");
  }
  const moved = structuredClone(adjust);
  moved.revision++;
  moved.players[actor].baseCards.push(moved.players[actor].field.rear.pop());
  await show(moved, false, [{type:"BATTLE_BASE_MOVED", actor, cardId:rear, from:"rear", destination:"base"}]);
  if (await page.locator(".hra-match").getAttribute("data-arena-motion") === "on") {
    const flight = page.locator(".hra-flight");
    await flight.first().waitFor({state:"attached"});
    assert.equal(await flight.first().evaluate(el => getComputedStyle(el).pointerEvents), "none");
    await flight.first().waitFor({state:"detached"});
  }
  await show(adjust);
  const combat = { attacker: { seat: actor, cardId: front, zone: "vanguard", power: 3500, range: 2 },
    target: { kind: "character", seat: 1 - actor, cardId: enemy, zone: "vanguard", power: 2000 },
    priorityPlayer: 1 - actor, distance: 1, consecutivePasses: 0 };
  const fighting = { ...adjust, revision: 3, combat, availableActions: [],
    flow: { kind: "BATTLE_RESPONSE", actor, priority: 1 - actor } };
  await show(fighting, false, [{type: "ATTACK_DECLARED", actor, attackerId: front, target: {kind:"character",cardId:enemy}}]);
  const motion = await page.locator(".hra-match").getAttribute("data-arena-motion") === "on";
  if (motion) {
    const streak = page.locator('[data-arena-cue=attack] .hra-trail');
    assert.ok(await streak.evaluate(el => el.clientWidth > 20));
    assert.equal(await streak.evaluate(el => el.parentElement.dataset.impact), "medium");
  }
  const arc = ui("accurate-attack-line").locator("path[marker-end]");
  await arc.waitFor();
  assert.match(await arc.getAttribute("d"), / Q /);
  const distances = await arc.evaluate((path, ids) => ids.map((id, index) => {
    const box = document.querySelector('[data-card-instance="' + id + '"]').getBoundingClientRect();
    const point = path.getPointAtLength(index * path.getTotalLength()).matrixTransform(path.getScreenCTM());
    return Math.hypot(box.x + box.width / 2 - point.x, box.y + box.height / 2 - point.y);
  }), [front, enemy]);
  assert.ok(distances.every(d => d < 2), JSON.stringify(distances));
  await show(fighting, false, [{ type: "EFFECT_PRESENTED", actor, sourceCardId: front, activation: "trigger",
    effectLabel: "test", effectId: "test", definitionId: view.players[actor].field.vanguard[0].definitionId }]);
  const banner = ui("effect-presentation");
  await banner.waitFor();
  assert.equal(await banner.evaluate(el => getComputedStyle(el).pointerEvents), "none");

  const cleared = structuredClone(adjust);
  cleared.revision = 4;
  for (const side of cleared.players) side.retreat.push(side.field.vanguard.pop());
  await show(cleared, false, [{ type:"CHARACTER_BATTLE_RESOLVED", attackerId:front, targetId:enemy,
    tied:true, defeatedCardIds:[front,enemy] }]);
  if (motion) {
    const marks = page.locator('[data-arena-cue="hit"]');
    assert.deepEqual((await marks.evaluateAll(nodes => nodes.map(n => n.dataset.side))).sort(), ["opponent","self"]);
    await marks.first().waitFor({state:"detached"});
  }
  const result = structuredClone(view);
  Object.assign(result, { status: "finished", winner: actor, legalActions: [], availableActions: [], revision: 5 });
  result.players[actor].timeline = Array.from({ length: 9 }, (_, i) => ({
    ...result.players[actor].hand[0], instanceId: "rush-" + i, definitionId: "SD03-019-U",
  }));
  await show(result);
  await ui("game-result").getByText(/collected 9 Rush cards/).waitFor();
  await esc();
  await ui("restore-result").waitFor();
  assert.equal(await self.locator("[data-timeline-index]").count(), 9);
  await ui("restore-result").click();
  await ui("game-result").waitFor();
  assert.deepEqual(await commands(), []);
  assert.deepEqual(errors, []);
  console.log("Combat endpoints, nonblocking effect and nine-card result passed");
} finally {
  await browser.close();
}
