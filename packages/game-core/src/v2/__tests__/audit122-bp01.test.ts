import { expect, it } from "vitest";
import { applyAtomicOperationsV2, collectTriggeredEffectsV2, effectiveValueV2, executeAuthoritativeCommandV2, hashStateV2, validateStateInvariantsV2, type GameStateV2, type GameEventV2 } from "../index";
import { fixture, accept, answer, play, trigger } from "./expansionFixture";
const call = (s: GameStateV2, cardId: string, destination: "base" | "rear" = "base"): GameEventV2 =>
  ({ type: "CHARACTER_SUMMONED", actor: s.activePlayer, cardId, destination, paymentCardIds: [], summonKind: "action" });
function invalid(s: GameStateV2, ...cardIds: string[]) {
  const before = hashStateV2(s);
  const d = s.decision!;
  expect(executeAuthoritativeCommandV2(s, { commandId: "bad", actor: d.actor, expectedRevision: s.revision,
    command: { type: "ANSWER_DECISION", decisionId: d.id, cardIds } }).ok).toBe(false);
  expect(hashStateV2(s)).toBe(before);
}

it.each([0, 1, 2])("BP01-012:thunder-flash-charge 红色明卡、基地剩余 %i 格时按容量尽量盖放", free => {
  const { state, own, put, putPrinted } = fixture();
  const cardId = putPrinted(own.field.rear, "BP01-012");
  const event = call(state, cardId, "rear");
  const red = put(own.baseCovered);
  for (let i = 1; i < 6 - free; i++) put(own.baseCovered);
  expect(collectTriggeredEffectsV2(state, [event])).toEqual([]);
  own.baseCovered.shift();
  own.baseCards.push(red);
  const start = trigger(state, event);
  if (!free) return expect(start.decision).toBeNull();
  const result = accept(start);
  expect(result.players[state.activePlayer].baseCovered).toEqual([...own.baseCovered, ...own.deck.slice(0, free)]);
  expect(result.players[state.activePlayer].deck).toEqual(own.deck.slice(free));
});

it("BP01-013:wakanda-forever-cover 只移动战力足够的可移动人类，最后一格也能盖伏", () => {
  const { state, actor, foe, own, put, putPrinted } = fixture();
  const id = putPrinted(own.baseCards, "BP01-013");
  const target = put(foe.field.rear, "human", foe);
  const locked = put(foe.field.vanguard, "locked", foe);
  const weak = put(foe.field.flankLeft, "weak", foe);
  state.cards[weak].power = 4999;
  state.usage.movementBlockedCardIds.push(locked);
  for (let i = 0; i < 5; i++) put(foe.baseCovered, "hidden", foe);
  const pending = trigger(state, call(state, id));
  expect(pending.decision?.choices).toEqual([target]);
  invalid(pending, locked);
  const result = answer(pending, target);
  const enemy = result.players[actor === 0 ? 1 : 0];
  expect(enemy.baseCovered).toEqual([...foe.baseCovered, target]);
  expect(enemy.field.rear).toEqual([]);
  expect(validateStateInvariantsV2(result)).toEqual([]);
});

it("BP01-044:leave-cover-swap 撤退后才可替换，Lv5 不可选，反序点击仍正确", () => {
  const { state, actor, own, foe, put, putPrinted } = fixture();
  const id = putPrinted(own.baseCards, "BP01-044");
  const front = put(own.field.vanguard);
  const good = put(own.hand, "钢铁侠");
  const bad = put(own.hand, "钢铁侠乙");
  state.cards[bad].level = 5;
  const enemy = put(foe.field.rear, "other", foe);
  const start = trigger(state, { type: "CHARACTER_PLACED", actor: actor === 0 ? 1 : 0, cardId: enemy, destination: "rear", placementKind: "effect" });
  const out = accept(start);
  expect(out.players[actor].retreat).toEqual([id]);
  const pending = accept(out);
  invalid(pending, front, bad);
  const final = answer(pending, front, good);
  expect(final.players[actor].field.vanguard).toEqual([good]);
  expect(final.players[actor].hand).toEqual(expect.arrayContaining([front, bad]));
});

