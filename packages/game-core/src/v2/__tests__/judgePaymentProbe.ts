// Independent 301.19 / 301.21.g / 303.2.a.4.3.2.3.1.1 oracle. Synthetic midgames,
// not replays. Run: npx vitest run --config scripts/vitest.experts.config.mjs judgePaymentProbe
import assert from "node:assert/strict";
import { it } from "vitest";
import { executeAuthoritativeCommandV2, validateStateInvariantsV2 } from "../index";
import type { GameCommandV2, GameStateV2, PlayerIndex } from "../model";
import { fixture } from "./expansionFixture";

const fields = ["vanguard", "flankLeft", "flankRight", "rear"] as const;
const windows = ["action", "battle_response", "turn_response"] as const;
type Window = typeof windows[number];
const layouts = [
  // All six base slots used; every battle zone occupied. Panther receives +1 in base.
  { field: [4, 3, 2, 1], base: ["panther", 6], covered: 4 },
  // Covered cards can fund even Lv6 on their own. Empty flanks, occupied rear.
  { field: [2, 0, 0, 3], base: [], covered: 6 },
  { field: [3, 0, 1, 0], base: [2], covered: 1 },
  // Some levels are unreachable despite enough total material.
  { field: [2, 0, 0, 0], base: [4], covered: 0 },
  { field: [1, 0, 0, 0], base: [], covered: 1 },
] as const;
type Layout = typeof layouts[number];

function setup(actor: PlayerIndex, active: PlayerIndex, phase: Window, layout: Layout, level: number) {
  const { state, put, putPrinted } = fixture();
  state.activePlayer = active;
  state.turnNumber = active === state.firstPlayer ? 5 : 6;
  const own = state.players[actor], foe = state.players[actor === 0 ? 1 : 0];
  const source = put(own.hand, "summon", own);
  state.cards[source].level = level;
  state.cards[source].printedKeywords = ["counter"];
  const values = new Map<string, number>();
  const covered = new Set<string>();
  const material = (zone: string[], printed: number) => {
    const id = put(zone, "payment", own);
    state.cards[id].level = printed;
    return id;
  };
  fields.forEach((zone, n) => {
    const cost = layout.field[n];
    if (cost) values.set(material(own.field[zone], cost), cost);
  });
  for (const cost of layout.base) {
    if (cost === "panther") values.set(putPrinted(own.baseCards, "SD03-004", own), 4);
    else values.set(material(own.baseCards, cost), cost);
  }
  for (let i = 0; i < layout.covered; i++) {
    const id = material(own.baseCovered, 6 - i);
    covered.add(id);
    values.set(id, 1);
  }
  const foreign = put(foe.field.vanguard, "other", foe);
  const response = { priorityPlayer: actor, consecutivePasses: actor === active ? 1 : 0, responseSummoned: [false, false] as [boolean, boolean] };
  if (phase === "action") state.flow = { kind: "ACTION", actor };
  else if (phase === "turn_response") {
    state.flow = { kind: "TURN_RESPONSE", actor: active, priority: actor };
    state.turnResponse = response;
  } else {
    const attackerId = actor === active ? own.field.vanguard[0] : foreign;
    const cardId = actor === active ? foreign : own.field.vanguard[0];
    state.flow = { kind: "BATTLE_RESPONSE", actor: active, priority: actor };
    state.battle = { ...response, attackerId, order: [...fields], cursor: 0, target: { kind: "character", cardId }, attackedCardIds: [attackerId] };
  }
  assert.deepEqual(validateStateInvariantsV2(state), []);
  return { state, source, values, covered, foreign };
}

