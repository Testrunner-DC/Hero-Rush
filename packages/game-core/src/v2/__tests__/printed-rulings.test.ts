import { expect, it } from "vitest";
import { accept, answer, fixture, trigger } from "./expansionFixture";
import { applyAtomicOperationsV2, collectTriggeredEffectsV2, prepareTriggerResolutionV2, validateStateInvariantsV2 } from "../index";
import { isCardProtectedFromCharacterEffectV2 } from "../effects/suppression";
import { conflictsWithUniqueV2 } from "../effects/keywords";

it.each(["EB01-014", "SP01-065"])("%s recovers a Web card when attached and blocks a same-name print", no => {
  const { state, actor, own, put, putPrinted } = fixture();
  const hostCardId = put(own.field.rear);
  const cardId = putPrinted(own.hand, no);
  const other = putPrinted(own.hand, no === "EB01-014" ? "SP01-065" : "EB01-014");
  const target = putPrinted(own.void, "SP01-015");
  const linked = applyAtomicOperationsV2(state, [{ kind: "ATTACH", cardId, hostCardId }]);
  expect(conflictsWithUniqueV2(linked.state, actor, other)).toBe(true);
  const pending = prepareTriggerResolutionV2(linked.state, collectTriggeredEffectsV2(linked.state, linked.events)).state;
  expect(pending.decision?.choices).toEqual([target]);
  expect(answer(pending, target).players[actor].hand).toContain(target);
});

it("Venom 2099 targets Captain as an attachment but not as a low-level character", () => {
  const { state, actor, own, foe, put, putPrinted } = fixture();
  const host = put(own.field.vanguard);
  const venom = putPrinted(state.attachments[host] = [], "SP01-071");
  const cap = putPrinted(foe.baseCards, "BP01-062", foe);
  const other = put(foe.field.rear, "neutral", foe);
  const pending = trigger(state, { type: "CARD_VALUE_CHANGED", valueType: "power", sourceCardId: other, targetCardId: host, delta: -500 });
  expect(pending.decision?.choices).toContain(cap);
  const result = answer(pending, cap);
  expect(result.players[actor === 0 ? 1 : 0].retreat).toContain(cap);
  expect(isCardProtectedFromCharacterEffectV2(state, cap, host, 4)).toBe(true);
  expect(isCardProtectedFromCharacterEffectV2(state, cap, venom, 2)).toBe(false);
  const guard = putPrinted(state.attachments[cap] = [], "SP01-050", foe);
  expect(isCardProtectedFromCharacterEffectV2(state, cap, venom, 1)).toBe(true);
  expect(isCardProtectedFromCharacterEffectV2(state, guard, venom, 1)).toBe(true);
});

it.each([false, true])("Annie checks Silk's source type before Silk leaves, attached=%s", attached => {
  const { state, own, put, putPrinted } = fixture();
  const host = put(own.field.vanguard);
  const silk = putPrinted(attached ? state.attachments[host] = [] : own.baseCards, "SP01-070");
  const annie = putPrinted(own.void, "SP01-015");
  const pending = trigger(state, { type: "CARDS_BANISHED", cardIds: [annie], sourceCardId: host });
  const result = answer(accept(pending), annie, "zone:rear");
  expect(result.players[state.activePlayer].void).toContain(silk);
  expect(result.players[state.activePlayer].field.rear).toEqual([annie]);
  expect(result.decision?.kind).toBe(attached ? undefined : "OPTIONAL_EFFECT");
  expect(validateStateInvariantsV2(result)).toEqual([]);
});

it.each([true, false])("Vulture reevaluates RETREAT after all three discards, Machine=%s", machine => {
  const { state, own, actor, putPrinted } = fixture();
  const cardId = putPrinted(own.baseCards, "SP01-055");
  const hand = [machine ? "SD01-016" : "BP01-062", "BP01-062", "BP01-062"].map(no => putPrinted(own.hand, no));
  const event = { type: "BATTLE_BASE_MOVED" as const, actor, cardId, from: "rear" as const, destination: "base" as const };
  const paid = answer(accept(trigger(state, event)), ...hand);
  expect(paid.players[actor].retreat).toEqual(expect.arrayContaining(hand));
  if (machine) expect(paid.decision?.choices).toEqual([hand[0]]);
  else expect(paid.decision).toBeNull();
  const result = machine ? answer(paid, hand[0]) : paid;
  if (machine) expect(result.attachments[cardId]).toEqual([hand[0]]);
  expect(result.usage.effectUseKeysThisTurn).toContain(cardId + ":spider-nemesis-vulture-move");
  expect(validateStateInvariantsV2(result)).toEqual([]);
});