it.each([3, 4])("BP01-053:underdog-hulkbuster 攻击 Lv%i 角色时判门槛和持续时间", level => {
  const { state, actor, own, foe, put, putPrinted } = fixture();
  const attackerId = putPrinted(own.field.vanguard, "BP01-053");
  const cardId = put(foe.field.vanguard, "enemy", foe);
  state.cards[cardId].level = level;
  const result = trigger(state, { type: "ATTACK_DECLARED", actor, attackerId, target: { kind: "character", cardId } });
  expect(effectiveValueV2(result, attackerId, "power")).toBe(state.cards[attackerId].power + (level === 4 ? 1500 : 0));
  if (level === 4) expect(result.modifiers[0].duration).toBe("turn");
});

function ant(no: string) {
  const f = fixture();
  const id = f.putPrinted(f.own.field.rear, no);
  return { ...f, id, retire() {
    const moved = applyAtomicOperationsV2(f.state, [{ kind: "RETREAT", cardIds: [id] }]);
    const event = moved.events.find(e => e.type === "CARDS_RETREATED")!;
    return trigger(moved.state, event);
  } };
}

it.each([3, 4, 6])("BP01-092:quantum-superposition-place 自裁剪后检查基地 %i 张的下限和容量", n => {
  const { own, actor, put, putPrinted, retire, id } = ant("BP01-092");
  for (let i = 0; i < n; i++) put(own.baseCovered);
  const ally = putPrinted(own.hand, "SD03-014");
  const f = retire();
  expect(f.players[actor].void).toEqual([id]);
  if (n !== 4) return expect(f.decision).toBeNull();
  const done = answer(accept(f), ally);
  expect(done.players[actor].baseCards).toEqual([ally]);
  expect(done.usage.enteredThisTurn).toContain(ally);
});

it("BP01-102:quantum-collapse-enemy-base 盖卡不检定，排除 Lv4", () => {
  const { state, actor, put, foe, retire, id } = ant("BP01-102");
  const hidden = put(foe.baseCovered, "hidden", foe);
  const low = put(foe.baseCards, "low", foe);
  put(foe.baseCards, "high", foe);
  state.cards[low].level = state.cards[hidden].level = 3;
  const pending = retire();
  expect(pending.decision?.choices).toEqual([low]);
  invalid(pending, hidden);
  const done = answer(pending, low);
  expect(done.players[actor].void).toEqual([id]);
  expect(done.players[actor === 0 ? 1 : 0].void).toEqual([low]);
});

it("BP01-113:sudden-falcon 敌后卫攻击才可移动，不重置普通移动额度", () => {
  const { state, actor, own, foe, put, putPrinted } = fixture();
  const id = putPrinted(own.baseCards, "BP01-113");
  const attackerId = put(foe.field.rear, "enemy", foe);
  state.usage.movedCardIds.push(id);
  const event: GameEventV2 = { type: "ATTACK_DECLARED", actor: actor === 0 ? 1 : 0, attackerId, target: { kind: "breach", zone: "vanguard" } };
  const final = answer(accept(trigger(state, event)), "zone:rear");
  expect(final.players[actor].field.rear).toEqual([id]);
  expect(final.usage.movedCardIds).toEqual([id]);
  expect(collectTriggeredEffectsV2(final, [event])).toEqual([]);
});

it("BP01-118:run-search-draw BP01-118:run-search-discard 移动后可舍弃刚抽的牌", () => {
  const { state, own, actor, put, putPrinted } = fixture();
  const cardId = putPrinted(own.baseCards, "BP01-118");
  const retained = put(own.hand);
  const top = own.deck[0];
  const pending = play(state, { type: "MOVE_BATTLE_BASE", cardId, from: "base", destination: "rear" });
  expect(pending.players[actor].hand).toEqual([retained, top]);
  invalid(pending, cardId);
  const done = answer(pending, top);
  expect(done.players[actor].hand).toEqual([retained]);
  expect(done.players[actor].retreat).toEqual([top]);
});

it("BP01-120:quantum-tunneling-return 仅虚空中非蚁人的 Lv3 能回顶", () => {
  const { state, actor, own, put, retire, id } = ant("BP01-120");
  const target = put(own.void);
  const excluded = put(own.void, "量子蚁人");
  state.cards[target].level = state.cards[excluded].level = 3;
  put(own.void, "higher");
  const pending = retire();
  expect(pending.decision?.choices).toEqual([target]);
  const done = answer(pending, target);
  expect(done.players[actor].deck[0]).toBe(target);
  expect(done.players[actor].void).toEqual(expect.arrayContaining([excluded, id]));
});
