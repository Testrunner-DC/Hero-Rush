import { createScenarioRoster } from "./scenarioRoster";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { CardDatabase } from "../../types/card";
import {
  applyAtomicOperationsV2, collectTriggeredEffectsV2, effectiveValueV2, executeAuthoritativeCommandV2,
  expireTurnEffectsV2, hashStateV2, projectBattleViewV2, validateStateInvariantsV2,
  prepareEffectResolutionV2, resolveEffectQueueV2, type GameCommandV2, type GameStateV2, type QueuedEffectV2,
} from "../index";

const { cards } = JSON.parse(readFileSync(new URL("../../../../../public/cards.json", import.meta.url), "utf8")) as CardDatabase;
const numbers = ["SD04-011", "LP01-065", "SD04-001", "SD03-004", "SD01-010", "BP01-097", "SP01-045", "SD06-013", "SD05-009",
  "SD03-016", "BP01-081", "SD04-012", "SP01-028", "SD02-002", "SD01-010", "SD01-003", "BP01-007"];
const roster = numbers.map(no => cards.find(c => c.card_no === no)!);
for (const card of cards) {
  if (roster.length === 50) break;
  if (card.card_type === 1 && !roster.some(c => c.name === card.name)) roster.push(card);
}
const deck = {
  mainDeck: roster.map(c => c.id),
  rushDeck: Array(9).fill("SD03-019-U"),
};

function fixture(targetNo = "SD03-004", sourceNo = "SD04-011") {
  const state = createScenarioRoster({
    matchId: "range", seed: "range", cardDefinitions: cards,
    players: [{ name: "one", ...deck }, { name: "two", ...deck }],
  });
  const actor = state.activePlayer;
  const own = state.players[actor];
  state.status = "playing";
  state.turnNumber = 2;
  state.flow = { kind: "ACTION", actor };
  state.decision = null;
  own.deck.push(...own.hand.splice(0));
  const put = (no: string, zone: string[]) => {
    const index = own.deck.findIndex(id => state.cards[id].cardNo === no);
    if (index < 0) throw Error(no);
    const [id] = own.deck.splice(index, 1);
    zone.push(id);
    return id;
  };
  const source = put(sourceNo, own.field.flankLeft);
  const target = put(targetNo, own.field.rear);
  const range = (s: GameStateV2) => effectiveValueV2(s, target, "range");
  const submit = (s: GameStateV2, command: GameCommandV2) => {
    const result = executeAuthoritativeCommandV2(s, { actor, command, expectedRevision: s.revision, commandId: "cmd-" + s.revision });
    if (!result.ok) throw Error(result.message);
    expect(validateStateInvariantsV2(result.state)).toEqual([]);
    return result;
  };
  const change = () => {
    const ask = submit(state, { type: "ACTIVATE_EFFECT", sourceCardId: source, effectId: "underground-voice" }).state;
    return submit(ask, { type: "ANSWER_DECISION", decisionId: ask.decision!.id, cardIds: [target] });
  };
  return { state, actor, own, put, target, source, range, submit, change };
}