it("Peni returns even if no Machine is available", () => {
  const { state, own, actor, putPrinted } = fixture();
  const host = putPrinted(own.field.vanguard, "BP01-062");
  const peni = putPrinted(state.attachments[host] = [], "SP01-024");
  const left = applyAtomicOperationsV2(state, [{ kind: "RETREAT", cardIds: [host] }]);
  const pending = prepareTriggerResolutionV2(left.state, collectTriggeredEffectsV2(left.state, left.events)).state;
  const result = answer(accept(pending), "zone:rear");
  expect(result.players[actor].field.rear).toEqual([peni]);
  expect(result.decision).toBeNull();
  expect(validateStateInvariantsV2(result)).toEqual([]);
});

it.each([0, 1, 2])("Hacker Arrow consumes its use on discard with %i set cards", count => {
  const { state, own, foe, actor, put, putPrinted } = fixture();
  const source = putPrinted(own.baseCards, "BP01-091");
  const enemy: 0 | 1 = actor === 0 ? 1 : 0;
  const cost = put(own.hand);
  put(own.hand);
  const inc = put(foe.baseCards, "inc", foe);
  const covered = Array.from({ length: count }, () => put(foe.baseCovered, "set", foe));
  const event = { type: "CARDS_PLACED_IN_BASE" as const, actor: enemy, face: "up" as const, cardIds: [inc] };
  const result = answer(accept(trigger(state, event)), cost);
  expect(result.players[actor].retreat).toContain(cost);
  expect(result.players[enemy].baseCovered).toEqual([]);
  expect(result.players[enemy].retreat).toEqual(expect.arrayContaining(covered));
  expect(result.players[enemy].baseCards).toContain(inc);
  expect(result.randomState.cursor).toBe(state.randomState.cursor + count);
  expect(collectTriggeredEffectsV2(result, [event]).some(t => t.sourceCardId === source)).toBe(false);
});

it.each(["BP01-066", "EB01-012"])("%s rescues an allied Human after an enemy effect reduces power to zero", no => {
  const { state, actor, own, foe, put, putPrinted } = fixture();
  const rescue = putPrinted(own.hand, no);
  const id = put(own.field.vanguard);
  const sourceCardId = put(foe.field.vanguard, "enemy", foe);
  const zero = applyAtomicOperationsV2(state, [{ kind: "ADD_MODIFIER", modifier: {
    id: "loss", targetCardId: id, sourceCardId, type: "power", value: -5000, duration: "turn",
  } }], sourceCardId);
  const direct = applyAtomicOperationsV2(state, [{ kind: "RETREAT", cardIds: [id], sourceCardId }], sourceCardId);
  for (const r of [direct, zero]) {
    expect(r.state.players[state.activePlayer].retreat).toContain(id);
    const triggers = collectTriggeredEffectsV2(r.state, r.events);
    expect(triggers.filter(t => t.sourceCardId === rescue)).toHaveLength(1);
    const pending = prepareTriggerResolutionV2(r.state, triggers).state;
    const resolved = answer(accept(pending), "zone:base");
    expect(resolved.players[actor].baseCards).toContain(id);
    expect(resolved.players[actor].void).toContain(rescue);
    expect(validateStateInvariantsV2(resolved)).toEqual([]);
  }
  const friendly = put(own.baseCards);
  const self = applyAtomicOperationsV2(state, [{ kind: "ADD_MODIFIER", modifier: {
    id: "own-loss", targetCardId: id, sourceCardId: friendly, type: "power", value: -5000, duration: "turn",
  } }], friendly);
  expect(self.state.players[actor].retreat).toContain(id);
  expect(collectTriggeredEffectsV2(self.state, self.events).some(t => t.sourceCardId === rescue)).toBe(false);
});

it.each([5, 6])("Scream doubles loss before the Witch; Tony mitigation with Lv%i", level => {
  const { state, own, foe, put, putPrinted, stat } = fixture();
  const id = putPrinted(own.field.vanguard, "SP01-052");
  putPrinted(own.field.rear, "SP01-013");
  state.cards[put(own.baseCards)].level = level;
  const witch = putPrinted(foe.baseCards, "BP02-025", foe);
  state.usage.lossBonuses = [{ targetCardId: id, amount: 1000 }];
  expect(stat(id, "power")).toBe(3000);
  state.modifiers.push({ id: "loss", sourceCardId: witch, targetCardId: id, type: "power", value: -500, duration: "turn" });
  expect(stat(id, "power")).toBe(level === 6 ? 1500 : 1000);
});
