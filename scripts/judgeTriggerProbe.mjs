// Run from project root: npm run build:packages, then node scripts/judgeTriggerProbe.mjs.
// 304.1.d: a mandatory trigger does as much as possible. 301.38.a: a
// missing follow-up cannot annul a successful mandatory reveal. SD01-009
// must reveal even when fewer than two matching characters can be returned.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  createGameV2,
  executeAuthoritativeCommandV2,
  validateStateInvariantsV2,
} from "@hero-rush/game-core";

const { cards } = JSON.parse(readFileSync(new URL("../public/cards.json", import.meta.url)));
const deck = {
  name: "judge",
  mainDeck: JSON.parse(readFileSync(new URL("../public/precon_sd01.json", import.meta.url))).cards,
  rushDeck: Array(9).fill(cards.find(c => c.card_type === 2).id),
};

function check(matches, skip) {
  let state = createGameV2({ matchId: "judge", seed: "adversary", players: [deck, deck], cardDefinitions: cards });
  const actor = state.activePlayer;
  const player = state.players[actor];
  player.deck.push(...player.hand.splice(0));
  Object.assign(state, { status: "playing", turnNumber: 3, decision: null, flow: { kind: "ACTION", actor } });
  let sequence = 0;
  const log = [];

  function put(cardNo, zone) {
    const index = player.deck.findIndex(id => state.cards[id].cardNo === cardNo);
    assert(index >= 0, cardNo);
    const [id] = player.deck.splice(index, 1);
    zone.push(id);
    return id;
  }

  function send(command, error) {
    const before = JSON.stringify(state);
    const result = executeAuthoritativeCommandV2(state, {
      actor, expectedRevision: state.revision, commandId: "cmd-" + ++sequence, command,
    });
    assert.equal(result.ok, !error, JSON.stringify(command) + ": " + result.code);
    if (error) {
      assert.equal(result.code, error);
      assert.equal(JSON.stringify(state), before);
      return;
    }
    state = result.state;
    log.push(...result.events.map(event => event.type));
    assert.deepEqual(validateStateInvariantsV2(state), []);
  }

  function answer(cardIds, error) {
    send({ type: "ANSWER_DECISION", decisionId: state.decision.id, cardIds }, error);
  }

  // SD01-013 is Lv3. Only SD01-018 and SD01-004 in these positions match it.
  const thor = put("SD01-005", player.hand);
  const armor = put("SD01-009", player.baseCards);
  const second = put(matches === 0 ? "SD01-012" : "SD01-018", player.baseCards);
  const covered = put("SD01-013", player.baseCovered);
  const preexisting = put(matches === 2 ? "SD01-004" : "SD01-001", player.retreat);
  const expected = matches === 2 ? [preexisting, second] : matches === 1 ? [second] : [];

  send({ type: "SUMMON_CHARACTER", cardId: thor, destination: "vanguard" });
  assert.equal(state.decision.kind, "OPTIONAL_EFFECT");
  if (skip) {
    answer(["skip"]);
    assert.deepEqual(state.players[actor].baseCards, [armor, second]);
    assert.equal(state.players[actor].hand.length, 0);
    assert.equal(state.decision, null);
    return;
  }

  answer(["resolve"]);
  answer([armor, armor], "DUPLICATE_CHOICE");
  answer([armor, thor], "CHOICE_NOT_AVAILABLE");
  answer([armor, second]);
  assert.equal(state.players[actor].hand.length, 2);
  assert(!log.includes("OPTIONAL_EFFECT_REQUESTED", log.indexOf("CARDS_RETREATED")));
  if (state.decision?.kind === "EFFECT_TARGETS" && state.decision.choices.includes(covered)) answer([covered]);
  assert(log.includes("CARDS_REVEALED"), "Mandatory reveal skipped: " + log.join("/"));
  assert(log.indexOf("CARDS_RETREATED") >= 0);
  assert(log.indexOf("CARDS_RETREATED") < log.indexOf("TURN_CARDS_DRAWN"));
  assert(log.indexOf("TURN_CARDS_DRAWN") < log.indexOf("CARDS_REVEALED"));
  if (expected.length && state.decision) {
    assert.deepEqual(state.decision.choices.slice().sort(), expected.slice().sort());
    if (matches === 2) answer([preexisting, armor], "CHOICE_NOT_AVAILABLE");
    answer(expected);
  }
  assert.deepEqual(state.players[actor].baseCovered.slice().sort(), [covered, ...expected].sort());
  assert.equal(state.decision, null);
  assert.equal(state.flow.kind, "ACTION");
}

for (const [matches, skip] of [[2, true], [2, false], [1, false], [0, false]]) {
  try {
    check(matches, skip);
    console.log("PASS", { matches, skip });
  } catch (error) {
    process.exitCode = 1;
    console.error("FAIL", { matches, skip }, error.message);
  }
}