describe("301.41.e/j 地下之声的限时 R 变更", () => {
  it.each(["SD04-011", "LP01-065"])("%s 覆盖先前的后卫 R+2，换位后重新满足条件时才叠加", no => {
    const { state, target, change, range } = fixture("SD03-004", no);
    expect(range(state)).toBe(3);
    const changed = change();
    expect(range(changed.state)).toBe(2);
    expect(changed.events).toContainEqual(expect.objectContaining({ type: "CARD_VALUE_CHANGED", targetCardId: target, delta: -1, adjustmentOnly: true }));
    const moved = applyAtomicOperationsV2(changed.state, [
      { kind: "MOVE_FIELD", cardId: target, destination: "flankRight" },
      { kind: "MOVE_FIELD", cardId: target, destination: "rear" },
    ]);
    expect(range(moved.state)).toBe(4);
    expect(range(expireTurnEffectsV2(moved.state).state)).toBe(3);
    expect(range(changed.state)).toBe(2);
  });

  it.each([["SD04-001", 0], ["SD03-016", 1], ["BP01-081", 1]] as const)("覆盖结附 %s，到期恢复，战力不变", (no, before) => {
    const { state, target, change, range, put } = fixture("SD04-012");
    put(no, state.attachments[target] = []);
    expect(range(state)).toBe(before);
    const changed = change().state;
    expect(range(changed)).toBe(2);
    expect(effectiveValueV2(changed, target, "power")).toBe(effectiveValueV2(state, target, "power"));
    const expired = expireTurnEffectsV2(changed);
    expect(range(expired.state)).toBe(before);
    expect(expired.events).toContainEqual(expect.objectContaining({ type: "CARD_VALUE_CHANGED", targetCardId: target, delta: before - 2, adjustmentOnly: true }));
  });

  it("已有不同来源的增减分别暂停，新来源和新的一次性增减仍生效，读档结果一致", () => {
    const { state, actor, own, put, target, change, range, source } = fixture();
    const first = put("SD01-010", state.attachments[target] = []);
    const later = put("SD01-010", own.hand);
    expect(range(state)).toBe(4);
    const changed = change().state;
    expect(range(changed)).toBe(2);
    const restored = JSON.parse(JSON.stringify(changed));
    expect(hashStateV2(restored)).toBe(hashStateV2(changed));
    expect(JSON.stringify(projectBattleViewV2(changed, actor, hashStateV2(changed)))).not.toContain("pausedValueSources");
    const next = applyAtomicOperationsV2(restored, [
      { kind: "ATTACH", hostCardId: target, cardId: later },
      { kind: "RETREAT", cardIds: [first] },
      { kind: "ADD_MODIFIER", modifier: { id: "boost", type: "range", sourceCardId: source, targetCardId: target, value: 2, duration: "turn" } },
    ]).state;
    expect(range(next)).toBe(5);
    expect(range(expireTurnEffectsV2(next).state)).toBe(4);
    expect(range(changed)).toBe(2);
    expect(validateStateInvariantsV2(next)).toEqual([]);
  });

  it("调整以外的普通战基移动也会使原常驻条件失效，回到后卫时算新作用", () => {
    const { target, range, change, submit } = fixture();
    const moved = submit(change().state, { type: "MOVE_BATTLE_BASE", cardId: target, from: "rear", destination: "base" }).state;
    expect(range(moved)).toBe(2);
    const back = applyAtomicOperationsV2(moved, [{ kind: "MOVE_BATTLE_BASE", cardId: target, destination: "rear" }]).state;
    expect(range(back)).toBe(4);
  });

  it("原有增减互相抵消时分别暂停，一方离开后另一方仍暂停", () => {
    const { target, range, change, put, state } = fixture("SD04-012");
    put("SD01-010", state.attachments[target] = []);
    const reduction = put("SP01-028", state.attachments[target]);
    expect(range(state)).toBe(0);
    const next = applyAtomicOperationsV2(change().state, [{ kind: "RETREAT", cardIds: [reduction] }]).state;
    expect(range(next)).toBe(2);
    expect(range(expireTurnEffectsV2(next).state)).toBe(1);
  });

  it("先锋的常驻变更在限时变更到期后恢复", () => {
    const { range, change, put, own, state } = fixture("SD04-012");
    own.field.vanguard.push(...own.field.rear.splice(0));
    put("BP01-097", own.field.rear);
    expect(range(state)).toBe(3);
    const next = change().state;
    expect(range(next)).toBe(2);
    expect(range(expireTurnEffectsV2(next).state)).toBe(3);
  });

  it("同一常驻来源的增量随盖卡数变化，解除暂停时重新计算", () => {
    const { range, change, put, own, state, target } = fixture("SD02-002");
    put("SD01-010", own.baseCovered);
    const cover = put("SD04-012", own.baseCards);
    expect(range(state)).toBe(state.cards[target].range + 1);
    const next = applyAtomicOperationsV2(change().state, [{ kind: "COVER", cardId: cover }]).state;
    expect(range(next)).toBe(2);
    expect(range(expireTurnEffectsV2(next).state)).toBe(state.cards[target].range + 2);
  });

  it.each([true, false])("301.41.c 后来的结附变更结束原限时变更，洛基离开时不恢复它，有旧结附 %s", previous => {
    const { target, range, change, put, own, state, source } = fixture("SD04-012");
    const first = previous ? put("SD03-016", state.attachments[target] = []) : null;
    const later = put("SD04-001", own.hand);
    const rangeBonus = { type: "range", sourceCardId: source, targetCardId: target, value: 1, duration: "turn" } as const;
    let next = applyAtomicOperationsV2(change().state, [
      { kind: "ADD_MODIFIER", modifier: { ...rangeBonus, id: "before" } },
      { kind: "ATTACH", hostCardId: target, cardId: later },
    ]).state;
    if (first) next = applyAtomicOperationsV2(next, [{ kind: "RETREAT", cardIds: [first] }]).state;
    expect(range(next)).toBe(0);
    const after = applyAtomicOperationsV2(next, [
      { kind: "ADD_MODIFIER", modifier: { ...rangeBonus, id: "after" } },
      { kind: "RETREAT", cardIds: [later] },
    ]).state;
    expect(range(after)).toBe(1);
    expect(range(expireTurnEffectsV2(after).state)).toBe(0);
  });
});

