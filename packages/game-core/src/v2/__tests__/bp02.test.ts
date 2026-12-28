import { describe, expect, it } from "vitest";
import { applyAtomicOperationsV2, collectTriggeredEffectsV2, effectiveValueV2 } from "../index";
import { fixture, play, answer, trigger, accept } from "./expansionFixture";

describe("BP02 / PB02 cross-effects", () => {
  it("BP02-035 moves a fresh or already moved character, preserves the normal quota and chains BP02-038 only once", () => {
    const { state, actor, put, own, foe } = fixture();
    const sourceCardId = put(own.field.rear, "BP02-035");
    const ally = put(own.baseCards);
    const blocked = put(own.field.flankLeft);
    state.usage.enteredThisTurn.push(sourceCardId);
    state.usage.movedCardIds.push(ally);
    state.usage.movementBlockedCardIds.push(blocked);
    const cost = put(own.hand, "BP02-038");
    own.deck.unshift(own.hand.pop()!);
    for (let i = 0; i < 3; i++) put(foe.baseCovered, "neutral", foe);
    const command = { type: "ACTIVATE_EFFECT", sourceCardId, effectId: "grapple-arrow" } as const;
    expect(state.cards[sourceCardId].printedKeywords).toContain("unique");
    const choice = play(state, command);
    expect(choice.decision?.choices).toEqual(expect.arrayContaining([sourceCardId, ally]));
    expect(choice.decision?.choices).not.toContain(blocked);
    expect(() => answer(choice, blocked, "zone:base")).toThrow();
    for (const [target, zone] of [[ally, "vanguard"], [sourceCardId, "base"]]) {
      const moved = answer(choice, target, "zone:" + zone);
      const done = accept(JSON.parse(JSON.stringify(moved)));
      const self = done.players[actor];
      expect(zone === "base" ? self.baseCards : self.field.vanguard).toContain(target);
      expect(self.retreat).toContain(cost);
      expect(done.players[1 - actor].baseCovered).toHaveLength(1);
      expect(done.usage.movedCardIds).toEqual([ally]);
      expect(() => play(done, command)).toThrow();
    }
  });

  it("BP02-035 still discards when no move is legal and consumes its own activation", () => {
    const { state, actor, put, own } = fixture();
    const sourceCardId = put(own.baseCards, "BP02-035");
    state.usage.movementBlockedCardIds.push(sourceCardId);
    const command = { type: "ACTIVATE_EFFECT", sourceCardId, effectId: "grapple-arrow" } as const;
    const next = play(state, command);
    expect(next.decision).toBeNull();
    expect(next.players[actor].retreat).toEqual([own.deck[0]]);
    expect(next.players[actor].baseCards).toContain(sourceCardId);
    expect(() => play(next, command)).toThrow();
  });

  it("BP02-062 sees detach to retreat exactly once and ignores detach to hand", () => {
    const { state, put, own, foe } = fixture();
    const host = put(own.baseCards);
    const cardId = put(state.attachments[host] = [], "BP02-062");
    put(foe.baseCards, "neutral", foe);
    for (const destination of ["hand", "retreat"] as const) {
      const moved = applyAtomicOperationsV2(state, [{ kind: "DETACH", cardId, destination }]);
      const effects = collectTriggeredEffectsV2(moved.state, moved.events);
      expect(effects).toHaveLength(destination === "hand" ? 0 : 1);
    }
  });

  it("BP02-006 drains an entering enemy once and never benefits from a departed target", () => {
    const { state, actor, put, own, foe } = fixture();
    const self = put(own.field.rear, "BP02-006");
    const cardId = put(foe.baseCards, "neutral", foe);
    const event = { type: "CHARACTER_PLACED", actor: actor ? 0 : 1, cardId, destination: "base", placementKind: "effect" } as const;
    const done = trigger(state, event);
    expect(effectiveValueV2(done, cardId, "power")).toBe(4000);
    expect(effectiveValueV2(trigger(done, event), self, "power")).toBe(6000);
    foe.retreat.push(foe.baseCards.pop()!);
    expect(effectiveValueV2(trigger(state, event), self, "power")).toBe(5000);
  });

  it.each(["BP02-055", "BP02-084"])("%s requires a summon, not just placement", cardNo => {
    const { state, actor, put, own, foe } = fixture();
    const cardId = put(own.baseCards, cardNo);
    const wanted = put(own.retreat);
    Object.assign(state.cards[wanted], { attribute: 6, level: 5 });
    state.cards[put(own.retreat)].level = 5;
    state.cards[put(own.retreat)].attribute = 6;
    put(foe.baseCovered, "neutral", foe);
    expect(collectTriggeredEffectsV2(state, [{ type: "CHARACTER_PLACED", actor, cardId, destination: "base", placementKind: "effect" }])).toHaveLength(0);
    const next = trigger(state, { type: "CHARACTER_SUMMONED", actor, cardId, destination: "base", summonKind: "action", paymentCardIds: [] });
    if (cardNo === "BP02-055") {
      const choice = accept(next);
      expect(choice.decision?.choices).toEqual([wanted]);
      expect(answer(choice, wanted).players[actor].hand).toEqual([wanted]);
    } else {
      expect(next.players[actor].hand).toEqual([own.deck[0]]);
      expect(next.players[1 - actor].baseCovered).toHaveLength(0);
    }
  });

  it("BP02-060 discards first, then returns to the top before BP02-062 resolves", () => {
    const { state, actor, put, own, foe } = fixture();
    const self = put(own.retreat, "BP02-060");
    const cost = put(own.hand, "BP02-062");
    own.deck.unshift(own.hand.pop()!);
    const target = put(foe.baseCards, "neutral", foe);
    expect(collectTriggeredEffectsV2(state, [{ type: "CARDS_DISCARDED", cardIds: [self] }])).toHaveLength(0);
    const next = accept(trigger(state, { type: "CARDS_RETREATED", reason: "effect", cardIds: [self], fromFieldCardIds: [self] }));
    expect(next.players[actor].deck[0]).toBe(self);
    expect(next.players[actor].retreat).toEqual([cost]);
    expect(effectiveValueV2(answer(next, target), target, "power")).toBe(4000);
  });

  it("BP02-062 also resolves on hand limit, which BP02-038 ignores", () => {
    const { state, actor, put, own, foe } = fixture();
    const cardIds = [put(own.retreat, "BP02-062"), put(own.retreat, "BP02-038")];
    const target = put(foe.baseCards, "neutral", foe);
    put(foe.baseCovered, "neutral", foe);
    const next = trigger(state, { type: "CARDS_DISCARDED_TO_LIMIT", actor, cardIds });
    const done = answer(next, target);
    expect(effectiveValueV2(done, target, "power")).toBe(4000);
    expect(done.decision).toBeNull();
  });

  it("BP02-098 makes the opposing front eligible for BP02-065, with a level ceiling", () => {
    const { state, actor, put, own, foe, stat } = fixture();
    const ice = put(own.field.rear, "BP02-098");
    const target = put(foe.field.vanguard, "neutral", foe);
    const high = put(foe.field.flankRight, "neutral", foe);
    Object.assign(state.cards[high], { level: 5, range: 0 });
    const cardId = put(own.baseCards, "BP02-065");
    expect([stat(ice, "power"), stat(target, "range")]).toEqual([3500, 0]);
    const choice = accept(trigger(state, { type: "CHARACTER_PLACED", actor, cardId, destination: "base", placementKind: "effect" }));
    expect(choice.decision?.choices).toEqual([target]);
    const done = answer(choice, target);
    expect(done.players[1 - actor].retreat).toContain(target);
    expect(done.players[actor].retreat).toEqual([own.deck[0]]);
  });

  it("BP02-019 uses all battle characters for X but only grants R to Lv4+ Machines", () => {
    const { put, own, stat, state } = fixture();
    const self = put(own.field.rear, "BP02-019");
    const low = put(own.field.flankLeft);
    const human = put(own.field.flankRight);
    state.cards[low].level = 3;
    state.cards[human].features = ["人类"];
    const base = put(own.baseCards);
    expect([self, low, human, base].map(id => stat(id, "range"))).toEqual([6, 3, 3, 3]);
  });

  it("BP02-095 and PB02-014 switch at exactly five hand cards and two base cards", () => {
    const { state, actor, put, own, stat } = fixture();
    const hand = put(own.field.vanguard, "BP02-095");
    const base = put(own.field.rear, "PB02-014");
    const values = (id: string) => [stat(id, "range"), stat(id, "power")];
    expect(state.cards[hand].printedKeywords).toContain("intercept");
    for (let i = 0; i < 5; i++) put(own.hand);
    put(own.baseCards);
    put(own.baseCovered);
    expect(values(hand)).toEqual([8, 5000]);
    expect(values(base)).toEqual([5, 5000]);
    state.activePlayer = actor ? 0 : 1;
    expect(values(hand)).toEqual([3, 10000]);
    put(own.hand);
    put(own.baseCovered);
    expect(values(hand)).toEqual([3, 5000]);
    expect(values(base)).toEqual([3, 8000]);
  });
});
