#!/usr/bin/env node
// Render the real local projection, without joining or changing an existing room.
import assert from "node:assert/strict";
import { battlePage, openBrowser } from "./battle_browser.mjs";
import { readFileSync } from "node:fs";
import { createGameV2, instantiateDeckV2, collectTriggeredEffectsV2, prepareEffectResolutionV2,
  executeAuthoritativeCommandV2, projectBattleViewV2, effectiveValueV2 } from "../packages/game-core/dist/index.js";

const data = name => JSON.parse(readFileSync(new URL("../public/" + name + ".json", import.meta.url), "utf8"));
const deck = { mainDeck: data("precon_sd03").cards, rushDeck: Array(9).fill("SD03-019-U") };
const cardDefinitions = data("cards").cards;

function fixture(restricted) {
  let game = structuredClone(createGameV2({ matchId: "witch", seed: "turn5", cardDefinitions,
    players: [{ ...deck, name: "A" }, { ...deck, name: "B" }] }));
  const actor = game.activePlayer;
  Object.assign(game, { status: "playing", flow: { kind: "END_TRIGGER", actor }, decision: null });
  const side = game.players[actor];
  side.deck.push(...side.hand.splice(0));
  const put = (zone, no) => {
    const index = side.deck.findIndex(id => game.cards[id].cardNo === "SD03-" + no);
    assert.ok(index >= 0, no);
    const [id] = side.deck.splice(index, 1);
    zone.push(id);
    return id;
  };
  put(side.baseCards, "018");
  for (const no of ["003", "004", "005"]) put(side.baseCards, no);
  const cost = put(side.retreat, "002");
  const hawk = put(side.field.flankLeft, "006");
  put(side.field.flankRight, "014");
  put(side.field.vanguard, "001");
  put(side.field.rear, "007");
  game.usage.attackedCardIdsByPlayer[actor].push(hawk);
  game.usage.movedCardIds.push(hawk);
  if (restricted) game.usage.movementBlockedCardIds.push(hawk);
  const triggers = collectTriggeredEffectsV2(game, [{ type: "END_TRIGGERS_PROCESSED", actor }]);
  game = prepareEffectResolutionV2(game, triggers).state;
  const submit = command => {
    const result = executeAuthoritativeCommandV2(game, { actor, commandId: "answer-" + game.revision, expectedRevision: game.revision, command });
    assert.ok(result.ok, result.error?.message);
    game = result.state;
    return game.players[actor];
  };
  for (const id of ["resolve", cost]) submit({ type: "ANSWER_DECISION", decisionId: game.decision.id, cardIds: [id] });
  return { hawk, submit, view: projectBattleViewV2(game, actor, "test") };
}

// 301.41.o/p. Enter the vanguard under two range changes and a simultaneous +1.
function orderedRange() {
  const numbers = ["BP01-097", "SP01-045", "SD06-013", "SD03-004"];
  const state = createGameV2({ matchId: "order", seed: "order", cardDefinitions,
    players: [{ ...deck, name: "A" }, { ...deck, name: "B" }] });
  const actor = state.activePlayer;
  // This three-colour interaction is a synthetic board, never a legal starting deck.
  instantiateDeckV2(numbers.map(no => cardDefinitions.find(c => c.card_no === no).id),
    actor, "main", state.cards, new Map(cardDefinitions.map(c => [c.id, c])));
  Object.assign(state, { status: "playing", turnNumber: 2, flow: { kind: "ACTION", actor }, decision: null });
  const own = state.players[actor];
  own.deck.push(...own.hand.splice(0));
  const [namor, swarm, support, target] = numbers.map(no => {
    const index = own.deck.findIndex(id => state.cards[id].cardNo === no);
    assert.ok(index >= 0);
    return own.deck.splice(index, 1)[0];
  });
  own.field.flankLeft.push(namor);
  own.field.flankRight.push(swarm);
  own.baseCards.push(support, target);
  const submit = (s, command) => {
    const result = executeAuthoritativeCommandV2(s, { actor, command, expectedRevision: s.revision, commandId: String(s.revision) });
    assert.ok(result.ok, result.message);
    return result.state;
  };
  const pending = submit(state, { type: "MOVE_BATTLE_BASE", cardId: target, from: "base", destination: "vanguard" });
  assert.equal(pending.decision?.kind, "ORDER_CONTINUOUS");
  return { view: projectBattleViewV2(pending, actor, "test"), confirm(command) {
    assert.deepEqual(command.cardIds, [...pending.decision.choices].reverse());
    assert.equal(effectiveValueV2(submit(pending, command), target, "range"), 3);
  } };
}

