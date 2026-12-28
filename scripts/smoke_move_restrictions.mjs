#!/usr/bin/env node
// Render the real local projection, without joining or changing an existing room.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { readFileSync } from "node:fs";
import { createGameV2, collectTriggeredEffectsV2, prepareEffectResolutionV2,
  executeAuthoritativeCommandV2, projectBattleViewV2 } from "../packages/game-core/dist/index.js";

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

const origin = "http://127.0.0.1:5177";
const [path = process.env.PLAYWRIGHT_PATH, executablePath = process.env.CHROME_PATH] = process.argv.slice(2);
const { chromium } = createRequire(import.meta.url)(path ? resolve(path) : "playwright");
const browser = await chromium.launch({ headless: true, executablePath });
try {
  for (const [locale, label, mobile] of [["zh", "禁移", false], ["th", "ห้ามย้าย", true], ["en", "Locked", false]]) {
    const context = await browser.newContext({ serviceWorkers: "block", hasTouch: mobile,
      viewport: mobile ? { width: 390, height: 844 } : { width: 1680, height: 1050 } });
    context.setDefaultTimeout(6500);
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", e => { errors.push(e.message); console.error(e.message); });
    await context.route("**/*", r => new URL(r.request().url()).origin === origin ? r.continue() : r.abort());
    await context.routeWebSocket(url => url.origin !== "ws://127.0.0.1:5177", ws => ws.close());
    await context.route(url => url.pathname === "/src/main.tsx", async route => {
      const response = await route.fetch();
      const imports = (await response.text()).split("\n").filter(line => line.startsWith("import ") || line.startsWith("var React")).join("\n");
      await route.fulfill({ response, body: imports + `
        import Battle from "/src/components/battle-v2/BattleScreenV2.tsx";
        const db = await (await fetch("/cards.json")).json();
        const root = ReactDOM.createRoot(document.getElementById("root"));
        const h = React.createElement;
        window.show = (view, key) => root.render(h(BrowserRouter, null, h(LocaleProvider, null,
          h(Battle, {key, view, db, onSubmitGameCommand: c => window.command = c}))));
      ` });
    });
    await page.addInitScript(l => localStorage.setItem("hero-rush:locale", l), locale);
    await page.goto(origin + "/battle");
    await page.waitForFunction(() => !!window.show);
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
    const status = page.locator('[data-ui-contract="hero-rush-v2-floating-card-detail"] [role="status"]');
    await status.waitFor({ state: "visible" });
    assert.equal(await status.innerText(), await tile.getAttribute("aria-description"));
    const legal = fixture(false);
    await page.evaluate(v => window.show(v, "legal"), legal.view);
    await page.locator('[data-card-id="' + legal.hawk + '"][aria-disabled="false"]').click();
    await page.locator('[data-ui-contract="hero-rush-v2-base-destination-hit-layer"]').click();
    await page.getByRole("button", { name: /确认目标|Confirm targets|ยืนยันเป้าหมาย/ }).click();
    const command = await page.evaluate(() => window.command);
    assert.ok(legal.submit(command).baseCards.includes(legal.hawk));
    assert.deepEqual(errors, []);
    await context.close();
    console.log(locale, "movement hint and selection passed");
  }
} finally {
  await browser.close();
}
