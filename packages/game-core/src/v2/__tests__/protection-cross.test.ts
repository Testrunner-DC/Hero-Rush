import { describe, expect, it } from "vitest";
import { fixture } from "./expansionFixture";
import { applyAtomicOperationsV2 } from "../effects/atomicOps";
import { inspectActivationV2 } from "../effects/activation";
import { attackBlockedV2, movementBlockedV2 } from "../battleTargetRules";
import { effectTargetFilter } from "../effects/targeting";
import { effectiveKeywordsV2 } from "../effects/effectiveValues";
import { validateStateInvariantsV2 } from "../index";

describe("protection changes during play", () => {
  it.each([
    ["SD02-003", "rear", "vanguard", "power", -500],
    ["SD03-011", "vanguard", "flankLeft", "power", -1000],
    ["SD04-016", "vanguard", "rear", "level", -2],
    ["BP02-034", "flankLeft", "vanguard", "power", 2000],
    ["BP01-082", "rear", "vanguard", "power", -500],
  ] as const)("%s checks effective level before and after attachment", (no, from, to, type, change) => {
    const { state, foe, own, stat, put, putPrinted } = fixture();
    const target = put(own.field[to]);
    const source = putPrinted(foe.field[from], no, foe);
    const cards = state.attachments[target] = [] as string[];
    putPrinted(cards, "BP02-083");
    const level = stat(source, "level");
    while (cards.length < level) put(cards);
    const base = state.cards[target][type];
    expect(effectTargetFilter(state, source)(target)).toBe(false);
    expect(stat(target, type)).toBe(base);
    putPrinted(state.attachments[source] = [], "BP02-053", foe);
    expect(stat(source, "level")).toBe(level + 1);
    expect(effectTargetFilter(state, source)(target)).toBe(true);
    expect(stat(target, type)).toBe(base + change);
    put(cards);
    expect(stat(target, type)).toBe(base);
    expect(validateStateInvariantsV2(state)).toEqual([]);
  });

  it("PB02-007 blocks both actions only while the enemy rear is unprotected", () => {
    const { own, foe, state, put, putPrinted } = fixture();
    const target = put(own.field.rear);
    const source = putPrinted(foe.field.flankLeft, "PB02-007", foe);
    putPrinted(foe.field.rear, "PB02-001", foe);
    const blocks = () => [attackBlockedV2(state, target), movementBlockedV2(state, target)];
    expect(blocks()).toEqual([true, true]);
    putPrinted(state.attachments[target] = [], "BP02-083");
    put(state.attachments[target]);
    expect(blocks()).toEqual([false, false]);
    putPrinted(state.attachments[source] = [], "BP02-053", foe);
    expect(blocks()).toEqual([true, true]);
    expect(movementBlockedV2(state, source)).toBe(true);
  });

  it("SP01-050 stops a friendly attachment's granted ability at Lv1, then restores it", () => {
    const { state, own, put, putPrinted } = fixture();
    const target = put(own.field.rear);
    putPrinted(state.attachments[target] = [], "SP01-050");
    const ally = putPrinted(state.attachments[target], "SP01-007");
    const ability = () => effectiveKeywordsV2(state, target).includes("assault");
    state.modifiers.push({ id: "shift", type: "level", value: 1, mode: "replace", targetCardId: ally, sourceCardId: target, duration: "turn" });
    expect(ability()).toBe(false);
    state.modifiers[0].value = 2;
    expect(ability()).toBe(true);
  });

  it("PB02-001 cannot offer another copy of itself or pay a follow-up with it", () => {
    const { own, actor, state, putPrinted } = fixture();
    const host = putPrinted(own.field.vanguard, "PB02-001");
    const copy = putPrinted(own.retreat, "PB02-001");
    expect(inspectActivationV2(state, actor, host, "root-link").ok).toBe(false);
    const legal = putPrinted(own.retreat, "PB02-007");
    expect(inspectActivationV2(state, actor, host, "root-link")).toMatchObject({ ok: true, targeting: { choices: [legal] } });
    const result = applyAtomicOperationsV2(state, [
      { kind: "ATTACH", cardId: copy, hostCardId: host },
      { kind: "DRAW", actor, count: 1, requiresPreviousSuccess: true },
    ], host);
    expect(result.trace.map(t => t.succeeded)).toEqual([false, false]);
    expect(result.events).toEqual([]);
    expect(result.state).toEqual(state);
  });

  it.each(["same host", "immobile", "duplicate on receiving side"])("rejects %s before moving followers", reason => {
    const { own, foe, state, put, putPrinted } = fixture();
    const host = put(own.field.vanguard);
    const cardId = reason === "same host" ? put(state.attachments[host] = [])
      : putPrinted(foe.field.flankLeft, "PB02-001", foe);
    if (reason === "immobile") state.usage.movementBlockedCardIds.push(cardId);
    if (reason === "duplicate on receiving side") putPrinted(own.baseCards, "PB02-001");
    if (reason !== "same host") put(state.attachments[cardId] = [], "follower", foe);
    const result = applyAtomicOperationsV2(state, [{ kind: "ATTACH", cardId, hostCardId: host }], host);
    expect(result.trace[0].succeeded).toBe(false);
    expect(result.events).toEqual([]);
    expect(result.state).toEqual(state);
  });
});
