import { expireTurnEffectsV2 } from "../effects/atomicOps";
import { describe, expect, it } from "vitest";
import { accept, answer, fixture, play, trigger } from "./expansionFixture";
import { applyAtomicOperationsV2, collectTriggeredEffectsV2, effectiveKeywordsV2, effectiveValueV2, type GameStateV2, validateStateInvariantsV2 } from "../index";
import { attackBlockedV2, movementBlockedV2 } from "../battleTargetRules";
import { createSummonInspectorV2 } from "../summonRules";
import { inspectActivationV2 } from "../effects/activation";

const activate = (s: GameStateV2, sourceCardId: string, effectId: string) =>
  play(s, { type: "ACTIVATE_EFFECT", sourceCardId, effectId });

describe("PB02, EB01 and LP01 interactions", () => {
  it("payment by a controlled character returns it to the owner before the slot decision", () => {
    const { state, actor, own, foe, put } = fixture();
    const owner = actor === 0 ? 1 : 0;
    const cost = put(own.field.vanguard, "borrowed", foe);
    const cardId = put(own.hand);
    const pay = play(state, { type: "SUMMON_CHARACTER", cardId });
    const slot = play(pay, { type: "ANSWER_DECISION", decisionId: pay.decision!.id, cardIds: [cost] });
    expect(slot.decision?.kind).toBe("SUMMON_DESTINATION");
    expect(slot.players[owner].retreat).toContain(cost);
    expect(slot.players[actor].retreat).not.toContain(cost);
    expect(validateStateInvariantsV2(slot)).toEqual([]);
    const finished = play(slot, { type: "ANSWER_DECISION", decisionId: slot.decision!.id, cardIds: ["zone:vanguard"] });
    expect(finished.players[actor].field.vanguard).toEqual([cardId]);
    expect(validateStateInvariantsV2(finished)).toEqual([]);
  });

  it("counts attachment entry once and ignores a detachment within the same base", () => {
    const { state, own, put, putPrinted } = fixture();
    const watcher = putPrinted(own.field.vanguard, "SP01-016");
    const hostCardId = put(own.baseCards);
    const cardId = put(own.hand);
    const linked = applyAtomicOperationsV2(state, [{ kind: "ATTACH", cardId, hostCardId }]);
    const triggers = (r: typeof linked) => collectTriggeredEffectsV2(r.state, r.events).filter(t => t.sourceCardId === watcher);
    expect(triggers(linked)).toHaveLength(1);
    const detached = applyAtomicOperationsV2(linked.state, [{ kind: "DETACH", cardId, destination: "base" }]);
    expect(detached.trace[0].succeeded).toBe(true);
    expect(triggers(detached)).toEqual([]);
    const relink = applyAtomicOperationsV2(detached.state, [{ kind: "ATTACH", cardId, hostCardId }]);
    expect(triggers(relink)).toEqual([]);
  });

  it("001 can decline the second choice after paying and cannot pay twice", () => {
    const { state, own, actor, put, putPrinted } = fixture();
    const id = putPrinted(own.baseCards, "PB02-001");
    const links = state.attachments[id] = [] as string[];
    const first = put(links), second = put(own.hand), third = put(own.hand), cost = put(own.hand);
    const attach = (s: GameStateV2, cardId: string) => applyAtomicOperationsV2(s, [{ kind: "ATTACH", cardId, hostCardId: id }]);
    const two = attach(state, second);
    expect(collectTriggeredEffectsV2(two.state, two.events)).toHaveLength(0);
    const three = attach(two.state, third);
    const event = three.events.find(e => e.type === "CARD_ATTACHED")!;
    expect(event.previousAttachmentCount).toBe(2);
    const paid = answer(accept(trigger(three.state, event)), cost);
    expect(paid.players[actor].retreat).toContain(cost);
    expect(paid.decision?.kind).toBe("OPTIONAL_EFFECT");
    const declined = play(paid, { type: "ANSWER_DECISION", decisionId: paid.decision!.id, cardIds: ["skip"] });
    expect(declined.attachments[id]).toEqual([first, second, third]);
    expect(trigger(declined, event).decision).toBeNull();
    const detached = answer(accept(paid), first, "zone:rear");
    expect(detached.players[actor].field.rear).toEqual([first]);
    expect(detached.attachments[id]).toEqual([second, third]);
  });

  it("002 requires a matching character in the void and 005 only grants to a GOTG in front", () => {
    const { state, own, putPrinted } = fixture();
    const id = putPrinted(own.hand, "PB02-002");
    const front = putPrinted(own.field.vanguard, "PB02-007");
    putPrinted(own.field.rear, "PB02-005");
    expect(effectiveKeywordsV2(state, id)).not.toContain("counter");
    putPrinted(own.void, "PB02-012");
    expect(effectiveKeywordsV2(state, id)).toContain("counter");
    expect(effectiveKeywordsV2(state, front)).toContain("airRaid");
    state.cards[front].features = [];
    expect(effectiveKeywordsV2(state, front)).not.toContain("airRaid");
  });

  it("003 rescues only a defeated battle character, including after a control change", () => {
    const { state, actor, own, foe, putPrinted } = fixture();
    const ship = putPrinted(own.hand, "PB02-003");
    const fallen = putPrinted(foe.retreat, "PB02-007", foe);
    const e = { type: "CARDS_RETREATED", reason: "effect", cardIds: [fallen], fromFieldCardIds: [fallen] as string[],
      fromFieldZones: { [fallen]: "rear" }, previousControllers: { [fallen]: actor } } as const;
    expect(trigger(state, { ...e, cardIds: [fallen], effectController: actor }).decision).toBeNull();
    const after = answer(accept(trigger(state, { ...e, cardIds: [fallen], reason: "battle" })), "zone:vanguard");
    expect(after.attachments[ship]).toEqual([fallen]);
    expect(effectiveValueV2(after, ship, "power")).toBe(state.cards[ship].power + state.cards[fallen].level * 1000);
    expect(effectiveValueV2(after, ship, "range")).toBe(state.cards[ship].range + state.cards[fallen].level);
    expect(validateStateInvariantsV2(after)).toEqual([]);
  });

  it("004 is legal at exactly 6500 only by its ACTI", () => {
    const { state, actor, own, put, putPrinted } = fixture();
    const id = putPrinted(own.hand, "PB02-004");
    const front = put(own.field.vanguard);
    state.cards[front].power = 6501;
    expect(inspectActivationV2(state, actor, id, "count-me-in").ok).toBe(false);
    state.cards[front].power = 6500;
    expect(createSummonInspectorV2(state, actor)(id).ok).toBe(false);
    expect(answer(activate(state, id, "count-me-in"), "zone:rear").players[actor].field.rear).toEqual([id]);
  });

  it.each([true, false])("006 checks both the exact level and trait of the revealed top card (%s)", ok => {
    const { state, actor, own, putPrinted } = fixture();
    const id = putPrinted(own.baseCards, "PB02-006");
    const top = own.deck[0];
    Object.assign(state.cards[top], { cardNo: "test", features: ["银河护卫队"], level: ok ? 2 : 3 });
    const after = activate(state, id, "galaxy-scout");
    expect(after.players[actor][ok ? "hand" : "retreat"]).toEqual([top]);
    expect(after.players[actor].deck).not.toContain(top);
  });

  it("007 needs a second guardian on battle for the opponent lock, while 010 counts base Star-Lord", () => {
    const { state, own, foe, put, putPrinted, stat } = fixture();
    const lord = putPrinted(own.field.flankLeft, "PB02-007");
    const front = put(foe.field.vanguard, "test", foe);
    const rear = put(foe.field.rear, "test", foe);
    expect(movementBlockedV2(state, lord)).toBe(true);
    expect(attackBlockedV2(state, rear)).toBe(false);
    putPrinted(own.field.vanguard, "PB02-010");
    expect(movementBlockedV2(state, rear)).toBe(true);
    expect(attackBlockedV2(state, rear)).toBe(true);
    expect(stat(front, "range")).toBe(4);
    own.baseCards.push(own.field.flankLeft.pop()!);
    expect(stat(front, "range")).toBe(4);
    expect(movementBlockedV2(state, rear)).toBe(false);
    state.cards[lord].name = "other";
    expect(stat(front, "range")).toBe(2);
  });

  it("008 can recover a newly discarded guardian but not itself by name", () => {
    const { state, actor, own, putPrinted } = fixture();
    const id = putPrinted(own.baseCards, "PB02-008");
    const [first, second, third] = own.deck;
    for (const c of [first, second, third]) Object.assign(state.cards[c], { cardNo: "neutral", features: ["银河护卫队"], name: state.cards[id].name });
    state.cards[second].name = "other";
    const prompt = accept(trigger(state, { type: "CHARACTER_PLACED", actor, cardId: id, placementKind: "effect", destination: "base" }));
    expect(prompt.decision?.choices).toEqual([second]);
    expect(answer(prompt, second).players[actor].hand).toEqual([second]);
  });

  it("013 gains 1000 per Captain Marvel, can copy a once-only ability", () => {
    const { state, own, actor, putPrinted, stat } = fixture();
    const id = putPrinted(own.field.vanguard, "PB02-013");
    const copy = putPrinted(own.retreat, "PB02-016");
    putPrinted(own.retreat, "PB02-012");
    expect(stat(id, "power")).toBe(state.cards[id].power + 2000);
    const after = answer(activate(state, id, "binary-burst"), copy);
    expect(trigger(after, { type: "ATTACK_DECLARED", actor, attackerId: id, target: { kind: "breach", zone: "vanguard" } }).decision?.kind).toBe("OPTIONAL_EFFECT");
  });

  it.each([1, 2])("018 repeats deterministically and reopens only on matching level %i", level => {
    const { state, actor, own, foe, put, putPrinted } = fixture();
    const id = putPrinted(own.field.vanguard, "PB02-018");
    const cost = put(own.retreat);
    put(own.retreat);
    state.cards[cost].level = 1;
    const ids = [put(foe.baseCovered, "neutral", foe), put(foe.baseCovered, "neutral", foe)];
    for (const c of ids) state.cards[c].level = level;
    const choice = activate(state, id, "soul-resonance");
    expect(choice.decision?.choices).toEqual(own.retreat);
    const next = answer(choice, cost);
    expect(next).toEqual(answer(choice, cost));
    expect(next.randomState).not.toEqual(state.randomState);
    const enemy = next.players[actor === 0 ? 1 : 0];
    expect(enemy.void).toHaveLength(1);
    expect(enemy.baseCovered).toHaveLength(1);
    expect(inspectActivationV2(next, actor, id, "soul-resonance").ok).toBe(level === 1);
  });

  it.each(["EB01-014", "SP01-065"])("%s prunes five, selects a location, then retreats an enemy on the field", no => {
    const { state, actor, own, foe, put, putPrinted } = fixture();
    const id = putPrinted(own.hand, no);
    const cost = Array.from({ length: 5 }, () => put(own.retreat));
    const target = put(foe.baseCards, "neutral", foe);
    const paid = answer(activate(state, id, "web-reinforce"), ...cost);
    const placed = answer(paid, "zone:rear");
    expect(placed.players[actor].field.rear).toEqual([id]);
    expect(answer(placed, target).players[actor === 0 ? 1 : 0].retreat).toContain(target);
  });

  it("LP01-056 uses both discarded levels and expires the reduction at turn end (Chinese print)", () => {
    const { state, actor, own, foe, put, putPrinted } = fixture();
    const id = putPrinted(own.baseCards, "LP01-056");
    const target = put(foe.field.vanguard, "neutral", foe);
    for (const [i, c] of own.deck.slice(0, 2).entries()) Object.assign(state.cards[c], { level: i + 1, cardNo: "neutral" });
    const after = answer(trigger(state, { type: "CHARACTER_PLACED", actor, cardId: id, placementKind: "effect", destination: "base" }), target);
    expect(effectiveValueV2(after, target, "power")).toBe(2000);
    expect(after.modifiers.find(m => m.targetCardId === target)?.duration).toBe("turn");
    const expired = expireTurnEffectsV2(after).state;
    expect(effectiveValueV2(expired, target, "power")).toBe(5000);
    const left = applyAtomicOperationsV2(expired, [{ kind: "RETREAT", cardIds: [target] }]).state;
    expect(effectiveValueV2(left, target, "power")).toBe(5000);
  });
});
