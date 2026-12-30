import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { CardDatabase } from "../../types/card";
import {
  applyAtomicOperationsV2, collectTriggeredEffectsV2, createGameV2, effectiveKeywordsV2, effectiveValueV2,
  executeAuthoritativeCommandV2, expireTurnEffectsV2, hashStateV2, isCardEffectSuppressedV2, prepareTriggerResolutionV2,
  projectBattleViewV2, validateStateInvariantsV2, type GameStateV2, type GameCommandV2, type GameEventV2, type PlayerIndex,
} from "../index";
import { attackTargetsV2 } from "../battleAdmission";
import { createSummonInspectorV2 } from "../summonRules";

const { cards } = JSON.parse(readFileSync(new URL("../../../../../public/cards.json", import.meta.url), "utf8")) as CardDatabase;
const number = (n: number) => "SD05-" + String(n).padStart(3, "0");
// A synthetic fixture, not an assumption about the retail box contents.
const deck = { name: "soul", mainDeck: Array.from({ length: 50 }, (_, i) => cards.find(c => c.card_no === number(1 + i % 18))!.id),
  rushDeck: Array(9).fill(cards.find(c => c.card_no === "SD05-019")!.id) };

function fixture() {
  const state = createGameV2({ matchId: "soul", seed: "seed", players: [deck, deck], cardDefinitions: cards });
  const actor = state.activePlayer;
  const enemy: PlayerIndex = actor === 0 ? 1 : 0;
  const own = state.players[actor];
  const foe = state.players[enemy];
  state.status = "playing";
  state.turnNumber = 3;
  state.decision = null;
  state.flow = { kind: "ACTION", actor };
  for (const seat of state.players) seat.deck.push(...seat.hand.splice(0));
  function put(zone: string[], n: number, owner = actor) {
    const pile = state.players[owner].deck;
    const i = pile.findIndex(id => state.cards[id].cardNo === number(n));
    if (i < 0) throw Error("Missing " + number(n));
    const [id] = pile.splice(i, 1);
    if (zone === pile) pile.unshift(id);
    else zone.push(id);
    return id;
  }
  const entry = (cardId: string, seat = actor) => trigger(state,
    { type: "CHARACTER_PLACED", actor: seat, cardId, destination: "base", placementKind: "effect" });
  return { state, own, actor, foe, enemy, put, entry };
}
function trigger(s: GameStateV2, ...events: GameEventV2[]) {
  return prepareTriggerResolutionV2(s, collectTriggeredEffectsV2(s, events)).state;
}
function play(state: GameStateV2, command: GameCommandV2) {
  const result = executeAuthoritativeCommandV2(state, {
    actor: state.decision?.actor ?? state.activePlayer, commandId: "soul-" + state.revision, expectedRevision: state.revision, command,
  });
  if (!result.ok) throw Error(result.message);
  expect(validateStateInvariantsV2(result.state)).toEqual([]);
  return result.state;
}
const activate = (s: GameStateV2, sourceCardId: string, effectId: string) => play(s, { type: "ACTIVATE_EFFECT", sourceCardId, effectId });
function answer(s: GameStateV2, ...cardIds: string[]) {
  expect(s.decision, cardIds.join(",")).not.toBeNull();
  return play(s, { type: "ANSWER_DECISION", decisionId: s.decision!.id, cardIds });
}
const accept = (s: GameStateV2) => answer(s, "resolve");
const power = (s: GameStateV2, id: string) => effectiveValueV2(s, id, "power");

