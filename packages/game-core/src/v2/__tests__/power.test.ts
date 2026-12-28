import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { CardDatabase } from "../../types/card";
import {
  applyAtomicOperationsV2, collectTriggeredEffectsV2, createGameV2, effectiveKeywordsV2, effectiveValueV2,
  executeAuthoritativeCommandV2, prepareTriggerResolutionV2, validateStateInvariantsV2,
  type GameStateV2, type GameCommandV2, type GameEventV2, type FieldZoneV2,
} from "../index";

const { cards } = JSON.parse(readFileSync(new URL("../../../../../public/cards.json", import.meta.url), "utf8")) as CardDatabase;
const names = [...new Set(cards.filter(c => c.card_type === 1 && c.card_no.startsWith("SD06-")).map(c => c.card_no))];
const deck = {
  name: "power", mainDeck: [...names, ...names, ...names].slice(0, 50).map(no => cards.find(c => c.card_no === no)!.id),
  rushDeck: Array(9).fill(cards.find(c => c.card_no === "SD06-019")!.id),
};

function fixture() {
  const state = createGameV2({ matchId: "power", seed: "scenario", cardDefinitions: cards, players: [deck, deck] });
  state.status = "playing";
  state.decision = null;
  const actor = state.activePlayer;
  const foe = actor === 0 ? 1 : 0;
  state.flow = { kind: "ACTION", actor };
  const own = state.players[actor];
  const enemy = state.players[foe];
  for (const p of state.players) p.deck.push(...p.hand.splice(0));
  function put(zone: string[], n: number, seat = actor) {
    const pile = state.players[seat].deck;
    const index = pile.findIndex(id => state.cards[id].cardNo === "SD06-" + String(n).padStart(3, "0"));
    if (index < 0) throw Error("Fixture missing SD06 card " + n);
    const [id] = pile.splice(index, 1);
    zone.push(id);
    return id;
  }
  const summon = (cardId: string, destination: FieldZoneV2 = "vanguard") => trigger(state,
    { type: "CHARACTER_SUMMONED", actor, cardId, destination, paymentCardIds: [], summonKind: "action" });
  const enter = (cardId: string, destination: FieldZoneV2 | "base" = "rear") => trigger(state,
    { type: "CHARACTER_PLACED", actor, cardId, destination, placementKind: "effect" });
  return { state, actor, foe, own, enemy, put, summon, enter } as const;
}

function trigger(state: GameStateV2, ...events: GameEventV2[]) {
  return prepareTriggerResolutionV2(state, collectTriggeredEffectsV2(state, events)).state;
}

function play(state: GameStateV2, command: GameCommandV2) {
  const result = executeAuthoritativeCommandV2(state, {
    actor: state.decision?.actor ?? state.activePlayer, commandId: "power-" + state.revision,
    expectedRevision: state.revision, command,
  });
  if (!result.ok) throw Error(result.message);
  expect(validateStateInvariantsV2(result.state)).toEqual([]);
  return result.state;
}

function answer(state: GameStateV2, ...cardIds: string[]) {
  if (!state.decision) throw Error("Missing decision");
  return play(state, { type: "ANSWER_DECISION", decisionId: state.decision.id, cardIds });
}

