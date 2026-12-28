import { describe, expect, it } from "vitest";
import { effectiveValueV2 } from "../index";
import { attackOpportunityLimitV2, hasKeywordV2 } from "../effects/keywords";
import { inspectActivationV2 } from "../effects/activation";
import { opponentOf } from "../effects/selectors";
import { fixture, play, answer, trigger, accept } from "./expansionFixture";

describe("BP02 separate trigger and combat timing", () => {
  it("080 the discarded Hela satisfies the condition and can be placed right away", () => {
    const { state, actor, own, putPrinted } = fixture();
    const cardId = putPrinted(own.baseCards, "BP02-080");
    putPrinted(own.retreat, "BP02-080");
    const hela = own.deck[0];
    Object.assign(state.cards[hela], { cardNo: "neutral", name: "海拉", features: ["阿斯加德"] });
    const step = accept(trigger(state, { type: "CHARACTER_PLACED", actor, cardId, destination: "base", placementKind: "effect" }));
    expect(step.decision).toMatchObject({ choiceKind: "field_location" });
    expect(answer(step, "zone:base").players[actor].baseCards).toEqual([cardId, hela]);
  });

  it.each([1, 2])("081 compares hand sizes at reveal, before covering, enemy has %i", count => {
    const { state, actor, own, foe, put, putPrinted } = fixture();
    const sourceCardId = putPrinted(own.field.vanguard, "BP02-081");
    const shown = putPrinted(own.hand, "BP02-071");
    for (let i = 0; i < count; i++) put(foe.hand, "neutral", foe);
    const activate = play(state, { type: "ACTIVATE_EFFECT", sourceCardId, effectId: "conversion-protocol" });
    const done = answer(activate, shown);
    expect(done.players[actor].baseCovered).toEqual([shown]);
    expect(done.players[actor].hand).toHaveLength(count - 1);
    expect(inspectActivationV2(done, actor, sourceCardId, "conversion-protocol").ok).toBe(false);
  });

  it.each([true, false])("082 a breach cannot trigger it and enemy BACK occupancy is respected (%s)", occupied => {
    const { state, actor, own, foe, put, putPrinted } = fixture();
    const attackerId = put(own.field.vanguard);
    putPrinted(state.attachments[attackerId] = [], "BP02-082");
    const cardId = put(foe.field.flankLeft, "neutral", foe);
    if (occupied) put(foe.field.rear, "neutral", foe);
    const attack = { type: "ATTACK_DECLARED" as const, actor, attackerId };
    expect(trigger(state, { ...attack, target: { kind: "breach", zone: "flankRight" } }).decision).toBeNull();
    const done = accept(trigger(state, { ...attack, target: { kind: "character", cardId } }));
    expect(done.players[actor].retreat).toEqual([own.deck[0]]);
    expect(done.players[opponentOf(actor)].field.rear).toEqual(occupied ? foe.field.rear : [cardId]);
  });

  it("083 increases a combo host's limit to three exactly once", () => {
    const { state, actor, own, foe, put, putPrinted } = fixture();
    const attackerId = put(own.field.vanguard);
    state.cards[attackerId].printedKeywords = ["combo"];
    putPrinted(state.attachments[attackerId] = [], "BP02-083");
    const targetId = put(foe.retreat, "neutral", foe);
    const payment = put(own.retreat);
    put(own.retreat);
    const win = { type: "CHARACTER_BATTLE_RESOLVED" as const, attackerId, targetId, winnerCardId: attackerId,
      defeatedCardIds: [targetId], tied: false, attackingPlayer: actor };
    expect(trigger(state, { ...win, winnerCardId: null, tied: true }).decision).toBeNull();
    const after = answer(accept(trigger(state, win)), payment);
    expect(attackOpportunityLimitV2(after, attackerId)).toBe(3);
    expect(trigger(after, win).decision).toBeNull();
  });

  it("085 battle loss returns Storm and boosts its power only after a legal placement", () => {
    const { state, actor, own, put, putPrinted } = fixture();
    const source = putPrinted(own.retreat, "BP02-085");
    const covered = put(own.baseCovered);
    const event = { type: "CARDS_RETREATED" as const, cardIds: [source], fromFieldCardIds: [source] };
    expect(trigger(state, { ...event, reason: "effect" }).decision).toBeNull();
    const after = answer(accept(trigger(state, { ...event, reason: "battle" })), covered, "zone:vanguard");
    expect(after.players[actor].field.vanguard).toEqual([source]);
    expect(effectiveValueV2(after, source, "power")).toBe(state.cards[source].power + 3000);
  });

  it("086 recovers a mutant only at own turn start", () => {
    const { state, actor, own, put, putPrinted } = fixture();
    putPrinted(own.baseCards, "BP02-086");
    const mutant = putPrinted(own.retreat, "BP02-085");
    put(own.retreat);
    expect(trigger(state, { type: "TURN_STARTED", actor: opponentOf(actor) }).decision).toBeNull();
    const choice = accept(trigger(state, { type: "TURN_STARTED", actor }));
    expect(choice.decision?.choices).toEqual([mutant]);
    expect(answer(choice, mutant).players[actor].deck[0]).toBe(mutant);
  });

  it("087 disables only the chosen enemy blocker", () => {
    const { state, actor, own, foe, put, putPrinted } = fixture();
    const attackerId = putPrinted(own.field.vanguard, "BP02-087");
    const enemy = putPrinted(foe.field.rear, "BP02-056", foe);
    const ally = putPrinted(own.field.rear, "BP02-056");
    const paid = put(own.retreat);
    const choose = accept(trigger(state, { type: "ATTACK_DECLARED", actor, attackerId,
      target: { kind: "breach", zone: "vanguard" } }));
    expect(choose.decision?.choices).not.toContain(ally);
    const done = answer(choose, enemy, paid);
    expect(hasKeywordV2(done, enemy, "intercept")).toBe(false);
    expect(hasKeywordV2(done, ally, "intercept")).toBe(true);
  });

  it.each([true, false])("090 detach resolves even when the retreat is empty, payment available %s", available => {
    const { state, actor, own, put, putPrinted } = fixture();
    const host = put(own.baseCards);
    const sourceCardId = putPrinted(state.attachments[host] = [], "BP02-090");
    const ids = available ? [put(own.retreat)] : [];
    const step = play(state, { type: "ACTIVATE_EFFECT", sourceCardId, effectId: "bot-clone" });
    const after = answer(step, "zone:flankRight", ...ids);
    expect(after.players[actor].field.flankRight).toEqual([sourceCardId]);
    expect(after.players[actor].void).toEqual(ids);
    expect(after.attachments[host] ?? []).toEqual([]);
  });
});
