import { describe, expect, it } from "vitest";
import { accept, answer, fixture, play, trigger } from "./expansionFixture";
import { baseCardCount, cardsInBase, occupiedBaseSlots } from "../effects/baseCards";
import { validateStateInvariantsV2 } from "../index";

describe("301.25.k/o BASE cards and capacity", () => {
  it("PB02-014 counts an attached card by its host's zone and controller", () => {
    const { state, own, foe, actor, put, stat } = fixture();
    const hero = put(own.field.vanguard, "PB02-014");
    const host = put(own.baseCards);
    const set = put(own.baseCovered);
    put(state.attachments[hero] = []);
    expect(stat(hero, "range")).toBe(5);
    const captured = put(state.attachments[host] = [], "neutral", foe);
    expect(cardsInBase(state, actor)).toEqual([host, set, captured]);
    expect(baseCardCount(state, actor)).toBe(3);
    expect(occupiedBaseSlots(state, actor)).toBe(2);
    expect(stat(hero, "range")).toBe(3);
    expect(stat(hero, "power")).toBe(8000);
  });

  it("BP02-047 counts attachments when comparing a revealed level, not as reveal choices", () => {
    const { state, own, actor, put, putPrinted } = fixture();
    const id = putPrinted(own.baseCards, "BP02-047");
    const covered = put(own.baseCovered);
    state.cards[covered].level = 3;
    put(state.attachments[id] = []);
    const choice = play(state, { type: "ACTIVATE_EFFECT", sourceCardId: id, effectId: "base-discovery" });
    expect(choice.decision?.choices).toEqual([covered]);
    expect(answer(choice, covered).players[actor].baseCards).toEqual([id, covered]);
  });

  it("BP02-027 reaches four BASE cards through a stack occupying only two slots", () => {
    const { state, own, actor, put, putPrinted } = fixture();
    const id = putPrinted(own.field.rear, "BP02-027");
    const host = put(own.baseCards);
    put(own.baseCovered);
    put(state.attachments[host] = []);
    put(state.attachments[host]);
    const character = put(own.hand);
    const choice = play(state, { type: "ACTIVATE_EFFECT", sourceCardId: id, effectId: "four-base-reveal" });
    const zone = answer(choice, character);
    expect(answer(zone, "zone:vanguard").players[actor].field.vanguard).toEqual([character]);
  });

  it("SD03-002 counts attachments entering together with the moving character", () => {
    const { state, own, foe, actor, put, putPrinted } = fixture();
    const source = putPrinted(own.field.vanguard, "SD03-002");
    const wing = put(foe.field.flankLeft, "neutral", foe);
    const attachment = put(state.attachments[wing] = [], "neutral", foe);
    put(foe.baseCovered, "neutral", foe);
    put(foe.baseCovered, "neutral", foe);
    const prompt = trigger(state, { type: "CHARACTER_PLACED", actor, cardId: source, destination: "vanguard", placementKind: "summon" });
    const next = answer(prompt, wing);
    const enemy = next.players[actor === 0 ? 1 : 0];
    expect(enemy.baseCovered).toContain(wing);
    expect(enemy.retreat).toContain(attachment);
  });

  it("SD01-005 retreats attached cards without removing their host or double-counting followers", () => {
    const { state, own, actor, put, putPrinted } = fixture();
    const id = putPrinted(own.field.rear, "SD01-005");
    const host = put(own.baseCards);
    const a = put(state.attachments[host] = []);
    const b = put(state.attachments[host]);
    const prompt = trigger(state, { type: "CHARACTER_SUMMONED", actor, cardId: id, destination: "rear", paymentCardIds: [], summonKind: "action" });
    const next = answer(accept(prompt), a, b);
    expect(next.players[actor].retreat).toEqual([a, b]);
    expect(next.players[actor].hand).toHaveLength(2);
    expect(next.players[actor].baseCards).toEqual([host]);
    expect(validateStateInvariantsV2(next)).toEqual([]);
  });

  it("PB01-009 allows six out of seven cards and retains the occupied-slot restriction", () => {
    const { state, own, actor, put, putPrinted } = fixture();
    const id = putPrinted(own.hand, "PB01-009");
    const host = put(own.baseCards);
    const stack: string[] = state.attachments[host] = [];
    for (let n = 0; n < 6; n++) put(stack);
    const action = { type: "ACTIVATE_EFFECT", sourceCardId: id, effectId: "divine-descent-hulk" } as const;
    const choice = play(state, action);
    const next = answer(choice, ...stack, "zone:base");
    expect(next.players[actor].baseCards).toEqual([host, id]);
    expect(next.players[actor].retreat).toEqual(stack);
    for (let n = 0; n < 5; n++) put(own.baseCovered);
    const full = play(state, action);
    expect(() => answer(full, ...stack, "zone:base")).toThrow();
    expect(answer(full, ...stack, "zone:vanguard").players[actor].field.vanguard).toEqual([id]);
  });
});
