#!/usr/bin/env node
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createGameV2, projectBattleViewV2 } from "../packages/game-core/dist/index.js";
import { battlePage, openBrowser } from "./battle_browser.mjs";

function fixture() {
  const data = name => JSON.parse(readFileSync(new URL("../public/" + name + ".json", import.meta.url), "utf8"));
  const deck = { mainDeck: data("precon_sd03").cards, rushDeck: Array(9).fill("SD03-019-U") };
  const game = structuredClone(createGameV2({ matchId: "overlay", seed: "overlay", cardDefinitions: data("cards").cards,
    players: [{ ...deck, name: "A" }, { ...deck, name: "B" }] }));
  const actor = game.activePlayer;
  const opening = projectBattleViewV2(game, actor, "test");
  const side = game.players[actor];
  const enemy = game.players[1 - actor];
  side.field.vanguard.push(side.deck.pop());
  side.field.rear.push(side.deck.pop());
  side.retreat.push(side.deck.pop());
  enemy.field.vanguard.push(enemy.deck.pop());
  const id = side.hand[0];
  Object.assign(game, { status: "playing", decision: null, flow: { kind: "ACTION", actor } });
  const view = structuredClone(projectBattleViewV2(game, actor, "test"));
  const summon = { type: "SUMMON_CHARACTER", cardId: id, destinations: ["base", "flankRight"] };
  const deploy = { type: "DEPLOY_BASE", cardId: id };
  view.legalActions = [summon, deploy];
  return { actor, opening, view, id, summon, deploy, front: side.field.vanguard[0],
    rear: side.field.rear[0], enemy: enemy.field.vanguard[0] };
}

const browser = await openBrowser();
try {
  const { page, errors } = await battlePage(browser, "en");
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
  assert.deepEqual(await commands(), [{ type: "SUBMIT_MULLIGAN", cardIds: [id] }]);
  await show(view);
  assert.equal(await ui("battlefield").locator("article [data-zone]:not([data-zone=base])").count(), 8);
  assert.equal(await ui("vertical-phase-rail").locator('[aria-current="step"]').count(), 1);
  assert.equal(await ui("action-info-lane").locator("[data-counter]").count(), 2);
  assert.equal(await self.getAttribute("data-seat"), String(actor));
  for (const perspective of ["self", "opponent"]) {
    const board = page.locator('[data-perspective="' + perspective + '"]');
    const y = async zone => (await board.locator('[data-zone="' + zone + '"]').boundingBox()).y;
    assert.equal(await y("rear") > await y("vanguard"), perspective === "self");
    assert.equal(await y("flankLeft"), await y("flankRight"));
  }

  await card(id).hover();
  await ui("floating-card-detail").locator('[data-full-card="' + view.players[actor].hand[0].definitionId + '"]').waitFor();
  assert.equal(await ui("floating-card-detail").locator(".hra-print-detail").count(), 0);
  await card(id).click();
  const base = ui("base-destination-hit-layer");
  await base.click();
  const dialog = page.getByRole("dialog", { name: "Choose base action" });
  await dialog.waitFor();
  await page.keyboard.press("Shift+Tab");
  assert.ok(await button("Cancel").evaluate(el => el === document.activeElement));
  await page.keyboard.press("Tab");
  assert.ok(await button("Minimize").evaluate(el => el === document.activeElement));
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
  // the projected hint. A paid call must not preselect a destination.
  await show({ ...view, matchId: "payment", legalActions: [{ ...summon, requiresPayment: true }] });
  await card(id).click();
  assert.equal(await base.count(), 0);
  await button("Call").click();
  assert.deepEqual(await commands(), [{ type: "SUMMON_CHARACTER", cardId: id }]);
  await show(view);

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
  await show(response, true);
  await button("Pass").click();
  assert.deepEqual(await commands(), []);
  await show(response);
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
  await card(front).click();
  await card(rear).click();
  await self.locator('[data-zone="rear"] button[data-card-id="' + front + '"]').waitFor();
  await card(front).click();
  await self.locator('[data-zone="flankRight"] button').click();
  assert.deepEqual(await commands(), []);
  await show(adjust, true);
  assert.ok(await ui("confirm-layout").isDisabled());
  await show(adjust);
  await ui("confirm-layout").click();
  assert.deepEqual(await commands(), [{ type: "SUBMIT_BATTLE_LAYOUT",
    layout: { vanguard: rear, rear: null, flankLeft: null, flankRight: front } }]);
  console.log("Occupied and empty field swaps produced one exact command");
  const combat = { attacker: { seat: actor, cardId: front, power: 3500, range: 2 },
    target: { kind: "character", seat: 1 - actor, cardId: enemy, power: 2000 },
    priorityPlayer: 1 - actor, distance: 1, consecutivePasses: 0 };
  const fighting = { ...adjust, revision: 3, combat, availableActions: [],
    flow: { kind: "BATTLE_RESPONSE", actor, priority: 1 - actor } };
  await show(fighting);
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

  const result = structuredClone(view);
  Object.assign(result, { status: "finished", winner: actor, legalActions: [], availableActions: [], revision: 4 });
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