describe("SD06 summon and prune", () => {
  it.each([1, 2, 3, 4, 5, 6, 7, 9, 10])("%i requires a call, a legal payment, and the player's opt-in", n => {
    const { actor, state, own, put, summon, enter } = fixture();
    const id = put(own.field.vanguard, n);
    const payment = put(own.retreat, 11);
    if (n <= 6) state.cards[payment].attribute = 6;
    else state.cards[payment].features = ["齐塔瑞"];
    expect(summon(id).decision).toBeNull();
    const eligible = put(own.retreat, 12);
    expect(enter(id, "vanguard").decision).toBeNull();
    const optIn = summon(id);
    expect(optIn.decision?.kind).toBe("OPTIONAL_EFFECT");
    expect(answer(optIn, "skip").players[actor].retreat).toEqual([payment, eligible]);
    expect(answer(optIn, "resolve").decision?.choices).toEqual([eligible]);
  });

  it("001 excludes the enemy base and Lv5 and applies both printed keywords", () => {
    const { state, actor, foe, own, enemy, put, summon } = fixture();
    const id = put(own.field.vanguard, 1);
    const pay = put(own.retreat, 7);
    const target = put(enemy.field.rear, 2, foe);
    put(enemy.baseCards, 11, foe);
    put(enemy.field.flankRight, 18, foe);
    expect(effectiveKeywordsV2(state, id).sort()).toEqual(["onslaught", "unique"]);
    const choice = answer(summon(id), "resolve");
    expect(choice.decision?.choices).toEqual([pay, target]);
    const done = answer(choice, target, pay);
    expect(done.players[actor].void).toEqual([pay]);
    expect(done.players[foe].retreat).toEqual([target]);
  });

  it("002 demands a positive wounded value and tests the effective Lv boundary", () => {
    const { state, foe, own, enemy, put, summon } = fixture();
    const id = put(own.field.vanguard, 2);
    const pay = put(own.retreat, 7);
    const target = put(enemy.field.flankLeft, 18, foe);
    const large = put(enemy.field.flankRight, 1, foe);
    const zero = put(enemy.field.rear, 16, foe);
    put(enemy.field.vanguard, 10, foe);
    for (const t of [target, large, zero]) state.modifiers.push({
      id: "wound-" + t, type: "power", duration: "turn", sourceCardId: id,
      targetCardId: t, value: t === zero ? -state.cards[t].power : -500,
    });
    expect(answer(summon(id), "resolve").decision?.choices).toEqual([pay, target]);
  });

  it.each([2, 3])("%i permits pruning alone off the front", n => {
    const { actor, foe, own, enemy, put, summon } = fixture();
    const id = put(own.field.flankLeft, n);
    const pay = put(own.retreat, 7);
    const target = put(enemy.field.rear, 13, foe);
    const done = answer(answer(summon(id, "flankLeft"), "resolve"), pay);
    expect(done.players[actor].void).toEqual([pay]);
    expect(done.players[foe].field.rear).toEqual([target]);
  });

  it("003 checks modified R and removes only the chosen enemy", () => {
    const { state, foe, own, enemy, put, summon } = fixture();
    const id = put(own.field.vanguard, 3);
    const pay = put(own.retreat, 7);
    const target = put(enemy.field.rear, 11, foe);
    put(enemy.field.flankLeft, 2, foe);
    state.modifiers.push({ id: "reduce", type: "range", duration: "turn", sourceCardId: id, targetCardId: target, value: -3 });
    const choice = answer(summon(id), "resolve");
    expect(choice.decision?.choices).toEqual([pay, target]);
    expect(answer(choice, pay, target).players[foe].retreat).toEqual([target]);
  });

  it.each([
    [4, "vanguard", "power", 1000], [4, "rear", "power", 3000],
    [6, "vanguard", "range", 0], [6, "rear", "range", 2],
  ] as const)("%i checks the extra reduction in %s", (n, zone, type, expected) => {
    const { state, foe, own, enemy, put, summon } = fixture();
    const id = put(own.field[zone], n);
    const pay = put(own.retreat, 10);
    const target = put(enemy.field.flankLeft, 2, foe);
    state.cards[target].range = 3;
    const done = answer(answer(summon(id, zone), "resolve"), pay, target);
    expect(effectiveValueV2(done, target, type)).toBe(expected);
  });

  it.each(["rear", "vanguard"] as const)("005 references one or all battle characters in %s", zone => {
    const { own, put, summon } = fixture();
    const id = put(own.field[zone], 5);
    const pay = put(own.retreat, 7);
    const ally = put(own.field.flankLeft, 4);
    put(own.baseCards, 6);
    const choice = answer(summon(id, zone), "resolve");
    const done = zone === "rear" ? answer(choice, pay, ally) : answer(choice, pay);
    expect(effectiveValueV2(done, id, "power")).toBe(zone === "rear" ? 2500 : 3500);
  });

  it("007 prunes the opponent's character without granting its own-effect trigger", () => {
    const { own, enemy, foe, put, summon } = fixture();
    const id = put(own.field.vanguard, 7);
    const pay = put(own.retreat, 11);
    const target = put(enemy.retreat, 14, foe);
    const done = answer(answer(summon(id), "resolve"), pay, target);
    expect(done.players[foe].void).toEqual([target]);
    expect(done.players[foe].hand).toHaveLength(0);
    expect(done.decision).toBeNull();
  });

  it("008 activation works without a second target, then rejects a repeat", () => {
    const { state, actor, own, put } = fixture();
    const sourceCardId = put(own.field.flankLeft, 8);
    const cmd = { type: "ACTIVATE_EFFECT", sourceCardId, effectId: "psychokinesis-spike" } as const;
    expect(() => play(state, cmd)).toThrow();
    const pay = put(own.retreat, 11);
    put(own.retreat, 12);
    const done = answer(play(state, cmd), pay);
    expect(done.players[actor].void).toEqual([pay]);
    expect(() => play(done, cmd)).toThrow();
  });

  it("009 resolves draw before the 014 draw and discard from the same payment", () => {
    const { actor, own, put, summon } = fixture();
    const id = put(own.field.vanguard, 9);
    const pay = put(own.retreat, 14);
    const drawn = own.deck.slice(0, 2);
    const choice = answer(answer(summon(id), "resolve"), pay);
    expect(choice.decision?.choices).toEqual(drawn);
    expect(answer(choice, drawn[1]).players[actor].hand).toEqual([drawn[0]]);
  });

  it("010 excludes the namesake even when it has a different number", () => {
    const { state, actor, own, put, summon } = fixture();
    const id = put(own.field.vanguard, 10);
    const pay = put(own.retreat, 11);
    const target = put(own.retreat, 2);
    state.cards[put(own.retreat, 3)].name = state.cards[id].name;
    const choice = answer(summon(id), "resolve");
    expect(choice.decision?.choices).toEqual([pay, target]);
    expect(answer(choice, pay, target).players[actor].hand).toEqual([target]);
  });
});