function run(phase: Window, actor: PlayerIndex, active: PlayerIndex, layout: Layout, level: number, counts: Counters) {
  const { state, source, values, covered, foreign } = setup(actor, active, phase, layout, level);
  const own = state.players[actor];
  let seq = 0;
  const execute = (s: GameStateV2, command: GameCommandV2) => executeAuthoritativeCommandV2(s, {
    actor, commandId: "payment-" + ++seq, expectedRevision: s.revision, command,
  });
  const answer = (s: GameStateV2, cardIds: string[]) => execute(s, { type: "ANSWER_DECISION", decisionId: s.decision!.id, cardIds });
  // Do not use the engine's payment values, candidates, destinations or action projections.
  const ids = [...values.keys()];
  const subsets = Array.from({ length: 2 ** ids.length }, (_, mask) => {
    const selected = ids.filter((_, i) => mask & (1 << i));
    return { selected, sum: selected.reduce((n, id) => n + values.get(id)!, 0) };
  });
  const begin = execute(state, { type: "SUMMON_CHARACTER", cardId: source, destination: "vanguard" });
  counts.boards++;
  if (!subsets.some(x => x.sum === level)) {
    counts.unreachable++;
    assert(!begin.ok && begin.code === "COST_MISMATCH");
    return;
  }
  assert(begin.ok && begin.state.decision?.kind === "SUMMON_PAYMENT");
  const pending = begin.state;
  assert.equal(begin.state.decision.requiredLevel, level);
  assert.deepEqual([...begin.state.decision.choices].sort(), ids.slice().sort());
  assert(!answer(pending, [foreign]).ok);
  assert(!answer(pending, [ids[0], ids[0]]).ok);
  const cancel = execute(pending, { type: "CANCEL_SUMMON_PAYMENT", decisionId: begin.state.decision.id });
  assert(cancel.ok && !cancel.state.decision);
  assert.deepEqual(cancel.state.players, state.players);
  assert.deepEqual(cancel.state.usage, state.usage);
  assert.deepEqual(cancel.state.flow, state.flow);
  for (const { selected, sum } of subsets) {
    const paid = answer(pending, selected);
    if (sum !== level) {
      counts[sum > level ? "over" : selected.length ? "under" : "empty"]++;
      assert(!paid.ok && paid.code === (selected.length ? "COST_MISMATCH" : "INVALID_CHOICE_COUNT"));
      continue;
    }
    counts.exact++;
    if (selected.every(id => covered.has(id))) counts.allCovered++;
    assert(paid.ok && paid.state.decision?.kind === "SUMMON_DESTINATION");
    const after = paid.state.players[actor];
    assert.deepEqual(after.retreat, selected);
    assert.deepEqual(after.hand, [source]);
    const remains = (id: string) => !selected.includes(id);
    assert.deepEqual(after.baseCards, own.baseCards.filter(remains));
    assert.deepEqual(after.baseCovered, own.baseCovered.filter(remains));
    const options: string[] = [];
    if ([...own.baseCards, ...own.baseCovered].filter(remains).length < 6) options.push("zone:base");
    for (const z of fields) {
      assert.deepEqual(after.field[z], own.field[z].filter(remains));
      if (!own.field[z].some(remains)) options.push("zone:" + z);
    }
    assert.deepEqual(paid.state.decision.choices.slice().sort(), options.sort());
    for (const z of ["base", ...fields] as const) {
      const placed = answer(paid.state, ["zone:" + z]);
      if (!options.includes("zone:" + z)) {
        counts.blocked++;
        assert(!placed.ok && placed.code === "CHOICE_NOT_AVAILABLE");
        continue;
      }
      counts.legal++;
      assert(placed.ok);
      const result = placed.state;
      const player = result.players[actor];
      assert.deepEqual(validateStateInvariantsV2(result), []);
      assert.deepEqual(player.hand, []);
      assert.deepEqual(player.retreat, selected);
      assert.deepEqual(player.baseCovered, after.baseCovered);
      assert.deepEqual(player.baseCards, z === "base" ? [...after.baseCards, source] : after.baseCards);
      for (const field of fields) assert.deepEqual(player.field[field], field === z ? [source] : after.field[field]);
      assert.equal(result.usage.summonsThisTurn[actor], phase === "action" ? 1 : 0);
      if (phase === "turn_response") assert.equal(result.turnResponse?.responseSummoned[actor], true);
      if (phase === "battle_response") {
        const attackerLeft = selected.includes(state.battle!.attackerId!);
        const targetLeft = actor !== active && selected.includes(own.field.vanguard[0]);
        const invalidated = placed.events.find(e => e.type === "ATTACK_TARGET_INVALIDATED");
        assert.equal(!!invalidated, attackerLeft || targetLeft);
        if (invalidated) assert.equal(invalidated.canReselect, targetLeft);
        if (result.battle) assert.equal(result.battle.responseSummoned[actor], true);
        else {
          // 303.2.a.5: paying away the last attacker can end the entire battle
          // phase; its spent allowance must not carry into the turn response.
          assert(attackerLeft && result.flow.kind === "TURN_RESPONSE");
          assert.deepEqual(result.turnResponse?.responseSummoned, [false, false]);
        }
      }
      const retreat = placed.events.find(e => e.type === "CARDS_RETREATED");
      assert(retreat && retreat.reason === "summon_payment");
      assert.deepEqual(retreat.cardIds, selected);
      assert.deepEqual(retreat.fromFieldCardIds, selected.filter(id => !covered.has(id)));
      const summon = placed.events.find(e => e.type === "CHARACTER_SUMMONED");
      assert(summon && summon.actor === actor && summon.destination === z && summon.cardId === source && summon.summonKind === phase);
      assert.deepEqual(summon.paymentCardIds, selected);
      assert(placed.events.indexOf(retreat) < placed.events.indexOf(summon));
    }
  }
  assert.deepEqual(pending.players, state.players);
}

const counters = () => ({ boards: 0, unreachable: 0, empty: 0, under: 0, over: 0, exact: 0, allCovered: 0, legal: 0, blocked: 0 });
type Counters = ReturnType<typeof counters>;
for (const phase of windows) {
  it("301.19 precise payments and all five destinations / " + phase, () => {
    const counts = counters();
    for (const actor of [0, 1] as const) for (const active of [0, 1] as const) {
      if (phase === "action" && actor !== active) continue;
      for (const layout of layouts) for (const level of [4, 5, 6]) {
        try { run(phase, actor, active, layout, level, counts); }
        catch (error) {
          console.error({ phase, actor, active, layout, level, counts });
          throw error;
        }
      }
    }
    console.info("301.19", phase, counts);
    assert.equal(counts.legal + counts.blocked, counts.exact * 5);
  }, 60_000);
}
