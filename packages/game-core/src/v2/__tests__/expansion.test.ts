import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { CardDatabase } from "../../types/card";
import { createGameV2, effectiveValueV2, printedAbilitiesV2, applyAtomicOperationsV2, collectTriggeredEffectsV2, prepareTriggerResolutionV2, executeAuthoritativeCommandV2, type GameStateV2, type GameCommandV2 } from "../index";

const { cards } = JSON.parse(readFileSync(new URL("../../../../../public/cards.json", import.meta.url), "utf8")) as CardDatabase;
const deck = { name: "probe", mainDeck: [...new Map(cards.filter(c => c.card_type === 1).map(c => [c.name, c.id])).values()].slice(0, 50),
  rushDeck: Array(9).fill(cards.find(c => c.card_type === 2)!.id) };
function fixture() {
  const state = createGameV2({ matchId: "auto", seed: "cross", players: [deck, deck], cardDefinitions: cards });
  const actor = state.activePlayer;
  const own = state.players[actor];
  const foe = state.players[actor === 0 ? 1 : 0];
  state.status = "playing";
  state.decision = null;
  state.flow = { kind: "ACTION", actor };
  for (const seat of state.players) seat.deck.push(...seat.hand.splice(0));
  function put(zone: string[], cardNo = "neutral", owner = own) {
    const id = owner.deck.pop()!;
    zone.push(id);
    Object.assign(state.cards[id], { cardNo, name: cardNo, printedKeywords: printedAbilitiesV2(cards.find(c => c.card_no === cardNo)?.abilityKinds ?? ""), range: 3, level: 4,
      power: 5000, features: ["人类", "机械", "蛛网"], attribute: 1 });
    return id;
  }
  return { state, actor, own, foe, put, stat: (id: string, type: "power" | "level" | "range") => effectiveValueV2(state, id, type) };
}

function play(state: GameStateV2, command: GameCommandV2) {
  const result = executeAuthoritativeCommandV2(state, {
    actor: state.activePlayer, commandId: "test-" + state.revision, expectedRevision: state.revision, command,
  });
  if (!result.ok) throw Error(result.message);
  return result.state;
}

function answer(state: GameStateV2, ...cardIds: string[]) {
  expect(state.decision?.kind).toBe("EFFECT_TARGETS");
  return play(state, { type: "ANSWER_DECISION", decisionId: state.decision!.id, cardIds });
}

