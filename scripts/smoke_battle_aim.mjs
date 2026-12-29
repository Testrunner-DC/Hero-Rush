#!/usr/bin/env node
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createGameV2, projectBattleViewV2 } from "../packages/game-core/dist/index.js";
import { battlePage, openBrowser } from "./battle_browser.mjs";

function position() {
  const data = name => JSON.parse(readFileSync(new URL("../public/" + name + ".json", import.meta.url), "utf8"));
  const deck = { mainDeck: data("precon_sd03").cards, rushDeck: Array(9).fill("SD03-019-U") };
  const game = structuredClone(createGameV2({ matchId: "aim", seed: "aim", cardDefinitions: data("cards").cards,
    players: [{ ...deck, name: "A" }, { ...deck, name: "B" }] }));
  const actor = game.activePlayer;
  for (const player of game.players) player.field.vanguard.push(player.deck.pop());
  Object.assign(game, { status: "playing", decision: null, flow: { kind: "BATTLE_ADJUST", actor } });
  const view = structuredClone(projectBattleViewV2(game, actor, "aim"));
  const unit = view.players[actor].field.vanguard[0];
  Object.assign(unit, { effectivePower: 3500, effectiveRange: 2, keywords: ["onslaught", "airRaid", "assault"] });
  const enemy = view.players[1 - actor].field.vanguard[0];
  enemy.effectivePower = 3000;
  const source = unit.instanceId;
  const target = enemy.instanceId;
  const attack = { ...view, revision: 2, flow: { kind: "BATTLE_ATTACK", actor, zone: "vanguard", attackerId: source },
    legalActions: [{ type: "DECLARE_ATTACK", attackerId: source, targets: [
      { kind: "character", cardId: target }, { kind: "breach", zone: "vanguard" },
    ] }], availableActions: ["DECLARE_ATTACK", "PASS_ATTACK_OPPORTUNITY"] };
  const effect = { ...attack, revision: 3, availableActions: ["ANSWER_DECISION"], pendingDecision: {
    id: "selection", actor, kind: "EFFECT_TARGETS", min: 1, max: 1, choices: [target], prompt: "Target",
    continuation: { kind: "RESUME_EFFECT_TARGETS", activationFlow: "action", sourceCardId: source, effectId: "one" },
  }};
  return { view, attack, effect, source, target };
}

const browser = await openBrowser();
try {
  for (const mobile of [false, true]) {
    const { context, page, errors } = await battlePage(browser, "en", mobile);
    const show = v => page.evaluate(v => {
      window.show(v, "aim");
      return new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    }, v);
    const { view, attack, effect, source, target } = position();
    const unit = page.locator(`article [data-card-instance="${source}"]`);
    const enemy = page.locator(`article [data-card-instance="${target}"]`);
    const cue = page.locator(".hra-aim-readout");
    const aboveDivider = async selector => {
      const layer = page.locator(selector);
      assert.ok(await layer.evaluate(el => {
        const divider = document.querySelector('.hra-phase-strip, [data-ui-contract$="battle-divider"]');
        return Number(getComputedStyle(el).zIndex) > Number(getComputedStyle(divider).zIndex)
          && getComputedStyle(el).pointerEvents === "none";
      }), selector + " should cross the phase rail without taking clicks");
    };
    await show(view);
    await unit.click();
    await page.waitForFunction(() => document.querySelectorAll("[data-in-range]").length === 3);
    await page.locator('[data-perspective="self"] [data-zone="flankLeft"] button').hover();
    await page.waitForFunction(() => document.querySelectorAll("[data-in-range]").length === 1);
    await show(attack);
    const from = await unit.boundingBox(), to = await enemy.boundingBox();
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 5 });
    await page.locator("[data-drag-card] [data-aim=attack] path[marker-end]").waitFor();
    await cue.waitFor();
    await page.mouse.move(2, 2);
    await page.mouse.up();
    await cue.waitFor({ state: "hidden" });
    await enemy.hover();
    await cue.waitFor();
    await enemy.evaluate(el => Promise.allSettled(el.getAnimations().filter(a => a instanceof CSSTransition).map(a => a.finished)));
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.match(await cue.textContent(), /3500.*3000.*Assault.*\+2/);
    const endpoint = await page.locator("[data-aim=attack] circle").first().evaluate((point, id) => {
      const { x, y, width, height } = document.querySelector('article [data-card-instance="' + id + '"]').getBoundingClientRect();
      const end = point.getBoundingClientRect();
      return Math.hypot(end.x + end.width / 2 - x - width / 2, end.y + end.height / 2 - y - height / 2);
    }, target);
    assert.ok(endpoint < 2, "Arrow missed its target by " + endpoint);
    await page.locator('[data-perspective="opponent"] [data-breach-hit]').focus();
    await page.waitForFunction(() => document.querySelector(".hra-aim-readout")?.textContent.includes("Air strike"));
    await show(effect);
    await enemy.focus();
    await page.locator("[data-aim=effect] path[marker-end]").waitFor();
    await aboveDivider(".hra-aim");
    assert.equal(await cue.count(), 0);
    await show({ ...effect, availableActions: [] });
    assert.equal(await page.locator("[data-aim]").count(), 0);
    const actor = view.viewer, other = 1 - actor;
    const response = { ...attack, revision: 4, legalActions: [], availableActions: [],
      flow: { kind: "BATTLE_RESPONSE", actor, priority: other }, combat: {
        attacker: { seat: actor, cardId: source, zone: "vanguard", power: 3500, range: 2 },
        target: { kind: "character", seat: other, cardId: target, zone: "vanguard", power: 3000 },
        distance: 1, priorityPlayer: other, consecutivePasses: 0,
      } };
    await show(response);
    await aboveDivider('[data-ui-contract$="combat-presentation"]');
    const score = page.locator(".hra-combat-score");
    assert.equal(await page.locator('[data-ui-contract$="match-controls"] .hra-combat-score').count(),0);
    if (!mobile) assert.equal(await page.locator(".hra-phase-strip .hra-combat-score").count(),1);
    else assert.equal(await page.locator(".hra-match-bar + .hra-combat-score").count(),1);
    assert.match(await score.textContent(), /ATK forecast.*Assault.*\+2/);
    response.combat.target.power = 4500;
    await show({ ...response, revision: 5 });
    assert.match(await score.textContent(), /ATK forecast.*Loss/);
    assert.doesNotMatch(await score.textContent(), /Rush/);
    assert.ok(await score.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    response.combat.target = { kind: "breach", seat: other, zone: "vanguard" };
    await show({ ...response, revision: 6 });
    assert.match(await score.textContent(), /Air strike.*\+2/);
    const arc = page.locator('[data-ui-contract$="accurate-attack-line"] path[marker-end]');
    assert.ok(await arc.evaluate((path, id) => {
      const rect = document.querySelector('article [data-card-instance="' + id + '"]').getBoundingClientRect();
      const end = path.getPointAtLength(path.getTotalLength()).matrixTransform(path.getScreenCTM());
      return end.x >= rect.right;
    }, target));
    assert.deepEqual(await page.evaluate(() => window.commands), []);
    assert.deepEqual(errors, []);
    await context.close();
  }
  console.log("Aim, projected range, battle numbers, effect priority and endpoints passed");
} finally {
  await browser.close();
}
