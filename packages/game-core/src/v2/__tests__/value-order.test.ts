import { describe, expect, it } from "vitest";
import {
  applyAtomicOperationsV2, effectiveValueV2, expireTurnEffectsV2, hashStateV2, projectBattleViewV2,
  validateStateInvariantsV2, type GameStateV2, type ModifierStateV2,
} from "../index";
import { fixture, play } from "./expansionFixture";

function order(state: GameStateV2, stat: ModifierStateV2["type"], winner: number) {
  expect(validateStateInvariantsV2(state)).toEqual([]);
  const decision = state.decision;
  if (decision?.kind !== "ORDER_CONTINUOUS") throw Error("expected a pending " + stat + " choice");
  expect(decision.continuation.valueType).toBe(stat);
  expect(decision.actor).toBe(state.activePlayer);
  const effects = decision.continuation.currentEffects;
  const last = effects.find(e => e.value === winner);
  if (!last) throw Error("missing offered value " + winner);
  const cardIds = [...decision.choices.filter(id => id !== last.id), last.id];
  const command = { type: "ANSWER_DECISION", decisionId: decision.id, cardIds } as const;
  const result = play(state, command);
  expect(play(JSON.parse(JSON.stringify(state)), command)).toEqual(result);
  return result;
}

describe("301.41.d–p continuous changes", () => {
  it("BP02-098 and BP01-097 can both set R on the same move", () => {
    const { state, put, own, foe, actor } = fixture();
    const cardId = put(own.baseCards);
    put(own.field.flankLeft, "BP01-097");
    put(foe.field.rear, "BP02-098", foe);
    const pending = play(state, { type: "MOVE_BATTLE_BASE", cardId, from: "base", destination: "vanguard" });
    expect(projectBattleViewV2(pending, actor ? 0 : 1, hashStateV2(pending)).pendingDecision).toBeFalsy();
    for (const winner of [0, 3]) expect(effectiveValueV2(order(pending, "range", winner), cardId, "range")).toBe(winner);
  });

  it("a later BP01-030 covers SP01-040 until detached, then Lv follows R again", () => {
    const { state, own, put } = fixture();
    const target = put(own.baseCards, "SP01-040");
    const cardId = put(own.hand, "BP01-030");
    const linked = applyAtomicOperationsV2(state, [{ kind: "ATTACH", cardId, hostCardId: target }]).state;
    expect(effectiveValueV2(linked, target, "level")).toBe(6);
    const removed = applyAtomicOperationsV2(linked, [{ kind: "DETACH", cardId, destination: "retreat" }]).state;
    expect(effectiveValueV2(removed, target, "level")).toBe(3);
  });

  it("simultaneous recovery of two printed Lv sources in base is a controller choice", () => {
    const { state, own, put } = fixture();
    const target = put(own.baseCards, "SP01-040");
    const attachment = put(state.attachments[target] = [], "BP01-030");
    state.usage.suppressedCardIds = [target, attachment];
    const pending = expireTurnEffectsV2(state, true).state;
    for (const winner of [3, 6]) {
      const result = order(pending, "level", winner);
      expect(effectiveValueV2(result, target, "level")).toBe(winner);
      expect(result.decision).toBeNull();
    }
  });

  it("synthetic power sets wait for a choice before zero-power retreat, including a prior R-to-Lv dependency", () => {
    const { state, put, own, actor } = fixture();
    const target = put(own.field.vanguard, "SP01-040");
    const left = put(own.field.flankLeft, "BP02-037");
    const right = put(own.field.flankRight);
    const attachment = put(state.attachments[target] = [], "BP01-030");
    state.usage.suppressedCardIds = [left, right, target, attachment];
    for (const type of ["range", "power"] as const) {
      for (const sourceCardId of [left, right]) {
        state.modifiers.push({ id: type + sourceCardId, type, targetCardId: target, sourceCardId,
          duration: "while_source_present", mode: "replace", value: sourceCardId === left ? 0 : type === "power" ? 4000 : 2 });
      }
    }
    const pending = expireTurnEffectsV2(state, true).state;
    const levels = order(pending, "range", 2);
    const powers = order(levels, "level", 2);
    expect(powers.players[actor].field.vanguard).toContain(target);
    const saved = order(powers, "power", 4000);
    expect(effectiveValueV2(saved, target, "power")).toBe(4000);
    expect(effectiveValueV2(saved, target, "level")).toBe(2);
    expect(saved.players[actor].field.vanguard).toContain(target);
    expect(order(powers, "power", 0).players[actor].retreat).toContain(target);
  });

  it.each(["level", "power"] as const)("a turn set pauses only existing %s bonuses and restores them on expiry", type => {
    const { state, put, own } = fixture();
    const targetCardId = type === "power" ? put(own.field.vanguard) : put(own.baseCards, "SD03-004");
    const sourceCardId = put(own.field.flankLeft, "BP02-037");
    const change = { id: "set", type, sourceCardId, targetCardId, duration: "turn", mode: "replace", value: 7 } as const;
    const applied = applyAtomicOperationsV2(state, [{ kind: "ADD_MODIFIER", modifier: change }]).state;
    expect(effectiveValueV2(applied, targetCardId, type)).toBe(7);
    const extra = applyAtomicOperationsV2(applied, [{ kind: "ADD_MODIFIER", modifier: { ...change, id: "bonus", mode: "delta", value: 2 } }]).state;
    expect(effectiveValueV2(extra, targetCardId, type)).toBe(9);
    expect(effectiveValueV2(expireTurnEffectsV2(extra).state, targetCardId, type)).toBe(type === "power" ? 6000 : 5);
  });
});