describe("Expansion interactions and reprints", () => {
  it("BP02-037 stacks wings on vanguard and separately buffs both wings from rear", () => {
    const { own, put, stat } = fixture();
    const front = put(own.field.vanguard);
    const left = put(own.field.flankLeft, "BP02-037");
    const right = put(own.field.flankRight, "BP02-037");
    const rear = put(own.field.rear, "BP02-037");
    expect([front, left, right, rear].map(id => stat(id, "power"))).toEqual([7000, 5500, 5500, 5000]);
    expect(stat(left, "range")).toBe(3);
  });

  it("BP02-067 has both keywords and checks gaps only while on battle", () => {
    const { state, own, foe, put, stat } = fixture();
    const source = put(own.field.rear, "BP02-067");
    expect(state.cards[source].printedKeywords.sort()).toEqual(["combo", "unique"]);
    expect(stat(source, "power")).toBe(7000);
    for (const zone of Object.values(foe.field)) put(zone, "neutral", foe);
    expect(stat(source, "power")).toBe(5000);
    foe.retreat.push(foe.field.rear.pop()!);
    own.baseCards.push(own.field.rear.pop()!);
    expect(stat(source, "power")).toBe(5000);
  });

  it("BP02-100 counts only its own Humans and debuffs only the opposing rear", () => {
    const { state, own, foe, put, stat } = fixture();
    put(own.field.rear, "BP02-100");
    const target = put(foe.field.rear, "neutral", foe);
    const front = put(foe.field.vanguard, "neutral", foe);
    put(foe.retreat, "neutral", foe);
    put(own.retreat);
    put(own.retreat);
    state.cards[put(own.retreat)].features = ["机械"];
    expect([target, front].map(id => stat(id, "power"))).toEqual([4000, 5000]);
  });

  it.each(["PB02-021", "CB01-007"])("%s gives the Web bonus only in the opponent's turn", no => {
    const { state, own, put, stat, actor } = fixture();
    const source = put(own.field.rear, no);
    const target = put(own.field.vanguard);
    expect(state.cards[source].printedKeywords.sort()).toEqual(["counter", "unique"]);
    expect(stat(target, "power")).toBe(5000);
    state.activePlayer = actor === 0 ? 1 : 0;
    expect(stat(target, "power")).toBe(6000);
    state.cards[target].features = ["人类"];
    expect(stat(target, "power")).toBe(5000);
  });

  it.each(["PB02-021", "CB01-007"])("%s banishes an allied Human from retreat only once", no => {
    const { state, own, foe, put, actor } = fixture();
    const sourceCardId = put(own.baseCards, no);
    const targets = [put(own.retreat), put(own.retreat)];
    put(foe.retreat, "neutral", foe);
    state.cards[put(own.retreat)].features = ["机械"];
    const command = { type: "ACTIVATE_EFFECT", sourceCardId, effectId: "fleeting-illusion" } as const;
    const choice = play(state, command);
    expect(choice.decision).toMatchObject({ choices: targets });
    const done = answer(choice, targets[0]);
    expect(done.players[actor].void).toContain(targets[0]);
    expect(() => play(done, command)).toThrow();
  });

  it("PB02-020 placement gives both bonuses to the same allied battle character", () => {
    const { state, own, foe, put, actor } = fixture();
    const cardId = put(own.baseCards, "PB02-020");
    const target = put(own.field.rear);
    const other = put(own.field.vanguard);
    put(foe.field.rear, "neutral", foe);
    const triggers = collectTriggeredEffectsV2(state, [{ type: "CHARACTER_PLACED", actor, cardId, destination: "base", placementKind: "effect" }]);
    const choice = prepareTriggerResolutionV2(state, triggers).state;
    expect(choice.decision).toMatchObject({ choices: expect.arrayContaining([target, other]), max: 1 });
    if (choice.decision?.kind === "EFFECT_TARGETS") expect(choice.decision.choices).toHaveLength(2);
    const done = answer(choice, target);
    expect(effectiveValueV2(done, target, "range")).toBe(4);
    expect(effectiveValueV2(done, target, "power")).toBe(6000);
    expect(effectiveValueV2(done, other, "power")).toBe(5000);
  });

  it("SD05-015 requires discard before applying its once per turn debuff", () => {
    const { state, own, foe, put, actor } = fixture();
    const sourceCardId = put(own.field.rear, "SD05-015");
    const target = put(foe.field.rear, "neutral", foe);
    const command = { type: "ACTIVATE_EFFECT", sourceCardId, effectId: "annihilating-bifrost" } as const;
    expect(() => play(state, command)).toThrow();
    const hand = put(own.hand);
    put(own.hand);
    const done = answer(play(state, command), hand, target);
    expect(done.players[actor].retreat).toContain(hand);
    expect(effectiveValueV2(done, target, "power")).toBe(4000);
    expect(() => play(done, command)).toThrow();
  });

  it.each(["own", "enemy", "hand", "borrowed"])("SD06-014 draw then discard checks controller and prior zone (%s)", scenario => {
    const { state, own, foe, put, actor } = fixture();
    const source = put(scenario === "hand" ? own.hand : own.retreat, "SD06-014");
    const cause = scenario === "enemy" ? put(foe.field.rear, "neutral", foe)
      : put(own.field.rear, "neutral", scenario === "borrowed" ? foe : own);
    const initial = put(own.hand);
    const moved = applyAtomicOperationsV2(state, [{ kind: "BANISH", cardIds: [source] }], cause);
    const queue = collectTriggeredEffectsV2(moved.state, moved.events);
    if (scenario === "enemy" || scenario === "hand") {
      expect(queue).toEqual([]);
      return;
    }
    expect(queue.map(t => t.effectId)).toEqual(["to-the-rescue-draw"]);
    const choice = prepareTriggerResolutionV2(moved.state, queue).state;
    const drawn = choice.players[actor].hand.find(id => id !== initial)!;
    expect(drawn).toBeTruthy();
    const done = answer(choice, drawn);
    expect(done.players[actor].hand).toEqual([initial]);
    expect(done.players[actor].retreat).toContain(drawn);
  });
});