describe("SD06 placement, aura and void", () => {
  it("011 stacks separate placements on the same target through a real departure and return", () => {
    const { own, foe, enemy, put, enter } = fixture();
    const id = put(own.field.rear, 11);
    const target = put(enemy.field.rear, 2, foe);
    const first = answer(answer(enter(id), "resolve"), target);
    expect(effectiveValueV2(first, target, "power")).toBe(3000);
    const again = applyAtomicOperationsV2(first, [
      { kind: "RETREAT", cardIds: [id] },
      { kind: "PLACE_FIELD", cardId: id, destination: "rear" },
    ]);
    const second = answer(answer(trigger(again.state, ...again.events), "resolve"), target);
    expect(effectiveValueV2(second, target, "power")).toBe(2000);
  });

  it("011 resolves the discard even if immunity excludes its only target", () => {
    const { actor, foe, own, enemy, put, enter, state } = fixture();
    const id = put(own.field.rear, 11);
    state.cards[id].level = 1;
    const protectedRole = put(enemy.field.flankRight, 5, foe);
    state.cards[put(state.attachments[protectedRole] = [], 8, foe)].cardNo = "SP01-050";
    const top = own.deck[0];
    const done = answer(enter(id), "resolve");
    expect(done.players[actor].retreat).toEqual([top]);
    expect(done.players[foe].field.flankRight).toEqual([protectedRole]);
    expect(done.decision).toBeNull();
  });

  it("012 respects movement lock, base capacity and the Lv3 limit", () => {
    const { state, actor, foe, own, enemy, put, enter } = fixture();
    const id = put(own.field.rear, 12);
    const target = put(enemy.field.rear, 10, foe);
    const blocked = put(enemy.field.flankLeft, 11, foe);
    put(enemy.field.flankRight, 2, foe);
    state.usage.movementBlockedCardIds.push(blocked);
    const choice = answer(enter(id), "resolve");
    expect(choice.decision?.choices).toEqual([target]);
    expect(answer(choice, target).players[foe].baseCards).toEqual([target]);
    for (let n = 1; n <= 6; n++) put(enemy.baseCovered, n, foe);
    const done = answer(enter(id), "resolve");
    expect(done.decision).toBeNull();
    expect(done.players[actor].retreat).toEqual([own.deck[0]]);
  });

  it("013 grants counter only from battle, only to effective Lv4 Black Order in hand on the opponent's turn", () => {
    const { state, foe, own, put } = fixture();
    const support = put(own.field.flankLeft, 13);
    const valid = put(own.hand, 3);
    const shifted = put(own.hand, 8);
    const wrongFeature = put(own.hand, 7);
    state.cards[wrongFeature].features = ["秘密内阁"];
    state.cards[wrongFeature].level = 4;
    const onBoard = put(own.field.rear, 4);
    expect(effectiveKeywordsV2(state, valid)).not.toContain("counter");
    state.activePlayer = foe;
    expect(effectiveKeywordsV2(state, valid)).toContain("counter");
    for (const id of [shifted, wrongFeature, onBoard]) expect(effectiveKeywordsV2(state, id)).not.toContain("counter");
    state.modifiers.push({ id: "boost", duration: "turn", sourceCardId: support, targetCardId: shifted, type: "level", value: 1 });
    expect(effectiveKeywordsV2(state, shifted)).toContain("counter");
    own.baseCards.push(own.field.flankLeft.pop()!);
    expect(effectiveKeywordsV2(state, valid)).not.toContain("counter");
  });

  it("013 stacks base sources on FRONT, ignores covered cards and loses one source when suppressed", () => {
    const { state, own, put } = fixture();
    const id = put(own.baseCards, 13);
    put(own.baseCards, 13);
    put(own.baseCovered, 13);
    const front = put(own.field.vanguard, 3);
    const rear = put(own.field.rear, 2);
    expect(effectiveValueV2(state, front, "range")).toBe(4);
    expect(effectiveValueV2(state, rear, "range")).toBe(1);
    state.cards[put(state.attachments[id] = [], 4)].cardNo = "SP01-067";
    expect(effectiveValueV2(state, front, "range")).toBe(3);
  });

  it.each([14, 15, 16])("%i retains the original effect controller after the borrowed source leaves play", n => {
    const { state, actor, foe, own, enemy, put } = fixture();
    const borrowed = put(own.field.rear, 8, foe);
    const role = put(own.retreat, n);
    put(own.void, 11);
    put(enemy.field.rear, 2, foe);
    const gone = applyAtomicOperationsV2(state, [
      { kind: "RETREAT", cardIds: [borrowed] },
      { kind: "BANISH", cardIds: [role] },
    ], borrowed);
    expect(gone.state.players[foe].retreat).toContain(borrowed);
    expect(gone.events).toContainEqual(expect.objectContaining({ type: "CARDS_BANISHED", effectController: actor }));
    expect(collectTriggeredEffectsV2(gone.state, gone.events)).toMatchObject([{ sourceCardId: role, controller: actor }]);
    const wrong = applyAtomicOperationsV2(state, [{ kind: "BANISH", cardIds: [role] }], enemy.field.rear[0]);
    expect(collectTriggeredEffectsV2(wrong.state, wrong.events)).toEqual([]);
  });

  it("015 returns itself only after a successful power loss", () => {
    const { state, actor, foe, own, enemy, put } = fixture();
    const role = put(own.retreat, 15);
    const cause = put(own.field.rear, 7);
    const prune = () => applyAtomicOperationsV2(state, [{ kind: "BANISH", cardIds: [role] }], cause);
    const noTarget = prune();
    expect(trigger(noTarget.state, ...noTarget.events).players[actor].void).toEqual([role]);
    const target = put(enemy.field.vanguard, 4, foe);
    const moved = prune();
    const done = answer(trigger(moved.state, ...moved.events), target);
    expect(done.players[actor].deck.at(-1)).toBe(role);
    expect(effectiveValueV2(done, target, "power")).toBe(500);
  });

  it("016 can place only a Cabal with Lv2 or lower from void onto battle", () => {
    const { state, actor, own, put } = fixture();
    const cause = put(own.field.rear, 8);
    const role = put(own.retreat, 16);
    const target = put(own.void, 13);
    put(own.void, 15);
    state.cards[put(own.void, 2)].level = 2;
    const moved = applyAtomicOperationsV2(state, [{ kind: "BANISH", cardIds: [role] }], cause);
    const choice = answer(trigger(moved.state, ...moved.events), "resolve");
    expect(choice.decision?.choices).not.toContain("zone:base");
    const done = answer(choice, "zone:flankRight");
    expect(done.players[actor].field.flankRight).toEqual([target]);
  });

  it("017 may recover the card just discarded and may decline recovery separately", () => {
    const { actor, own, put, enter } = fixture();
    const id = put(own.baseCards, 17);
    const top = put(own.deck, 16);
    own.deck.unshift(own.deck.pop()!);
    const first = enter(id, "base");
    expect(answer(first, "skip").players[actor].deck[0]).toBe(top);
    const second = answer(first, "resolve");
    expect(second.players[actor].retreat).toEqual([top]);
    expect(answer(second, "skip").players[actor].hand).toEqual([]);
    const choice = answer(second, "resolve");
    expect(choice.decision?.choices).toEqual([top]);
    expect(answer(choice, top).players[actor].hand).toEqual([top]);
  });

  it("018 recognizes response activations and excludes higher levels, non-actions and disabled abilities", () => {
    const { state, foe, own, enemy, put, enter } = fixture();
    const id = put(own.baseCards, 18);
    const action = put(enemy.field.rear, 8, foe);
    const response = put(enemy.field.flankRight, 10, foe);
    state.cards[response].effectText = "UNIQUE,COUNTER·ACTI";
    const large = put(enemy.field.vanguard, 8, foe);
    state.cards[large].level = 4;
    put(enemy.field.flankLeft, 11, foe);
    const check = () => answer(enter(id, "base"), "resolve").decision?.choices;
    expect(check()).toEqual([response, action]);
    state.cards[put(state.attachments[action] = [], 6, foe)].cardNo = "SP01-067";
    expect(check()).toEqual([response]);
  });
});