describe("301.41.o/p 同时生效的常驻 R 变更", () => {
  function enter() {
    const f = fixture("SD03-004", "SP01-045");
    const { state, target, own, put, submit } = f;
    own.baseCards.push(own.field.rear.pop()!);
    const namor = put("BP01-097", own.field.flankRight);
    put("SD06-013", own.baseCards);
    const pending = submit(state, { type: "MOVE_BATTLE_BASE", cardId: target, from: "base", destination: "vanguard" });
    const decision = pending.state.decision;
    if (decision?.kind !== "ORDER_CONTINUOUS") throw Error("未要求控制者排序");
    return { ...f, pending, decision, namor };
  }

  it("控制者决定最后生效的 R，临时结果不进入事件，反序和 JSON 恢复可重放", () => {
    const { pending, decision, target, submit, actor, range } = enter();
    const { state } = pending;
    expect(pending.events.some(e => e.type === "CARD_VALUE_CHANGED" && e.targetCardId === target)).toBe(false);
    expect(decision.actor).toBe(actor);
    const values = decision.continuation.currentEffects.map(e => e.value);
    expect(values[0]).toBe(3);
    expect(values[1]).not.toBe(3);
    const view = projectBattleViewV2(state, actor, hashStateV2(state));
    expect(view.pendingDecision).toEqual(decision);
    expect(JSON.stringify(view)).not.toContain("valueOrdering");
    expect(projectBattleViewV2(state, actor === 0 ? 1 : 0, hashStateV2(state)).pendingDecision).toBeFalsy();
    for (const cardIds of [decision.choices, [...decision.choices].reverse()]) {
      const command = { type: "ANSWER_DECISION" as const, decisionId: decision.id, cardIds };
      const result = submit(state, command);
      expect(range(result.state)).toBe(values[decision.choices.indexOf(cardIds[1])]);
      expect(result.state.valueOrdering).toBeUndefined();
      expect(submit(JSON.parse(JSON.stringify(state)), command)).toEqual(result);
    }
  });

  it("失去最后选择的来源时恢复前一个，全部结束后才能恢复同时生效的 R+1", () => {
    const { pending, decision, target, source, namor, range, submit } = enter();
    const result = submit(pending.state, { type: "ANSWER_DECISION", decisionId: decision.id, cardIds: decision.choices });
    const next = submit(result.state, { type: "MOVE_BATTLE_BASE", cardId: source, from: "flankLeft", destination: "base" });
    expect(range(next.state)).toBe(3);
    const cleared = submit(next.state, { type: "MOVE_BATTLE_BASE", cardId: namor, from: "flankRight", destination: "base" });
    expect(cleared.state.valueOrders).toBeUndefined();
    expect(range(cleared.state)).toBe(cleared.state.cards[target].range + 1);
  });

  it("号召入场先排常驻，再处理一次入场触发，离场清理全部排序状态", () => {
    const { state, own, target, put, submit } = fixture("SD05-009", "SP01-045");
    own.hand.push(own.field.rear.pop()!);
    put("BP01-097", own.field.flankRight);
    const enter = submit(state, { type: "SUMMON_CHARACTER", cardId: target, destination: "vanguard" });
    expect(enter.state.decision?.kind).toBe("ORDER_CONTINUOUS");
    const decision = enter.state.decision!;
    const after = submit(enter.state, { type: "ANSWER_DECISION", decisionId: decision.id, cardIds: decision.choices });
    expect(after.events.some(e => e.type === "CHARACTER_PLACED")).toBe(false);
    expect(after.state.decision?.kind).toBe("OPTIONAL_EFFECT");
    const resolved = submit(after.state, { type: "ANSWER_DECISION", decisionId: after.state.decision!.id, cardIds: ["resolve"] });
    expect(resolved.state.players[state.activePlayer].deck.length).toBe(own.deck.length - 1);
    expect(resolved.state.decision).toBeNull();
    expect(applyAtomicOperationsV2(resolved.state, [{ kind: "RETREAT", cardIds: [target] }]).state.valueOrders).toBeUndefined();
  });

  it("拒绝对手代排、少选、重复及伪造候选", () => {
    const { pending, decision, actor } = enter();
    const { state } = pending;
    const answer = (cardIds: string[], player = actor) => executeAuthoritativeCommandV2(state, {
      commandId: "invalid", actor: player, expectedRevision: state.revision,
      command: { type: "ANSWER_DECISION", decisionId: decision.id, cardIds },
    });
    expect(answer(decision.choices, actor === 0 ? 1 : 0).ok).toBe(false);
    const [id] = decision.choices;
    for (const ids of [[id], [id, id], [id, "fake"]]) expect(answer(ids).ok).toBe(false);
  });
});