const browser = await openBrowser();
try {
  for (const [locale, label, mobile] of [["zh", "禁移", false], ["th", "ห้ามย้าย", true], ["en", "Locked", false]]) {
    const { context, page, errors } = await battlePage(browser, locale, mobile);
    const blocked = fixture(true);
    await page.evaluate(v => window.show(v, "blocked"), blocked.view);
    const tile = page.locator('button[data-card-id="' + blocked.hawk + '"]');
    assert.equal(await tile.getAttribute("aria-disabled"), "true");
    assert.equal(await tile.locator(".hra-move-reason").innerText(), label);
    if (mobile) {
      // The tile is aria-disabled for selection but still supports inspection.
      await tile.scrollIntoViewIfNeeded();
      const box = await tile.boundingBox();
      await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
      await page.getByRole("button", { name: "ดูการ์ด", exact: true }).click();
    } else await tile.hover();
    const status = page.locator('[data-ui-contract$="' + (mobile ? "floating-card-detail" : "card-inspector") + '"] [role="status"]');
    await status.waitFor({ state: "visible" });
    assert.equal(await status.innerText(), await tile.getAttribute("aria-description"));
    const legal = fixture(false);
    await page.evaluate(v => window.show(v, "legal"), legal.view);
    await page.locator('[data-card-id="' + legal.hawk + '"][aria-disabled="false"]').click();
    // A sole base destination is preselected. Only confirmation may submit the pair.
    assert.deepEqual(legal.view.decisionCards.find(c => c.instanceId === legal.hawk).destinationChoices, ["zone:base"]);
    assert.equal(await page.locator('[data-ui-contract="hero-rush-v2-base-destination-hit-layer"]').count(), 0);
    assert.deepEqual(await page.evaluate(() => window.commands), []);
    await page.getByRole("button", { name: /确认目标|Confirm targets|ยืนยันเป้าหมาย/ }).click();
    const commands = await page.evaluate(() => window.commands.splice(0));
    assert.equal(commands.length, 1);
    const [command] = commands;
    assert.deepEqual(command, { type: "ANSWER_DECISION", decisionId: legal.view.pendingDecision.id,
      cardIds: [legal.hawk, "zone:base"] });
    assert.ok(legal.submit(command).baseCards.includes(legal.hawk));
    // Standalone destinations submit immediately. A mixed move above waits for confirmation.
    for (const kind of ["SUMMON_DESTINATION", "EFFECT_TARGETS"]) {
      const d = { ...legal.view.pendingDecision, id: kind, kind, min: 1, max: 1, choices: ["zone:base"] };
      if (kind === "SUMMON_DESTINATION") {
        delete d.choiceKind;
        d.continuation = { kind: "RESUME_SUMMON_DESTINATION", cardId: legal.hawk, paymentCardIds: [],
          retreatedCardIds: [], summonKind: "action" };
      } else d.choiceKind = "field_location";
      await page.evaluate(v => window.show(v, v.pendingDecision.id), {
        ...legal.view, pendingDecision: d, decisionCards: [], availableActions: ["ANSWER_DECISION"],
      });
      await page.locator('[data-ui-contract="hero-rush-v2-base-destination-hit-layer"]').click();
      assert.deepEqual(await page.evaluate(() => window.commands.splice(0)),
        [{ type: "ANSWER_DECISION", decisionId: kind, cardIds: ["zone:base"] }]);
    }
    const order = orderedRange();
    await page.evaluate(v => window.show(v, "order"), order.view);
    await page.getByText(/常驻效果顺序|Continuous effect order|ลำดับเอฟเฟกต์ต่อเนื่อง/, { exact: true }).first().waitFor();
    await page.getByRole("button", { name: /^(下移|Down|ลง)$/ }).first().click();
    const originalSize = page.viewportSize();
    const confirmOrder = page.getByRole("button", { name: /^(确认顺序|Confirm order|ยืนยันลำดับ)$/ });
    const labels = () => page.getByRole("dialog").locator("li > button:first-child > b").allTextContents();
    const chosen = await labels();
    const switchSize = async compact => {
      await page.setViewportSize(compact ? { width: 390, height: 844 } : { width: 1440, height: 900 });
      await page.locator(compact ? '[data-ui-contract$="mobile-controls"]' : '[data-ui-contract$="match-controls"]').waitFor();
    };
    await switchSize(!mobile);
    assert.deepEqual(await labels(), chosen, "switching layout must preserve the effect order");
    await page.keyboard.press("Escape");
    const restore = page.locator('[data-ui-contract$="restore-decision"]');
    await restore.waitFor();
    await switchSize(mobile);
    await restore.click();
    await confirmOrder.waitFor();
    assert.deepEqual(await labels(), chosen);
    await page.setViewportSize(originalSize);
    await page.getByRole("button", { name: /^(确认顺序|Confirm order|ยืนยันลำดับ)$/ }).click();
    const ordered = await page.evaluate(() => window.commands.splice(0));
    assert.equal(ordered.length, 1);
    order.confirm(ordered[0]);
    // Same component and decision id. A retransmission preserves the player's
    // order, but a new revision, seat, match or target starts a fresh draft.
    const confirm = page.getByRole("button", { name: /^(确认顺序|Confirm order|ยืนยันลำดับ)$/ });
    const rerender = async (v, busy = false) => page.evaluate(async ([v, busy]) => {
      window.show(v, "order", busy);
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    }, [v, busy]);
    for (const busy of [true, false]) {
      await rerender(busy ? order.view : { ...order.view, availableActions: [] }, busy);
      await confirm.evaluate(button => button.click());
      assert.deepEqual(await page.evaluate(() => window.commands.splice(0)), []);
    }
    await rerender(structuredClone(order.view));
    await confirm.click();
    assert.deepEqual(await page.evaluate(() => window.commands.splice(0)), ordered);
    const revised = { ...order.view, revision: order.view.revision + 1 };
    await rerender(revised);
    await confirm.click();
    const initial = { ...ordered[0], cardIds: order.view.pendingDecision.choices };
    assert.deepEqual(await page.evaluate(() => window.commands.splice(0)), [initial], "new revision must reset draft order");
    const otherSeat = 1 - revised.viewer;
    const switched = { ...revised, viewer: otherSeat, pendingDecision: { ...revised.pendingDecision, actor: otherSeat } };
    const otherMatch = { ...switched, matchId: "another-match" };
    const otherTarget = structuredClone(otherMatch);
    otherTarget.pendingDecision.continuation.targetCardId = otherTarget.pendingDecision.continuation.currentEffects[0].sourceCardId;
    for (const next of [switched, otherMatch, otherTarget]) {
      await page.getByRole("button", { name: /^(下移|Down|ลง)$/ }).first().click();
      await rerender(next);
      await confirm.click();
      assert.deepEqual(await page.evaluate(() => window.commands.splice(0)), [initial]);
    }
    // Preserve the same target and choice IDs across stats, never the old draft.
    for (const valueType of ["level", "power"]) {
      const changed = structuredClone(otherTarget);
      changed.pendingDecision.continuation.valueType = valueType;
      await page.getByRole("button", { name: /^(下移|Down|ลง)$/ }).first().click();
      await rerender(changed);
      const unit = valueType === "level" ? "Lv" : ({ zh: "战力", th: "พลัง", en: "Power" })[locale];
      const rows = await labels();
      assert.equal(rows.length, 2);
      assert.ok(rows.every(label => label.includes(" · " + unit + " ")));
      await confirm.click();
      assert.deepEqual(await page.evaluate(() => window.commands.splice(0)), [initial]);
    }
    assert.deepEqual(errors, []);
    await context.close();
    console.log(locale, "movement hint, selection and continuous R/Lv/Power order passed");
  }
} finally {
  await browser.close();
}
