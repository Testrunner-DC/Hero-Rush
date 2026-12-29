import { expect, it } from "vitest";
import { accept, answer, fixture, trigger } from "./expansionFixture";
import {
  applyAtomicOperationsV2, collectTriggeredEffectsV2, executeCommandV2, validateStateInvariantsV2,
} from "../index";

it.each([false, true])("tie always defeats both, actual retreat depends on QUICK ATTACK (%s)", quick => {
  const { state, own, actor, foe, put, putPrinted } = fixture();
  const attackerId = put(own.field.vanguard);
  const targetId = put(foe.field.vanguard, "defender", foe);
  state.cards[attackerId].level = 3;
  if (quick) state.cards[attackerId].printedKeywords = ["quickAttack"];
  putPrinted(own.field.rear, "SD02-011");
  putPrinted(own.field.flankLeft, "SD02-002");
  put(own.baseCovered);
  state.turnNumber = 3;
  state.flow = { kind: "BATTLE_RESPONSE", actor, priority: actor };
  state.battle = { order: ["vanguard"], cursor: 0, attackerId, target: { kind: "character", cardId: targetId },
    priorityPlayer: actor, attackedCardIds: [attackerId], consecutivePasses: 1, responseSummoned: [false, false] };
  const result = executeCommandV2(state, {
    commandId: "tie", actor, expectedRevision: state.revision, command: { type: "PASS_PRIORITY" },
  });
  if (!result.ok) throw Error(result.message);
  const battle = result.events.find(e => e.type === "CHARACTER_BATTLE_RESOLVED");
  expect(battle).toMatchObject({ winnerCardId: null, tied: true, defeatedCardIds: [attackerId, targetId] });
  expect(result.state.players[actor].retreat.includes(attackerId)).toBe(!quick);
  const ids = collectTriggeredEffectsV2(result.state, [battle!]).map(t => t.effectId);
  expect(ids).toContain("thunder-resonance");
  expect(ids.includes("computing-recycle")).toBe(!quick);
});

it.each(["BP01-066", "BP02-063", "BP02-073", "PB02-003"])("%s tracks cause, location and controller on departure", no => {
  const { state, own, foe, actor, put, putPrinted } = fixture();
  const rescue = putPrinted(no === "BP02-063" ? own.baseCards : own.hand, no);
  const enemy = actor === 0 ? 1 : 0;
  const fallen = put(foe.retreat, "惊奇队长", foe);
  Object.assign(state.cards[fallen], { features: ["银河护卫队", "阿斯加德", "人类"], level: 5 });
  const loss = {
    type: "CARDS_RETREATED" as const, cardIds: [fallen], fromFieldCardIds: [fallen],
    fromFieldZones: { [fallen]: "vanguard" as const }, previousControllers: { [fallen]: actor },
    fromFieldLevels: { [fallen]: no === "BP02-063" ? 6 : 4 }, effectController: enemy as 0 | 1,
  };
  const offered = (reason: "battle" | "effect" | "state" | "summon_payment", extra = {}) =>
    collectTriggeredEffectsV2(state, [{ ...loss, reason, ...extra }]).some(t => t.sourceCardId === rescue);
  expect(offered("battle")).toBe(true);
  expect(offered("effect")).toBe(true);
  expect(offered("effect", { effectController: actor })).toBe(false);
  expect(offered("effect", { previousControllers: {} })).toBe(false);
  expect(offered("effect", { fromFieldZones: {} })).toBe(no === "BP02-063");
  expect(offered("summon_payment")).toBe(false);
  expect(offered("state")).toBe(false);
  expect(offered("state", { directTargetId: fallen })).toBe(true);
  expect(offered("state", { directTargetId: fallen, effectController: actor })).toBe(false);
  expect(offered("state", { directTargetId: rescue })).toBe(false);
  expect(offered("state", { directTargetId: fallen, fromFieldZones: {} })).toBe(no === "BP02-063");
  if (no === "BP01-066") {
    const choice = accept(trigger(state, { ...loss, reason: "effect" }));
    const resolved = answer(choice, "zone:base");
    expect(resolved.players[actor].baseCards).toContain(fallen);
    expect(resolved.players[enemy].retreat).not.toContain(fallen);
    expect(resolved.players[actor].void).toContain(rescue);
    expect(validateStateInvariantsV2(resolved)).toEqual([]);
  }
});

it("BP02-025 cannot create a reduction when SP01-032 counts zero Web attachments", () => {
  const { own, foe, state, putPrinted, put, stat } = fixture();
  const front = put(own.field.vanguard);
  const source = putPrinted(foe.field.flankLeft, "BP02-025", foe);
  putPrinted(foe.field.rear, "SP01-032", foe);
  const result = applyAtomicOperationsV2(state, [{ kind: "AMPLIFY_POWER_LOSS", cardId: front, amount: 1000 }], source);
  expect(result.trace[0].succeeded).toBe(true);
  state.usage = result.state.usage;
  expect(stat(front, "power")).toBe(5000);
  put(state.attachments[front] = []);
  expect(stat(front, "power")).toBe(3000);
});

it("a doubled loss is amplified once and then mitigated per source (provisional)", () => {
  const { state, own, foe, putPrinted, put, stat } = fixture();
  const front = putPrinted(own.field.vanguard, "SP01-052");
  state.cards[front].power = 10000;
  const rear = putPrinted(own.field.rear, "SP01-013");
  state.cards[rear].level = 6;
  const source = put(foe.field.rear, "loss", foe);
  state.usage.lossBonuses = [{ targetCardId: front, amount: 1000 }];
  const before = stat(front, "power");
  const mitigation = state.cards[front].level === 6 ? 1000 : 500;
  for (let i = 1; i <= 2; i++) {
    state.modifiers.push({ id: "loss" + i, sourceCardId: source, targetCardId: front, type: "power", value: -500, duration: "turn" });
    expect(stat(front, "power")).toBe(before - i * (2000 - mitigation));
  }
});