describe("301.41.b/d/g 常驻射程变更与增减的先后", () => {
  it.each(["turn", "permanent"] as const)("后来结附固定射程，旧 %s 增减结束，后加的增减保留", duration => {
    const { state, target, source, own, put, range } = fixture("SD04-012");
    const loki = put("SD04-001", own.hand);
    const bonus = { type: "range", sourceCardId: source, targetCardId: target, value: 1, duration } as const;
    const result = applyAtomicOperationsV2(state, [
      { kind: "ADD_MODIFIER", modifier: { ...bonus, id: "early" } },
      { kind: "ADD_MODIFIER", modifier: { ...bonus, id: "power", type: "power", value: 500 } },
      { kind: "ATTACH", hostCardId: target, cardId: loki },
    ]);
    expect(range(result.state)).toBe(0);
    expect(result.state.modifiers.map(m => m.id)).toEqual(["power"]);
    const later = applyAtomicOperationsV2(result.state, [
      { kind: "ADD_MODIFIER", modifier: { ...bonus, id: "late" } },
      { kind: "RETREAT", cardIds: [loki] },
    ]);
    expect(range(later.state)).toBe(1);
    expect(range(state)).toBe(0);
  });

  it("先有后卫增幅，再结附固定射程，旧常驻暂缓，新常驻立即生效", () => {
    const { state, target, own, put, range } = fixture();
    const loki = put("SD04-001", own.hand);
    const boost = put("SD01-010", own.hand);
    const first = applyAtomicOperationsV2(state, [{ kind: "ATTACH", hostCardId: target, cardId: loki }]);
    expect(range(first.state)).toBe(0);
    expect(first.events.filter(e => e.type === "CARD_VALUE_CHANGED" && e.valueType === "range")).toEqual([
      expect.objectContaining({ adjustmentOnly: true, delta: -3, targetCardId: target }),
    ]);
    const second = applyAtomicOperationsV2(JSON.parse(JSON.stringify(first.state)), [{ kind: "ATTACH", hostCardId: target, cardId: boost }]);
    expect(range(second.state)).toBe(1);
    const last = applyAtomicOperationsV2(second.state, [{ kind: "RETREAT", cardIds: [loki] }]);
    expect(range(last.state)).toBe(4);
    expect(last.state.valueOrders).toBeUndefined();
  });

  it("已有 R=0 的角色进入纳摩的先锋，后生效的 R=3 优先且不触发协同作战", () => {
    const { state, target, own, put, submit, range, actor } = fixture("SD04-012", "SD01-003");
    own.baseCards.push(own.field.rear.pop()!);
    put("SD04-001", state.attachments[target] = []);
    const namor = put("BP01-097", own.field.rear);
    const enemy = state.players[actor === 0 ? 1 : 0];
    enemy.field.vanguard.push(enemy.hand.pop()!);
    const result = submit(state, { type: "MOVE_BATTLE_BASE", cardId: target, from: "base", destination: "vanguard" });
    expect(range(result.state)).toBe(3);
    expect(result.events).toContainEqual(expect.objectContaining({ type: "CARD_VALUE_CHANGED", targetCardId: target, delta: 3, adjustmentOnly: true }));
    expect(result.state.decision).toBeNull();
    const removed = applyAtomicOperationsV2(result.state, [{ kind: "RETREAT", cardIds: [namor] }]);
    expect(range(removed.state)).toBe(0);
    const bonus = putBonus(removed.state, target);
    expect(collectTriggeredEffectsV2(bonus.state, bonus.events).some(e => e.effectId === "coordinated-fire")).toBe(true);
  });

  function putBonus(state: GameStateV2, target: string) {
    return applyAtomicOperationsV2(state, [{ kind: "ADD_MODIFIER", modifier: {
      id: "bonus", type: "range", targetCardId: target, sourceCardId: target, duration: "turn", value: 1,
    } }]);
  }

  it("旧常驻加成失效后重新满足条件，应当作为新作用叠加", () => {
    const { state, target, own, put, range } = fixture();
    const loki = put("SD04-001", own.hand);
    const result = applyAtomicOperationsV2(state, [
      { kind: "ATTACH", hostCardId: target, cardId: loki },
      { kind: "MOVE_FIELD", cardId: target, destination: "flankRight" },
      { kind: "MOVE_FIELD", cardId: target, destination: "rear" },
    ]);
    expect(result.trace.every(step => step.succeeded)).toBe(true);
    expect(range(result.state)).toBe(2);
    expect(range(state)).toBe(3);
  });

  it("来源仍在场时暂缓其常驻增减，来源离场后不再恢复", () => {
    const { state, target, source, own, put, range } = fixture("SD04-012");
    const ant = put("SD03-016", own.hand);
    const applied = applyAtomicOperationsV2(state, [
      { kind: "ADD_MODIFIER", modifier: { id: "aura", sourceCardId: source, targetCardId: target, type: "range", value: 2, duration: "while_source_present" } },
      { kind: "ATTACH", hostCardId: target, cardId: ant },
    ]);
    expect(range(applied.state)).toBe(1);
    expect(range(applyAtomicOperationsV2(applied.state, [{ kind: "RETREAT", cardIds: [ant] }]).state)).toBe(2);
    const lost = applyAtomicOperationsV2(applied.state, [{ kind: "RETREAT", cardIds: [source] }, { kind: "RETREAT", cardIds: [ant] }]);
    expect(range(lost.state)).toBe(0);
    expect(lost.state.valueOrders).toBeUndefined();
  });

  it("同一个常驻来源一直生效，后续的加成不会因无关动作重复清除", () => {
    const { state, target, own, put, range, actor } = fixture("SD04-012");
    put("SD04-001", state.attachments[target] = []);
    const bonus = putBonus(state, target);
    expect(range(applyAtomicOperationsV2(bonus.state, [{ kind: "DRAW", actor, count: 1 }]).state)).toBe(1);
    expect(own.hand).toHaveLength(0);
  });
});

