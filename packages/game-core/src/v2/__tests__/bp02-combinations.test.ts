import { readFileSync } from "node:fs";
import type { CardDatabase } from "../../types/card";
import { describe, expect, it } from "vitest";
import { effectiveValueV2 as value, type GameStateV2 } from "../index";
import { fixture, play, answer, trigger, accept } from "./expansionFixture";

function placed(s: GameStateV2, cardId: string) {
  return trigger(s, { type: "CHARACTER_PLACED", actor: s.activePlayer, cardId, placementKind: "effect",
    destination: s.players[s.activePlayer].baseCards.includes(cardId) ? "base" : "vanguard" });
}
function attack(s: GameStateV2, attackerId: string) {
  return trigger(s, { type: "ATTACK_DECLARED", actor: s.activePlayer, attackerId, target: { kind: "breach", zone: "vanguard" } });
}

describe("BP02 multi-step resolution", () => {
  it.each(["empty", "holding", "unique"])("012 flips before checking for a draw (%s)", mode => {
    const { state, own, actor, put } = fixture();
    const id = put(own.field.vanguard, "BP02-012");
    const cover = put(own.baseCovered, mode === "unique" ? "BP02-012" : "neutral");
    if (mode === "holding") put(own.hand);
    const after = answer(accept(placed(state, id)), cover).players[actor];
    expect(after.baseCovered).toEqual(mode === "unique" ? [cover] : []);
    expect(after.hand).toHaveLength(mode === "empty" ? 2 : own.hand.length);
  });

  it("028 references a Lv1 in the void without moving it or allowing a second grant", () => {
    const { state, own, actor, put } = fixture();
    const cardId = put(own.baseCards, "BP02-028");
    const ref = put(own.void);
    Object.assign(state.cards[ref], { level: 1, power: 1500 });
    put(own.void);
    const moved = play(state, { type: "MOVE_BATTLE_BASE", from: "base", destination: "vanguard", cardId });
    expect(moved.decision?.choices).toEqual([ref]);
    const done = answer(moved, ref);
    expect(done.players[actor].void).toEqual(own.void);
    expect(value(done, cardId, "power")).toBe(6500);
    expect(trigger(done, { type: "BATTLE_BASE_MOVED", actor, cardId, from: "base", destination: "vanguard" }).decision).toBeNull();
  });

  it.each([true, false])("033 pays to deck bottom, then prunes only eligible enemies (%s)", available => {
    const { state, actor, own, foe, put } = fixture();
    const sourceCardId = put(own.field.vanguard, "BP02-033");
    const cost = put(own.void);
    const target = put(foe.field.rear, "neutral", foe);
    const invalid = put(foe.baseCards, "neutral", foe);
    state.cards[invalid].level = 2;
    if (available) state.cards[target].level = 3;
    const command = { type: "ACTIVATE_EFFECT", sourceCardId, effectId: "end-of-time" } as const;
    const choice = play(state, command);
    expect(() => answer(choice, cost, invalid)).toThrow();
    const next = answer(choice, cost, ...(available ? [target] : []));
    expect(next.players[actor].deck.at(-1)).toBe(cost);
    expect(next.players[1 - actor].void).toEqual(available ? [target] : []);
    const done = trigger(next, { type: "END_TRIGGERS_PROCESSED", actor: actor ? 0 : 1 });
    expect(done.players[actor].hand).toContain(sourceCardId);
  });

  it.each([true, false])("036 covers a card even without a legal enemy (%s)", available => {
    const { state, actor, own, foe, put } = fixture();
    const source = put(own.baseCards, "BP02-036");
    const target = put(available ? foe.field.rear : foe.baseCards, "neutral", foe);
    const next = accept(placed(state, source));
    const done = available ? answer(next, target) : next;
    expect(done.players[actor].baseCovered).toEqual([own.deck[0]]);
    expect(value(done, target, "power")).toBe(available ? 3000 : 5000);
  });

  it("039 offers the discarded Human as a new target after a real move and restore", () => {
    const { state, own, actor, put } = fixture();
    const cardId = put(own.baseCards, "BP02-039");
    const cost = put(own.hand);
    state.cards[cost].level = 3;
    const invalid = put(own.retreat);
    const moved = play(state, { type: "MOVE_BATTLE_BASE", cardId, from: "base", destination: "vanguard" });
    const next = answer(accept(moved), cost);
    expect(next.players[actor].retreat).toContain(cost);
    expect(next.decision?.choices).toEqual([cost]);
    expect(() => answer(next, invalid)).toThrow();
    const done = answer(JSON.parse(JSON.stringify(next)), cost);
    expect(done.players[actor].hand).toEqual([cost]);
    expect(done.players[actor].retreat).toEqual([invalid]);
  });

  it("057 ignores covered Humans and loses both the outnumbered bonus and one R after retreat", () => {
    const { state, own, actor, foe, put, stat } = fixture();
    const cardId = put(own.field.vanguard, "BP02-057");
    put(own.baseCovered);
    const target = put(foe.field.rear, "neutral", foe);
    state.cards[target].range = 4;
    put(foe.field.vanguard, "neutral", foe);
    const event = { type: "CHARACTER_SUMMONED", actor, cardId, destination: "vanguard", paymentCardIds: [] as string[], summonKind: "action" } as const;
    expect(stat(cardId, "range")).toBe(4);
    expect(trigger(state, event).decision).toBeNull();
    put(own.baseCards);
    const pending = trigger(state, event);
    expect(pending.decision?.choices).toEqual([target]);
    const done = answer(pending, target);
    expect(done.players[1 - actor].retreat).toContain(target);
    expect(value(done, cardId, "range")).toBe(2);
  });

  it.each([0, 1, 2])("066 cannot count a future vacancy toward the two covers (%i free)", free => {
    const { state, own, actor, put } = fixture();
    const sourceCardId = put(own.baseCards, "BP02-066");
    for (let i = 0; i < 5 - free; i++) put(own.baseCovered);
    const run = () => play(state, { type: "ACTIVATE_EFFECT", sourceCardId, effectId: "sleight-of-hand" });
    if (!free) return expect(run).toThrow();
    const after = run().players[actor];
    expect(after.deck).toEqual(own.deck.slice(free));
    expect(after.baseCovered).toEqual([...own.baseCovered, ...own.deck.slice(0, free)]);
    expect(after.hand).toEqual(free === 2 ? [sourceCardId] : []);
  });

  it("068 gains the discarded character's power on each attack", () => {
    const { state, own, put } = fixture();
    const source = put(own.field.vanguard, "BP02-068");
    const costs = [put(own.hand), put(own.hand)];
    for (const id of costs) Object.assign(state.cards[id], { power: 1500, level: 3 });
    const invalid = put(own.hand);
    const next = accept(attack(state, source));
    expect(() => answer(next, invalid)).toThrow();
    const done = answer(accept(attack(answer(next, costs[0]), source)), costs[1]);
    expect(value(done, source, "power")).toBe(8000);
  });

  it("070 recovers only a level six Captain America and prunes the source", () => {
    const { state, own, actor, put } = fixture();
    const source = put(own.baseCards, "BP02-070");
    const target = put(own.retreat);
    Object.assign(state.cards[target], { level: 6, name: "「测试」美国队长" });
    state.cards[put(own.retreat)].name = "美国队长";
    state.cards[put(own.retreat)].level = 6;
    const pending = accept(placed(state, source));
    expect(pending.decision?.choices).toEqual([target]);
    const after = answer(pending, target).players[actor];
    expect(after.hand).toEqual([target]);
    expect(after.void).toEqual([source]);
  });

  it("079 counts face-up Asgard characters only, including itself in base", () => {
    const { state, own, foe, put } = fixture();
    const source = put(own.baseCards, "BP02-079");
    const target = put(foe.field.rear, "neutral", foe);
    for (const id of [source, put(own.baseCards), put(own.baseCovered), put(state.attachments[source] = [])])
      state.cards[id].features = ["阿斯加德"];
    expect(value(answer(placed(state, source), target), target, "power")).toBe(3000);
  });

  it("088 uses attacker power, not the pruned character's power, only once", () => {
    const { state, own, actor, foe, put } = fixture();
    const source = put(own.field.vanguard, "BP02-088");
    state.cards[source].power = 2000;
    const cost = put(own.retreat);
    put(own.retreat);
    const target = put(foe.field.rear, "neutral", foe);
    const paid = answer(accept(attack(state, source)), cost);
    expect(paid.players[actor].void).toEqual([cost]);
    const done = answer(paid, target);
    expect(value(done, target, "power")).toBe(3000);
    expect(attack(done, source).decision).toBeNull();
  });

  it("089 stacks actual gains but ignores recalculation, decreases and allies below threshold", () => {
    const { state, own, put } = fixture();
    const source = put(own.field.vanguard, "BP02-089");
    const ally = put(own.field.rear);
    const weak = put(own.field.flankLeft);
    state.cards[ally].power = 3000;
    state.cards[weak].power = 2500;
    const gain = { type: "CARD_VALUE_CHANGED", sourceCardId: ally, targetCardId: source, valueType: "power", delta: 500 } as const;
    for (const event of [{ ...gain, adjustmentOnly: true as const }, { ...gain, delta: -500 }, { ...gain, targetCardId: ally }])
      expect(value(trigger(state, event), ally, "range")).toBe(3);
    const done = trigger(trigger(state, gain), gain);
    expect([source, ally, weak].map(id => value(done, id, "range"))).toEqual([5, 5, 3]);
  });

  it("SD03-008 raises 089 across 3000 with the second payment and triggers R only on qualifying allies", () => {
    const { state, own, put } = fixture();
    const sourceCardId = put(own.field.vanguard, "SD03-008");
    const target = put(own.field.rear, "BP02-089");
    Object.assign(state.cards[target], { power: 2000, range: 1 });
    const costs = [put(own.baseCovered), put(own.baseCovered)];
    const boost = (s: GameStateV2, cost: string) => answer(play(s, {
      type: "ACTIVATE_EFFECT", sourceCardId, effectId: "freedom-inspiration",
    }), cost, target);
    const first = boost(state, costs[0]);
    expect(value(first, target, "power")).toBe(2500);
    expect(value(first, target, "range")).toBe(1);
    expect(value(first, sourceCardId, "range")).toBe(4);
    const done = boost(JSON.parse(JSON.stringify(first)), costs[1]);
    expect(value(done, target, "power")).toBe(3000);
    expect(value(done, target, "range")).toBe(2);
    expect(value(done, sourceCardId, "range")).toBe(5);
  });

  it("093 applies to actual Doom prints, including alternate art, and excludes Drax", () => {
    const { state, put, own, stat } = fixture();
    const bot = put(own.field.rear, "BP02-093");
    Object.assign(state.cards[bot], { name: "毁灭机器人", range: 0 });
    const ally = put(own.field.flankRight);
    const { cards } = JSON.parse(readFileSync(new URL("../../../../../public/cards.json", import.meta.url), "utf8")) as CardDatabase;
    const expected = ["BP02-032", "BP02-036", "BP02-071", "BP02-076", "BP02-077", "BP02-081", "BP02-082",
      "BP02-083", "BP02-090", "BP02-091", "BP02-092", "BP02-093", "TB01-001", "TB01-001（金）", "TB01-001（银）"];
    const affected = cards.filter(c => {
      if (c.card_type !== 1) return false;
      // R5 makes a replacement observable even when printed and effective R coincide.
      Object.assign(state.cards[ally], { name: c.name, range: 5 });
      return stat(ally, "range") === 1;
    });
    expect(affected.map(c => c.card_no).sort()).toEqual(expected);
  });

  it("093 counts printed R0, excludes Destroyer, and lets the controller order competing range changes", () => {
    const { state, own, actor, put, stat } = fixture();
    const bot = put(own.field.rear, "BP02-093");
    Object.assign(state.cards[bot], { name: "毁灭机器人", range: 0 });
    const drax = put(own.field.flankRight);
    Object.assign(state.cards[drax], { name: "「毁灭者」德拉克斯", range: 0 });
    put(own.field.flankLeft, "BP01-097");
    const cardId = put(own.baseCards);
    state.cards[cardId].name = "毁灭博士";
    expect(stat(bot, "range")).toBe(2);
    expect(stat(drax, "range")).toBe(0);
    const pending = play(state, { type: "MOVE_BATTLE_BASE", from: "base", destination: "vanguard", cardId });
    const d = pending.decision;
    if (d?.kind !== "ORDER_CONTINUOUS") throw Error("expected range ordering");
    expect(d.actor).toBe(actor);
    const results = [d.choices, [...d.choices].reverse()].map(cardIds =>
      value(play(JSON.parse(JSON.stringify(pending)), { type: "ANSWER_DECISION", decisionId: d.id, cardIds }), cardId, "range"));
    expect(results.sort()).toEqual([2, 3]);
  });

  it("096 uses R of the pruned Lv2 hand card and cannot select an enemy base", () => {
    const { state, own, actor, foe, put } = fixture();
    const source = put(own.baseCards, "BP02-096");
    const cost = put(own.hand);
    Object.assign(state.cards[cost], { level: 2, range: 3 });
    state.cards[put(own.hand)].level = 3;
    const target = put(foe.field.rear, "neutral", foe);
    put(foe.baseCards, "neutral", foe);
    const pending = accept(placed(state, source));
    expect(pending.decision?.choices).toEqual([cost]);
    const paid = answer(pending, cost);
    expect(paid.players[actor].void).toEqual([cost]);
    expect(paid.decision?.choices).toEqual([target]);
    expect(value(answer(paid, target), target, "power")).toBe(2000);
  });

  it("099 completes its optional recovery before 097 resolves the allied entry once", () => {
    const { state, own, actor, put } = fixture();
    const watcher = put(own.field.vanguard, "BP02-097");
    const sourceCardId = put(own.hand, "BP02-099");
    const target = put(own.void);
    state.cards[target].level = 3;
    put(own.void);
    const command = { type: "ACTIVATE_EFFECT", sourceCardId, effectId: "dimensional-interference" } as const;
    const placedInBase = play(state, command);
    expect(placedInBase.players[actor].baseCards).toEqual([sourceCardId]);
    const choice = accept(placedInBase);
    expect(choice.decision?.choices).toEqual([target]);
    const done = accept(answer(choice, target));
    expect(done.players[actor].hand).toEqual([target]);
    expect(done.players[actor].baseCovered).toEqual([own.deck[0]]);
    expect(value(done, watcher, "power")).toBe(3000);
    expect(placed(done, sourceCardId).decision).toBeNull();
    for (let i = 0; i < 6; i++) put(own.baseCovered);
    expect(() => play(state, command)).toThrow();
  });
});
