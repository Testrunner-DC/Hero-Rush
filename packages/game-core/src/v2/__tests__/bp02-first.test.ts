import { describe, expect, it } from "vitest";
import { accept, answer, fixture, play, trigger } from "./expansionFixture";
import { effectiveValueV2, validateStateInvariantsV2, type GameStateV2 } from "../index";
import { inspectActivationV2 } from "../effects/activation";

function activate(state: GameStateV2, sourceCardId: string, effectId: string) {
  return play(state, { type: "ACTIVATE_EFFECT", sourceCardId, effectId });
}

describe("BP02 role and zone interactions", () => {
  it.each([4000, 4500])("BP02-001 compares after +1000, strictly below only (%i)", power => {
    const { state, own, foe, actor, putPrinted, put } = fixture();
    const id = putPrinted(own.field.vanguard, "BP02-001");
    const enemy = put(foe.baseCards, "neutral", foe);
    state.cards[enemy].power = power;
    const next = trigger(state, { type: "CARD_VALUE_CHANGED", targetCardId: enemy, sourceCardId: id, valueType: "power", delta: -500 });
    expect(effectiveValueV2(next, id, "power")).toBe(4500);
    expect(next.players[actor === 0 ? 1 : 0].void.includes(enemy)).toBe(power < 4500);
  });

  it.each([false, true])("BP02-003 reopens exactly one slot before/after activation (%s)", used => {
    const { state, own, actor, putPrinted, put } = fixture();
    const command = putPrinted(own.baseCards, "BP02-003");
    const guard = putPrinted(own.field.vanguard, "BP02-005");
    const parts: string[] = [];
    state.attachments[guard] = parts;
    for (let i = 0; i < 3; ++i) put(parts);
    const convert = (s: GameStateV2, n: number) => answer(activate(s, guard, "convert-armor"), parts[n], guard);
    const before = used ? convert(state, 0) : state;
    const grant = answer(activate(before, command, "thunderbolts-command"), guard);
    const after = convert(used ? grant : convert(grant, 0), 1);
    expect(effectiveValueV2(after, guard, "power")).toBe(12500);
    expect(inspectActivationV2(after, actor, guard, "convert-armor").ok).toBe(false);
    expect(validateStateInvariantsV2(after)).toEqual([]);
  });

  it("BP02-004 requires a weakness and only its own placement prunes a wing", () => {
    const { state, own, foe, actor, putPrinted, put } = fixture();
    const girl = putPrinted(own.hand, "BP02-004");
    const mutant = putPrinted(own.hand, "BP02-011");
    const wing = put(foe.field.flankRight, "neutral", foe);
    state.cards[wing].level = 3;
    put(own.field.vanguard); put(own.field.rear); put(own.field.flankRight);
    const next = answer(activate(state, girl, "mutant-rescue"), mutant, "zone:flankLeft");
    expect(next.decision?.choices).toEqual([wing]);
    expect(answer(next, wing).players[actor === 0 ? 1 : 0].void).toContain(wing);
    put(own.field.flankLeft);
    expect(inspectActivationV2(state, actor, girl, "mutant-rescue").ok).toBe(false);
  });

  it("BP02-008 ignores an ordinary move already taken but respects a card effect forbidding movement", () => {
    const { state, own, foe, actor, putPrinted, put } = fixture();
    const guard = putPrinted(own.field.rear, "BP02-008");
    const blocker = put(foe.field.vanguard, "neutral", foe);
    Object.assign(state.cards[blocker], { level: 2, printedKeywords: ["intercept"] });
    state.usage.movedCardIds.push(blocker);
    const next = answer(activate(state, guard, "dislodge-blocker"), blocker);
    expect(next.players[actor === 0 ? 1 : 0].baseCovered).toContain(blocker);
    state.usage.movementBlockedCardIds.push(blocker);
    expect(inspectActivationV2(state, actor, guard, "dislodge-blocker").ok).toBe(false);
  });

  it("BP02-013 both uses stack and a third activation is rejected", () => {
    const { state, own, actor, putPrinted, put, stat } = fixture();
    const id = putPrinted(own.baseCards, "BP02-013");
    const [a, b] = [put(own.retreat), put(own.retreat), put(own.retreat)];
    const once = answer(activate(state, id, "machine-recycle"), a);
    const twice = answer(activate(once, id, "machine-recycle"), b);
    expect(effectiveValueV2(twice, id, "range")).toBe(stat(id, "range") + 2);
    expect(inspectActivationV2(twice, actor, id, "machine-recycle").ok).toBe(false);
  });

  it.each(["zone:base", "zone:vanguard"])("BP02-017 recalculates the lowest yellow level after placement at %s", zone => {
    const { state, own, actor, putPrinted, put } = fixture();
    const source = putPrinted(own.field.rear, "BP02-017");
    const machine = put(own.hand);
    Object.assign(state.cards[machine], { level: 1, attribute: 2 });
    const choice = answer(activate(state, source, "machine-recruit"), zone);
    expect(choice.decision?.choices).toEqual([machine]);
    expect(answer(choice, machine).players[actor].retreat).toContain(machine);
  });

  it("BP02-020 may use the slot just vacated by its retreat cost", () => {
    const { state, own, actor, putPrinted, put } = fixture();
    const id = putPrinted(own.hand, "BP02-020");
    const mutant = putPrinted(own.field.flankLeft, "BP02-016");
    const attackerCardId = put(own.field.vanguard);
    put(own.field.flankRight); put(own.field.rear);
    const next = trigger(state, { type: "BREACH_HIT", attacker: actor, attackerCardId, defender: actor === 0 ? 1 : 0, rushCardId: own.rushDeck[0] });
    const location = answer(accept(next), mutant);
    expect(location.decision?.choices).toEqual(["zone:flankLeft"]);
    expect(answer(location, "zone:flankLeft").players[actor].field.flankLeft).toEqual([id]);
  });

  it.each([3, 4])("BP02-027 resolves placement then keeps the BP02-026 trigger earned in hand (BASE %i)", count => {
    const { state, own, foe, actor, putPrinted, put } = fixture();
    const id = putPrinted(own.field.rear, "BP02-027");
    const torch = putPrinted(own.hand, "BP02-026");
    const enemy = put(foe.field.vanguard, "neutral", foe);
    for (let i = 0; i < count; ++i) put(own.baseCovered);
    const location = answer(activate(state, id, "four-base-reveal"), torch);
    if (count === 3) {
      expect(location.players[actor].hand).toContain(torch);
      expect(effectiveValueV2(answer(location, enemy), enemy, "power")).toBe(4000);
      return;
    }
    expect(location.decision?.choices).toContain("zone:vanguard");
    const loss = answer(location, "zone:vanguard");
    expect(loss.players[actor].field.vanguard).toContain(torch);
    expect(loss.decision?.choices).toEqual([enemy]);
    const after = answer(loss, enemy);
    expect(effectiveValueV2(after, enemy, "power")).toBe(4000);
    expect(after.decision).toBeNull();
  });

  it("BP02-029 can redeploy the same character to its former slot", () => {
    const { state, own, actor, putPrinted } = fixture();
    const source = putPrinted(own.baseCards, "BP02-029");
    const ally = putPrinted(own.field.flankRight, "BP02-022");
    const choice = answer(activate(state, source, "fantastic-return"), ally);
    const next = answer(accept(choice), "zone:flankRight");
    expect(next.players[actor].field.flankRight).toEqual([ally]);
    expect(next.players[actor].hand).toEqual([]);
  });

  it("BP02-044 can attach its discarded Human, keeping chosen order", () => {
    const { state, own, putPrinted, put } = fixture();
    const id = putPrinted(own.field.vanguard, "BP02-044");
    const hand = put(own.hand);
    const retreat = put(own.retreat);
    const choice = answer(activate(state, id, "human-assembly"), hand);
    expect(answer(choice, hand, retreat).attachments[id]).toEqual([hand, retreat]);
  });

  it("BP02-049 swaps after discarding and leaves the stack at the same position", () => {
    const { state, own, actor, putPrinted, put } = fixture();
    const source = putPrinted(own.baseCards, "BP02-049");
    const first = put(own.hand);
    const second = put(own.hand);
    const plate = put(state.attachments[source] = []);
    const next = trigger(state, { type: "CHARACTER_PLACED", actor, cardId: source, destination: "base", placementKind: "summon" });
    const swap = answer(accept(next), first, second);
    const after = answer(swap, first);
    expect(after.players[actor].baseCards).toEqual([first]);
    expect(after.players[actor].retreat).toEqual([second, source]);
    expect(after.attachments[first]).toEqual([plate]);
    expect(validateStateInvariantsV2(after)).toEqual([]);
  });

  it("BP02-050 rejects cross-level pairs and allows reversed selection order", () => {
    const { state, own, foe, actor, putPrinted, put } = fixture();
    const source = putPrinted(own.field.rear, "BP02-050");
    const low = putPrinted(own.retreat, "BP02-045");
    const high = putPrinted(own.retreat, "BP02-001");
    const first = put(foe.field.vanguard, "neutral", foe);
    const second = put(foe.field.rear, "neutral", foe);
    state.cards[first].level = 3;
    state.cards[second].level = 6;
    const next = activate(state, source, "asgard-sacrifice");
    expect(() => answer(next, first, high)).toThrow("必须选择相同等级的角色");
    const after = answer(next, first, low);
    expect(after.players[actor].void).toEqual([source, low]);
    expect(after.players[actor === 0 ? 1 : 0].void).toEqual([first]);
  });
});