describe("301.41.o/p 与 304.1.h 效果中途排序", () => {
  it.each(["manual", "trigger"])("%s 先执行前段，回答后续段与同级效果各一次", trigger => {
    const { state, actor, own, target, source, put, submit, range } = fixture("SD03-004", "SP01-045");
    own.baseCards.push(own.field.rear.pop()!);
    put("BP01-097", own.field.flankRight);
    const effect: QueuedEffectV2 = {
      id: "first", effectId: "chain", sourceCardId: source, controller: actor, trigger, optional: false,
      operations: [
        { kind: "DRAW", actor, count: 1 },
        { kind: "MOVE_BATTLE_BASE", cardId: target, destination: "vanguard" },
        { kind: "DRAW", actor, count: 1, requiresPreviousSuccess: true },
      ],
    };
    const sibling: QueuedEffectV2 = { ...effect, id: "second", operations: [{ kind: "DRAW", actor, count: 2 }] };
    const queue = [effect, sibling];
    const pending = trigger === "manual"
      ? resolveEffectQueueV2({ ...state, effects: { ...state.effects, queue } })
      : prepareEffectResolutionV2(state, queue);
    const decision = pending.state.decision;
    if (decision?.kind !== "ORDER_CONTINUOUS") throw Error("未暂停当前效果");
    expect(validateStateInvariantsV2(pending.state)).toEqual([]);
    expect(pending.state.players[actor].hand).toHaveLength(1);
    expect(pending.state.effects.resolvedEffectIds).toEqual([]);
    expect(pending.events.map(event => event.type)).toEqual(["EFFECT_PRESENTED", "TURN_CARDS_DRAWN", "BATTLE_BASE_MOVED"]);
    expect(pending.state.valueOrdering?.resume?.effect.operations).toEqual(effect.operations.slice(2));
    for (const seat of [0, 1] as const) {
      const view = projectBattleViewV2(pending.state, seat, hashStateV2(pending.state));
      expect(JSON.stringify(view)).not.toMatch(/valueOrdering|previousSucceeded|requiresPreviousSuccess/);
    }
    const answer = { type: "ANSWER_DECISION" as const, decisionId: decision.id, cardIds: decision.choices };
    expect(() => submit(pending.state, { ...answer, cardIds: ["forged", decision.choices[0]] })).toThrow();
    for (const cardIds of [decision.choices, [...decision.choices].reverse()]) {
      const done = submit(pending.state, { ...answer, cardIds });
      expect(range(done.state)).toBe(decision.continuation.currentEffects.find(e => e.id === cardIds[1])!.value);
      expect(done.state.players[actor].hand).toHaveLength(4);
      expect(done.state.effects.resolvedEffectIds).toEqual(["first", "second"]);
      expect(done.state.valueOrdering).toBeUndefined();
      expect(done.events.filter(e => e.type === "EFFECT_PRESENTED")).toHaveLength(1);
      expect(done.events.filter(e => e.type === "BATTLE_BASE_MOVED")).toHaveLength(0);
      expect(submit(JSON.parse(JSON.stringify(pending.state)), { ...answer, cardIds })).toEqual(done);
    }
  });

  it("BP01-007 舍两张后入先锋，排序后只削弱敌方先锋一次", () => {
    const { state, actor, own, target, put, submit } = fixture("BP01-007", "SP01-045");
    own.void.push(own.field.rear.pop()!);
    put("BP01-097", own.field.flankRight);
    const payment = [put("SD03-004", own.hand), put("SD01-003", own.hand)];
    const enemy = state.players[actor === 0 ? 1 : 0];
    const index = enemy.deck.findIndex(id => state.cards[id].power > 1000);
    const [front] = enemy.deck.splice(index, 1);
    enemy.field.vanguard.push(front);
    const power = (s: GameStateV2) => effectiveValueV2(s, front, "power");
    const triggers = collectTriggeredEffectsV2(state, [{
      type: "CARDS_BANISHED", cardIds: [target], fromRetreatCardIds: [target],
    }]);
    const prompt = prepareEffectResolutionV2(state, triggers).state;
    expect(prompt.decision?.kind).toBe("OPTIONAL_EFFECT");
    const answer = (s: GameStateV2, cardIds: string[]) => submit(s, {
      type: "ANSWER_DECISION", decisionId: s.decision!.id, cardIds,
    });
    const choose = answer(prompt, ["resolve"]).state;
    const enter = answer(choose, [...payment, "zone:vanguard"]);
    expect(enter.state.players[actor].retreat).toEqual(payment);
    expect(enter.state.players[actor].field.vanguard).toEqual([target]);
    expect(enter.state.decision?.kind).toBe("ORDER_CONTINUOUS");
    expect(power(enter.state)).toBe(power(state));
    const done = answer(enter.state, enter.state.decision!.choices);
    expect(answer(JSON.parse(JSON.stringify(enter.state)), enter.state.decision!.choices)).toEqual(done);
    expect(power(done.state)).toBe(power(state) - 1000);
    expect(done.state.players[actor].retreat).toEqual(payment);
    expect(done.events.map(e => e.type)).not.toContain("CARDS_DISCARDED");
    expect(done.events.map(e => e.type)).not.toContain("CHARACTER_PLACED");
    expect(done.state.decision).toBeNull();
  });

  it("同一触发效果两次进入先锋，两次排序都不重放前段", () => {
    const { state, actor, own, target, source, put, submit } = fixture("SD03-004", "SP01-045");
    own.baseCards.push(own.field.rear.pop()!);
    put("BP01-097", own.field.flankRight);
    const pending = prepareEffectResolutionV2(state, [{
      id: "repeat", effectId: "movement", sourceCardId: source, controller: actor, trigger: "trigger", optional: false,
      operations: [
        { kind: "MOVE_BATTLE_BASE", cardId: target, destination: "vanguard" },
        { kind: "MOVE_BATTLE_BASE", cardId: target, destination: "base" },
        { kind: "MOVE_BATTLE_BASE", cardId: target, destination: "vanguard" },
        { kind: "DRAW", actor, count: 1, requiresPreviousSuccess: true },
      ],
    }]);
    const answer = (s: GameStateV2) => submit(s, {
      type: "ANSWER_DECISION", decisionId: s.decision!.id, cardIds: s.decision!.choices,
    });
    const middle = answer(pending.state);
    expect(middle.state.decision?.kind).toBe("ORDER_CONTINUOUS");
    expect(middle.state.players[actor].hand).toHaveLength(0);
    const done = answer(JSON.parse(JSON.stringify(middle.state)));
    const all = [...pending.events, ...middle.events, ...done.events];
    expect(all.filter(e => e.type === "BATTLE_BASE_MOVED")).toHaveLength(3);
    expect(all.filter(e => e.type === "EFFECT_PRESENTED")).toHaveLength(1);
    expect(all.filter(e => e.type === "EFFECT_RESOLVED")).toHaveLength(1);
    expect(done.state.players[actor].hand).toHaveLength(1);
    expect(done.state.decision).toBeNull();
  });
});
