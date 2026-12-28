import { describe, expect, it } from "vitest";
import { accept, answer, fixture, play, trigger } from "./expansionFixture";
import { inspectActivationV2 } from "../effects/activation";
import {
  applyAtomicOperationsV2, cardControllerV2, collectTriggeredEffectsV2, executeAuthoritativeCommandV2,
  prepareTriggerResolutionV2, validateStateInvariantsV2,
} from "../index";

describe("attachment admission, ownership and resolution", () => {
  it.each(["own", "foe"] as const)("SP01-021 checks the %s controller when the borrowed effect source leaves", side => {
    const { state, own, foe, putPrinted } = fixture();
    const cause = putPrinted((side === "own" ? own : foe).field.rear, "SP01-007", side === "own" ? foe : own);
    const source = putPrinted(own.retreat, "SP01-021");
    const result = applyAtomicOperationsV2(state, [{ kind: "BANISH", cardIds: [cause, source], sourceCardId: cause }]);
    const effects = collectTriggeredEffectsV2(result.state, result.events);
    expect(effects.some(t => t.effectId === "web-of-destiny-return")).toBe(side === "own");
  });

  it.each(["SP01-007", "SD01-016"])("SP01-032 checks the opposing source %s for Web, regardless of side", no => {
    const { state, own, foe, putPrinted } = fixture();
    const cause = putPrinted(foe.field.rear, no, foe);
    const source = putPrinted(own.baseCards, "SP01-032");
    const result = applyAtomicOperationsV2(state, [{ kind: "BANISH", cardIds: [source], sourceCardId: cause }]);
    const effects = collectTriggeredEffectsV2(result.state, result.events);
    expect(effects.some(t => t.effectId === "alliance-leader-void-draw")).toBe(no === "SP01-007");
  });

  it.each(["direct", "follow"] as const)("SP01-001 enters retreat from the field as a follower (%s)", mode => {
    const { state, own, actor, putPrinted } = fixture();
    const host = putPrinted(own.field.vanguard, "BP01-027");
    const source = putPrinted(state.attachments[host] = [], "SP01-001");
    const receiver = putPrinted(own.baseCards, "BP01-027");
    const payment = putPrinted(own.hand, "SD01-016");
    const result = applyAtomicOperationsV2(state, [{ kind: "RETREAT", cardIds: [mode === "direct" ? source : host] }]);
    const triggers = collectTriggeredEffectsV2(result.state, result.events);
    expect(triggers.filter(t => t.sourceCardId === source && t.effectId === "spider-nemesis-carnage-return")).toHaveLength(1);
    const pending = accept(prepareTriggerResolutionV2(result.state, triggers).state);
    const resolved = answer(pending, payment, receiver);
    expect(resolved.attachments[receiver]).toEqual([source]);
    expect(resolved.players[actor].retreat).toEqual(mode === "direct" ? [payment] : [host, payment]);
    expect(validateStateInvariantsV2(resolved)).toEqual([]);
  });

  it("SP01-004 triggers as a directly retreated attachment, but not when discarded from hand", () => {
    const { state, own, actor, putPrinted } = fixture();
    const host = putPrinted(own.field.vanguard, "BP01-027");
    const source = putPrinted(state.attachments[host] = [], "SP01-004");
    const payment = putPrinted(own.hand, "SP01-004");
    const result = applyAtomicOperationsV2(state, [
      { kind: "DISCARD", cardIds: [payment] },
      { kind: "RETREAT", cardIds: [source] },
    ]);
    expect(result.state.players[actor].retreat).toEqual([payment, source]);
    const triggers = collectTriggeredEffectsV2(result.state, result.events);
    expect(triggers.filter(t => t.effectId === "top-assassin-elektra-legacy").map(t => t.sourceCardId)).toEqual([source]);
  });

  it("SP01-021 sees Web enter as an attachment once, excluding an on-field move and its own follow-up", () => {
    const { state, own, actor, putPrinted } = fixture();
    const source = putPrinted(own.baseCards, "SP01-021");
    const host = putPrinted(own.field.vanguard, "BP01-027");
    const moved = putPrinted(own.field.rear, "SP01-007");
    const incoming = putPrinted(own.hand, "SP01-007");
    const follow = putPrinted(own.hand, "SP01-007");
    const spare = putPrinted(own.hand, "SP01-033");
    const transfer = applyAtomicOperationsV2(state, [{ kind: "ATTACH", cardId: moved, hostCardId: host }]);
    expect(transfer.state.attachments[host]).toEqual([moved]);
    expect(collectTriggeredEffectsV2(transfer.state, transfer.events).some(t => t.sourceCardId === source)).toBe(false);
    const placed = applyAtomicOperationsV2(transfer.state, [{ kind: "ATTACH", cardId: incoming, hostCardId: host }]);
    expect(placed.events.some(event => event.type === "CHARACTER_PLACED")).toBe(false);
    const triggers = collectTriggeredEffectsV2(placed.state, placed.events);
    expect(triggers.filter(t => t.sourceCardId === source)).toHaveLength(1);
    const pending = accept(prepareTriggerResolutionV2(placed.state, triggers).state);
    const resolved = answer(pending, follow, host);
    expect(resolved.attachments[host]).toEqual([moved, incoming, follow]);
    expect(resolved.players[actor].hand).toEqual([spare]);
    expect(resolved.decision).toBeNull();
    expect(validateStateInvariantsV2(resolved)).toEqual([]);
  });

  it("only the receiving side sees a Web card enter, and SP01-063 needs a character", () => {
    const { state, own, foe, putPrinted } = fixture();
    const giver = putPrinted(own.baseCards, "SP01-021");
    const receiver = putPrinted(foe.baseCards, "SP01-021", foe);
    const incoming = putPrinted(own.hand, "SP01-007");
    putPrinted(own.hand, "SP01-007");
    const character = putPrinted(foe.hand, "SP01-007", foe);
    putPrinted(foe.hand, "SP01-033", foe);
    const blackCat = putPrinted(foe.hand, "SP01-063", foe);
    const result = applyAtomicOperationsV2(state, [{ kind: "ATTACH", cardId: incoming, hostCardId: receiver }], giver);
    const triggers = collectTriggeredEffectsV2(result.state, result.events);
    expect(triggers.map(t => t.sourceCardId)).toEqual([receiver]);
    const asCharacter = applyAtomicOperationsV2(result.state, [
      { kind: "PLACE_FIELD", cardId: character, destination: "rear" },
    ]);
    const next = collectTriggeredEffectsV2(asCharacter.state, asCharacter.events);
    expect(next.map(t => t.sourceCardId)).toEqual(expect.arrayContaining([receiver, blackCat]));
    expect(next.map(t => t.sourceCardId)).not.toContain(giver);
  });

  it("SP01-024 re-enters with a legal Machine even when another is blocked by UNIQUE", () => {
    const { state, own, actor, putPrinted } = fixture();
    const host = putPrinted(own.field.vanguard, "BP01-027");
    const source = putPrinted(state.attachments[host] = [], "SP01-024");
    putPrinted(own.baseCards, "SD02-002");
    const duplicate = putPrinted(own.retreat, "SD02-002");
    const legal = putPrinted(own.retreat, "SD01-016");
    const result = applyAtomicOperationsV2(state, [{ kind: "RETREAT", cardIds: [host] }]);
    const pending = accept(prepareTriggerResolutionV2(result.state, collectTriggeredEffectsV2(result.state, result.events)).state);
    const placed = answer(pending, "zone:vanguard");
    expect(placed.decision?.choices).not.toContain(duplicate);
    const resolved = answer(placed, legal);
    expect(resolved.players[actor].field.vanguard).toEqual([source]);
    expect(resolved.attachments[source]).toEqual([legal]);
    expect(resolved.players[actor].retreat).toEqual([duplicate, host]);
    expect(validateStateInvariantsV2(resolved)).toEqual([]);
  });

  it.each([
    ["SD01-002", "remote-specialization-attach"],
    ["SD01-016", "melee-specialization-attach"],
  ])("%s cannot start a prohibited move or consume its turn use", (no, effectId) => {
    const { state, actor, own, putPrinted, put } = fixture();
    const sourceCardId = putPrinted(own.field.vanguard, no);
    const host = put(own.baseCards);
    const old = put(state.attachments[host] = [], "follower");
    const command = { type: "ACTIVATE_EFFECT", effectId, sourceCardId } as const;
    expect(inspectActivationV2(state, actor, sourceCardId, effectId).ok).toBe(true);
    state.usage.movementBlockedCardIds.push(sourceCardId);
    expect(executeAuthoritativeCommandV2(state, {
      actor, command, commandId: "prohibited", expectedRevision: state.revision,
    })).toMatchObject({ ok: false, code: "EFFECT_NOT_AVAILABLE" });
    expect(state.usage.effectUseKeysThisTurn).toEqual([]);
    expect(state.attachments[host]).toEqual([old]);
    state.usage.movementBlockedCardIds = [host];
    const pending = play(state, command);
    const resolved = answer(pending, ...(no === "SD01-002" ? [host, old] : [host]));
    expect(resolved.attachments[host]).toEqual([sourceCardId]);
    expect(resolved.players[actor].retreat).toContain(old);
    expect(validateStateInvariantsV2(resolved)).toEqual([]);
  });

  it("SP01-009 excludes immobilized followers, keeping the mobile follower selectable", () => {
    const { state, own, actor, putPrinted, put } = fixture();
    const sourceCardId = putPrinted(own.field.vanguard, "SP01-009");
    const host = put(own.field.rear);
    const immobile = put(state.attachments[host] = [], "stuck");
    const effectId = "spider-ally-black-panther-rebind";
    state.usage.movementBlockedCardIds.push(immobile);
    expect(inspectActivationV2(state, actor, sourceCardId, effectId).ok).toBe(false);
    const mobile = put(state.attachments[host], "free");
    const pending = play(state, { type: "ACTIVATE_EFFECT", sourceCardId, effectId });
    expect(pending.decision?.choices).not.toContain(immobile);
    const resolved = answer(pending, mobile, sourceCardId);
    expect(resolved.attachments[host]).toEqual([immobile]);
    expect(resolved.attachments[sourceCardId]).toEqual([mobile]);
  });

  it("SP01-021 checks UNIQUE on the receiving side and returns enemy-hosted cards to the owner", () => {
    const { state, own, foe, actor, putPrinted, put } = fixture();
    const enemy = actor === 0 ? 1 : 0;
    const source = putPrinted(own.baseCards, "SP01-021");
    const placed = putPrinted(own.field.rear, "SP01-032");
    const copy = putPrinted(own.hand, "SP01-032");
    const host = put(foe.field.vanguard, "enemy", foe);
    const choice = accept(trigger(state, {
      type: "CHARACTER_PLACED", cardId: placed, actor, destination: "rear", placementKind: "effect",
    }));
    expect(choice.decision?.choices).toEqual(expect.arrayContaining([copy, host]));
    for (const illegal of [source, placed]) {
      expect(executeAuthoritativeCommandV2(choice, {
        actor, expectedRevision: choice.revision, commandId: "reject-" + illegal,
        command: { type: "ANSWER_DECISION", decisionId: choice.decision!.id, cardIds: [copy, illegal] },
      }).ok).toBe(false);
    }
    const resolved = answer(choice, host, copy);
    expect(cardControllerV2(resolved, copy)).toBe(enemy);
    expect(resolved.attachments[host]).toEqual([copy]);
    const end = applyAtomicOperationsV2(resolved, [{ kind: "RETREAT", cardIds: [host] }], source).state;
    expect(end.players[actor].retreat).toContain(copy);
    expect(end.players[enemy].retreat).toEqual([host]);
    expect(validateStateInvariantsV2(end)).toEqual([]);
  });

  it("SP01-055 never offers a conflicting machine when a valid one is available", () => {
    const { state, own, actor, putPrinted, put } = fixture();
    const cardId = putPrinted(own.baseCards, "SP01-055");
    putPrinted(own.field.rear, "SD02-002");
    const duplicate = putPrinted(own.retreat, "SD02-002");
    const legal = putPrinted(own.retreat, "SD01-016");
    const hand = ["a", "b", "c"].map(no => put(own.hand, no));
    const pending = accept(trigger(state, { type: "BATTLE_BASE_MOVED", actor, cardId, from: "vanguard", destination: "base" }));
    const paid = answer(pending, ...hand);
    expect(paid.decision?.choices).not.toContain(duplicate);
    const resolved = answer(paid, legal);
    expect(resolved.players[actor].retreat).toEqual(expect.arrayContaining([duplicate, ...hand]));
    expect(resolved.attachments[cardId]).toEqual([legal]);
  });

  it("SP01-047 requires four Symbiotes to start but only non-conflicting copies can attach", () => {
    const { state, own, actor, putPrinted } = fixture();
    const source = putPrinted(own.hand, "SP01-047");
    const effect = "symbiote-god-knull-arrival";
    const conflicting = putPrinted(own.retreat, "SP01-001");
    putPrinted(own.field.rear, "SP01-001");
    const legal = ["SP01-050", "SP01-053", "SP01-067"].map(no => putPrinted(own.retreat, no));
    const active = inspectActivationV2(state, actor, source, effect);
    expect(active.ok).toBe(true);
    if (!active.ok) throw Error(active.message);
    expect(active.targeting?.choices).toEqual(expect.arrayContaining(legal));
    expect(active.targeting?.choices).not.toContain(conflicting);
    const pending = play(state, { type: "ACTIVATE_EFFECT", sourceCardId: source, effectId: effect });
    const resolved = answer(pending, "zone:vanguard", ...legal);
    expect(resolved.attachments[source]).toEqual(legal);
    expect(resolved.players[actor].retreat).toEqual([conflicting]);
    expect(validateStateInvariantsV2(resolved)).toEqual([]);
  });

  it("SP01-047 cannot reveal itself for an impossible UNIQUE placement", () => {
    const { state, own, actor, putPrinted } = fixture();
    const source = putPrinted(own.hand, "SP01-047");
    const effect = "symbiote-god-knull-arrival";
    for (const no of ["SP01-001", "SP01-050", "SP01-053", "SP01-067"]) putPrinted(own.retreat, no);
    expect(inspectActivationV2(state, actor, source, effect).ok).toBe(true);
    putPrinted(own.baseCards, "SP01-047");
    expect(executeAuthoritativeCommandV2(state, {
      actor, command: { type: "ACTIVATE_EFFECT", sourceCardId: source, effectId: effect },
      commandId: "duplicate-knull", expectedRevision: state.revision,
    })).toMatchObject({ ok: false, code: "EFFECT_NOT_AVAILABLE" });
    expect(state.players[actor].hand).toEqual([source]);
  });

  it("SP01-050 cannot take an opposing UNIQUE copy onto an occupied namesake's side", () => {
    const { state, own, foe, actor, putPrinted } = fixture();
    const cardId = putPrinted(own.field.vanguard, "SP01-050");
    putPrinted(own.baseCards, "SP01-021");
    const conflict = putPrinted(foe.retreat, "SP01-021", foe);
    const event = { type: "CHARACTER_SUMMONED", actor, cardId, destination: "vanguard",
      paymentCardIds: [], summonKind: "action" } as const;
    const offer = () => collectTriggeredEffectsV2(state, [{ ...event, paymentCardIds: [] }]).find(t => t.sourceCardId === cardId);
    expect(offer()).toBeUndefined();
    const legal = putPrinted(foe.retreat, "BP01-027", foe);
    expect(offer()?.targeting?.choices).toContain(legal);
    expect(offer()?.targeting?.choices).not.toContain(conflict);
  });

  it("SP01-050 reattaches under a borrowed host, leaving its old followers with their owners", () => {
    const { state, own, foe, actor, putPrinted, put } = fixture();
    const enemy = actor === 0 ? 1 : 0;
    const source = putPrinted(own.field.vanguard, "SP01-050");
    const host = putPrinted(foe.retreat, "BP01-027", foe);
    const local = put(state.attachments[source] = [], "local");
    const foreign = put(state.attachments[source], "foreign", foe);
    const pending = accept(trigger(state, {
      type: "CHARACTER_SUMMONED", actor, cardId: source, destination: "vanguard",
      paymentCardIds: [], summonKind: "action",
    }));
    const resolved = answer(pending, host, "zone:rear");
    expect(resolved.attachments).toEqual({ [host]: [source] });
    expect(cardControllerV2(resolved, host)).toBe(actor);
    expect(resolved.players[actor].retreat).toEqual([local]);
    expect(resolved.players[enemy].retreat).toEqual([foreign]);
    const end = applyAtomicOperationsV2(resolved, [{ kind: "RETURN_TO_HAND", cardIds: [host] }]).state;
    expect(end.players[actor].hand).toEqual([source]);
    expect(end.players[enemy].hand).toEqual([host]);
    expect(cardControllerV2(end, host)).toBe(enemy);
    expect(validateStateInvariantsV2(end)).toEqual([]);
  });
});