describe("SD05 · Soul", () => {
  it.each([true, false])("001 awards one extra draw only when the selected BASE role retreats (%s)", lethal => {
    const { state, own, actor, foe, enemy, put } = fixture();
    put(own.field.rear, 1);
    const target = put(foe.baseCards, lethal ? 7 : 2, enemy);
    put(foe.baseCovered, 9, enemy);
    put(foe.field.vanguard, 4, enemy);
    expect(trigger(state, { type: "END_TRIGGERS_PROCESSED", actor: enemy }).decision).toBeNull();
    const select = trigger(state, { type: "END_TRIGGERS_PROCESSED", actor });
    expect(select.decision?.choices).toEqual([target]);
    const done = answer(select, target);
    expect(done.players[actor].hand.length).toBe(Number(lethal));
    expect(done.players[enemy].retreat.includes(target)).toBe(lethal);
    if (!lethal) expect(power(done, target)).toBe(2000);
  });

  it("002 compares current power, includes enemy BASE and prunes both", () => {
    const { state, own, actor, foe, enemy, put } = fixture();
    const source = put(own.field.rear, 2);
    const target = put(foe.baseCards, 2, enemy);
    const bigger = put(foe.field.vanguard, 6, enemy);
    state.cards[bigger].power = 6500;
    const select = activate(state, source, "guardian-of-cosmos");
    expect(select.decision?.choices).toEqual([target]);
    const done = answer(select, target);
    expect(done.players[actor].void).toEqual([source]);
    expect(done.players[enemy].void).toEqual([target]);
  });

  it("003 checks the post-discard pool, resolves before ordering both derived triggers, and survives recovery", () => {
    const { state, own, actor, foe, enemy, put, entry } = fixture();
    const source = put(own.baseCards, 3);
    const first = put(own.hand, 17);
    const second = put(own.hand, 18);
    const old = put(own.retreat, 1);
    const mismatch = put(own.retreat, 12);
    const newcomer = put(foe.baseCards, 2, enemy);
    expect(effectiveKeywordsV2(state, source)).toContain("quickAttack");
    const select = answer(accept(entry(newcomer, enemy)), first, second);
    expect(select.decision?.kind).toBe("EFFECT_TARGETS");
    expect(select.decision?.choices).toEqual(expect.arrayContaining([first, second, old, "zone:rear"]));
    expect(select.decision?.choices).not.toContain("zone:base");
    expect(select.decision?.choices).not.toContain(mismatch);
    expect(JSON.stringify(projectBattleViewV2(select, actor, "test"))).not.toContain("deferredTriggers");
    const next = answer(select, old, "zone:rear");
    expect(hashStateV2(answer(JSON.parse(JSON.stringify(select)), old, "zone:rear"))).toBe(hashStateV2(next));
    expect(next.players[actor].field.rear).toEqual([old]);
    expect(next.decision?.kind).toBe("ORDER_TRIGGERS");
    expect(next.decision?.choices).toHaveLength(2);
    expect(next.usage.effectUseKeysThisTurn).toContain(source + ":guardian-of-earth");
  });

  it("003 can place one of the two just discarded characters", () => {
    const { own, actor, foe, enemy, put, entry } = fixture();
    put(own.baseCards, 3);
    const first = put(own.hand, 7);
    const second = put(own.hand, 1);
    const newcomer = put(foe.baseCards, 4, enemy);
    const next = answer(answer(accept(entry(newcomer, enemy)), first, second), "zone:flankLeft");
    expect(next.players[actor].field.flankLeft).toEqual([first]);
    expect(next.players[actor].retreat).toEqual([second]);
  });

  it.each([7, 12])("004 mills before selection, then retreats even when placement fails (%i)", top => {
    const { own, actor, put, entry } = fixture();
    const source = put(own.baseCards, 4);
    const milled = put(own.deck, top);
    const choose = accept(entry(source));
    const done = top === 7 ? answer(choose, "zone:base") : choose;
    expect(done.players[actor].retreat).toContain(source);
    expect(done.players[actor].baseCards).toEqual(top === 7 ? [milled] : []);
  });

  it("005 reveals only three, permits either eligible feature, then discards exactly the rest", () => {
    const { own, put, actor, entry } = fixture();
    const source = put(own.baseCards, 5);
    const fourth = put(own.deck, 10);
    const excluded = put(own.deck, 6);
    const selected = put(own.deck, 12);
    const human = put(own.deck, 7);
    const select = entry(source);
    expect(select.decision?.choices).toEqual(expect.arrayContaining([selected, human]));
    for (const id of [fourth, excluded]) expect(select.decision?.choices).not.toContain(id);
    const done = answer(select, selected, "zone:base");
    expect(done.players[actor].baseCards).toContain(selected);
    expect(done.players[actor].retreat).toEqual([human, excluded]);
    expect(done.players[actor].deck[0]).toBe(fourth);
  });

  it("005 discards all revealed cards when none are legal, including another copy of a UNIQUE source", () => {
    const { own, put, actor, entry } = fixture();
    const source = put(own.baseCards, 5);
    const top = [put(own.deck, 6), put(own.deck, 2), put(own.deck, 5)].reverse();
    const done = entry(source);
    expect(done.decision).toBeNull();
    expect(done.players[actor].retreat).toEqual(top);
  });

  it("006 allows the initial discard even with no recoverable card (304.2.c)", () => {
    const { own, put, state, actor } = fixture();
    const source = put(own.hand, 6);
    put(own.retreat, 11);
    const done = activate(state, source, "einherjar-guide");
    expect(done.players[actor].retreat).toContain(source);
    expect(done.players[actor].hand).toEqual([]);
  });

  it("007 skips blocked flank, can discard to attack, and loses suppression on leave or expiry", () => {
    const { own, put, state, actor } = fixture();
    const source = put(own.field.flankLeft, 7);
    const other = put(own.field.flankRight, 12);
    state.cards[source].range = state.cards[other].range = 3;
    const hand = put(own.hand, 1);
    expect(attackTargetsV2(state, actor, source)).toEqual([]);
    const adjust = play(state, { type: "END_ACTION_PHASE" });
    const battle = play(adjust, { type: "SUBMIT_BATTLE_LAYOUT",
      layout: { flankLeft: source, flankRight: other, rear: null, vanguard: null }, flankOrder: ["flankLeft", "flankRight"] });
    expect(battle.flow).toMatchObject({ kind: "BATTLE_ATTACK", attackerId: other });
    const done = answer(activate(state, source, "elegant-choice"), hand);
    expect(isCardEffectSuppressedV2(done, source)).toBe(true);
    expect(attackTargetsV2(done, actor, source).length).toBeGreaterThan(0);
    expect(attackTargetsV2(expireTurnEffectsV2(done).state, actor, source)).toEqual([]);
    const left = applyAtomicOperationsV2(done, [{ kind: "RETREAT", cardIds: [source] }]).state;
    expect(isCardEffectSuppressedV2(left, source)).toBe(false);
    const swap = applyAtomicOperationsV2(done, [{ kind: "SWAP_POSITIONS", cardIds: [source, other] }]).state;
    expect(isCardEffectSuppressedV2(swap, other)).toBe(true);
    expect(isCardEffectSuppressedV2(swap, source)).toBe(false);
  });

  it("008 returns a Human only for friendly orange entries, once per turn", () => {
    const { state, own, put, actor, enemy, entry } = fixture();
    const source = put(own.baseCards, 8);
    put(own.retreat, 12);
    const target = put(own.retreat, 7);
    expect(entry(source, enemy).decision).toBeNull();
    const select = accept(entry(source));
    expect(select.decision?.choices).toEqual([target]);
    const done = answer(select, target);
    expect(done.players[actor].deck.at(-1)).toBe(target);
    expect(done.usage.effectUseKeysThisTurn).toContain(source + ":sanctum-guardian");
    state.cards[source].attribute = 5;
    expect(entry(source).decision).toBeNull();
  });

  it("009 can retreat itself alone against Lv2 and Lv6 in battle even with Lv3 in the enemy base", () => {
    const { state, own, put, actor, foe, enemy } = fixture();
    const source = put(own.field.rear, 9);
    put(foe.field.flankLeft, 11, enemy);
    put(foe.field.vanguard, 2, enemy);
    put(foe.baseCards, 7, enemy);
    const offered = trigger(state, { type: "END_TRIGGERS_PROCESSED", actor: enemy });
    expect(projectBattleViewV2(offered, actor, "test").pendingDecision).toMatchObject({
      continuation: { effect: { noLegalTarget: true } },
    });
    expect(projectBattleViewV2(offered, enemy, "test").pendingDecision).toBeNull();
    expect(answer(offered, "skip").players[actor].retreat).toEqual([]);
    const done = accept(offered);
    expect(done.decision).toBeNull();
    expect(done.players[actor].retreat).toEqual([source]);
    expect(done.players[enemy].retreat).toEqual([]);
    expect(done.players[enemy].field).toEqual(foe.field);
  });

  it("009 independent triggers distinguish entry from the opponent's end and exactly Lv3", () => {
    const { state, own, put, actor, foe, enemy, entry } = fixture();
    const source = put(own.baseCards, 9);
    put(own.deck, 6);
    const target = put(foe.field.rear, 7, enemy);
    put(foe.field.flankRight, 11, enemy);
    put(foe.baseCards, 12, enemy);
    expect(accept(entry(source)).players[actor].retreat).toEqual([own.deck[0]]);
    expect(trigger(state, { type: "END_TRIGGERS_PROCESSED", actor }).decision).toBeNull();
    const offer = trigger(state, { type: "END_TRIGGERS_PROCESSED", actor: enemy });
    expect(projectBattleViewV2(offer, actor, "test").pendingDecision).not.toHaveProperty("continuation.effect.noLegalTarget");
    const select = accept(offer);
    expect(select.decision?.choices).toEqual([target]);
    const done = answer(select, target);
    expect(done.players[actor].retreat).toEqual([source]);
    expect(done.players[enemy].retreat).toEqual([target]);
  });

  it.each([10, 11, 14])("%i uses effect movement, respects blocked roles, capacity and card-specific target limits", n => {
    const { state, own, put, foe, enemy, entry } = fixture();
    const source = put(own.field.vanguard, n);
    const hand = put(own.hand, 2);
    put(own.deck, 2);
    const blocked = put(foe.field.flankRight, 7, enemy);
    const target = put(foe.field.flankLeft, 12, enemy);
    state.cards[target].power = power(state, source);
    const excluded = put(foe.field.rear, 6, enemy);
    state.usage.movementBlockedCardIds.push(blocked);
    state.usage.movedCardIds.push(target);
    state.usage.enteredThisTurn.push(target);
    const select = () => n === 14 ? activate(state, source, "banishing-bifrost") : accept(entry(source));
    const prompt = select();
    expect(prompt.decision?.choices).toContain(target);
    expect(prompt.decision?.choices).not.toContain(blocked);
    expect(prompt.decision?.choices).not.toContain(excluded);
    const done = n === 10 ? answer(prompt, target) : answer(prompt, target, hand);
    expect(done.players[enemy].baseCards).toContain(target);
    for (const id of [1, 2, 3, 4, 5, 6]) put(foe.baseCovered, id, enemy);
    expect(select().decision?.choices ?? []).not.toContain(target);
  });

  it("012 forbids calling from hand but can reveal itself and return to the top", () => {
    const { state, own, actor, put } = fixture();
    const source = put(own.hand, 12);
    expect(createSummonInspectorV2(state, actor)(source).ok).toBe(false);
    const result = executeAuthoritativeCommandV2(state, {
      actor, commandId: "reveal", expectedRevision: state.revision,
      command: { type: "ACTIVATE_EFFECT", sourceCardId: source, effectId: "shield-of-asgard" },
    });
    if (!result.ok) throw Error(result.message);
    expect(result.events.filter(event => event.type === "CARDS_REVEALED")).toMatchObject([
      { cards: [{ instanceId: source }], sourceCardId: source },
    ]);
    const done = result.state;
    expect(done.players[actor].hand).toHaveLength(0);
    expect(done.players[actor].deck[0]).toBe(source);
  });

  it.each([[7, 1000], [12, 2000]])("013 buffs a BASE character, applying the extra amount only for Asgard (%i)", (id, amount) => {
    const { state, own, put } = fixture();
    const source = put(own.field.rear, 13);
    const hand = put(own.hand, 8);
    const target = put(own.baseCards, id);
    const done = answer(activate(state, source, "einherjar-blessing"), hand, target);
    expect(power(done, target)).toBe(power(state, target) + amount);
    expect(effectiveValueV2(done, target, "range")).toBe(state.cards[target].range + 1);
  });

  it("016 can attach the newly discarded Asgard card, checks exactly one attachment and own turn", () => {
    const { state, own, put, enemy, entry } = fixture();
    const source = put(own.field.rear, 16);
    const first = put(own.deck, 12);
    const second = put(own.retreat, 10);
    const done = answer(accept(entry(source)), first);
    expect(done.attachments[source]).toEqual([first]);
    expect(power(done, source)).toBe(power(state, source) + 2000);
    expect(power({ ...done, activePlayer: enemy }, source)).toBe(power(state, source));
    const two = applyAtomicOperationsV2(done, [{ kind: "ATTACH", cardId: second, hostCardId: source }]).state;
    expect(power(two, source)).toBe(power(state, source));
  });

  it.each([true, false])("017 waits for the SD06-017 continuation, including skip and restore (%s)", recover => {
    const { state, own, actor, put, entry } = fixture();
    const source = put(own.baseCards, 1);
    state.cards[source].cardNo = "SD06-017";
    const cabal = put(own.retreat, 2);
    state.cards[cabal].features = ["秘密内阁"];
    const hela = put(own.deck, 17);
    const resume = accept(entry(source));
    expect(resume.decision).toMatchObject({ kind: "OPTIONAL_EFFECT", continuation: { effect: { effectId: "seek-alliances-return" } } });
    const restored = JSON.parse(JSON.stringify(resume));
    const next = recover ? answer(accept(restored), cabal) : answer(restored, "skip");
    expect(next.decision).toMatchObject({ kind: "OPTIONAL_EFFECT", continuation: { effect: { effectId: "reborn-from-hell" } } });
    const done = answer(next, "skip");
    expect(done.decision).toBeNull();
    expect(done.players[actor].hand).toEqual(recover ? [cabal] : []);
    expect(done.players[actor].retreat).toContain(hela);
  });

  it.each([17, 18])("%i responds only to effect discard, filters by name or trait and permits BASE", n => {
    const { state, own, put, actor } = fixture();
    const source = put(own.retreat, n);
    const asgard = put(own.retreat, 12);
    const hela = put(own.retreat, 16);
    expect(trigger(state, { type: "CARDS_DISCARDED_TO_LIMIT", actor, cardIds: [source] }).decision).toBeNull();
    const select = accept(trigger(state, { type: "CARDS_DISCARDED", cardIds: [source] }));
    expect(select.decision?.choices).toContain("zone:base");
    if (n === 17) {
      expect(select.decision?.choices).toContain(source);
      expect(select.decision?.choices).toContain(hela);
      expect(select.decision?.choices).not.toContain(asgard);
    }
    const done = n === 17 ? answer(select, source, "zone:base") : answer(select, "zone:base");
    expect(done.players[actor].baseCards).toEqual([n === 17 ? source : asgard]);
  });
});
