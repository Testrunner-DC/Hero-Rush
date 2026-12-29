import { expect, it } from "vitest";
import { applyAtomicOperationsV2, collectTriggeredEffectsV2, effectiveKeywordsV2, effectiveValueV2, executeAuthoritativeCommandV2, hashStateV2, prepareTriggerResolutionV2, type AtomicOperationV2, type GameStateV2, type GameEventV2 } from "../index";
import { fixture, accept, answer, play, trigger } from "./expansionFixture";
const activate = (s: GameStateV2, sourceCardId: string, effectId: string) => play(s, { type: "ACTIVATE_EFFECT", sourceCardId, effectId });
const call = (s: GameStateV2, cardId: string, destination: "base" | "rear" = "base"): GameEventV2 =>
  ({ type: "CHARACTER_SUMMONED", actor: s.activePlayer, cardId, destination, paymentCardIds: [], summonKind: "action" });
function invalid(s: GameStateV2, ...cardIds: string[]) {
  const before = hashStateV2(s);
  const d = s.decision!;
  expect(executeAuthoritativeCommandV2(s, { commandId: "bad", actor: d.actor, expectedRevision: s.revision,
    command: { type: "ANSWER_DECISION", decisionId: d.id, cardIds } }).ok).toBe(false);
  expect(hashStateV2(s)).toBe(before);
}

function atom(state: GameStateV2, operation: AtomicOperationV2) {
  const r = applyAtomicOperationsV2(state, [operation]);
  expect(r.trace[0].succeeded).toBe(true);
  return prepareTriggerResolutionV2(r.state, collectTriggeredEffectsV2(r.state, r.events)).state;
}

it.each([1, 2, 3, 4])("SD03-006:grappling-arrow 牌库剩 %i 张时先判断能否舍弃，再判空库", count => {
  const { state, actor, own, putPrinted } = fixture();
  const sourceCardId = putPrinted(own.field.rear, "SD03-006");
  own.retreat.push(...own.deck.splice(count));
  const r = executeAuthoritativeCommandV2(state, { actor, commandId: "arrow", expectedRevision: state.revision,
    command: { type: "ACTIVATE_EFFECT", sourceCardId, effectId: "grappling-arrow" } });
  expect(r.ok).toBe(count >= 2);
  if (!r.ok) return;
  const side = r.state.players[actor];
  expect(side.retreat.slice(-2)).toEqual(own.deck.slice(0, 2));
  expect(side.hand).toEqual(own.deck.slice(2, 3));
  expect(r.state.status).toBe(count < 4 ? "finished" : "playing");
  if (count < 4) expect(r.events).toContainEqual({ type: "GAME_WON", winner: actor ? 0 : 1, reason: "deck_empty" });
});

it("SP01-062:hell-lord-mephisto-place 裁剪等级取自费用，抽到的白板也能入场", () => {
  const { state, actor, own, put, putPrinted } = fixture();
  const source = putPrinted(own.baseCards, "SP01-062");
  const cost = put(own.hand);
  const other = put(own.hand);
  state.cards[other].hasEffectText = true;
  const drawn = own.deck[0];
  Object.assign(state.cards[drawn], { level: 4, hasEffectText: false, cardNo: "blank", printedKeywords: [] });
  const s = accept(answer(activate(state, source, "hell-lord-mephisto-banish-draw"), cost));
  invalid(s, other, "zone:rear");
  const end = answer(s, drawn, "zone:rear").players[actor];
  expect(end.void).toEqual([cost]);
  expect(end.hand).toEqual([other]);
  expect(end.field.rear).toEqual([drawn]);
});

it.each([0, 6])("SP01-063:spider-companion-black-cat-arrival 跟随蛛网进场，敌方基地已占 %i 格", n => {
  const { state, actor, own, foe, put, putPrinted } = fixture();
  const cardId = put(own.field.rear);
  const cat = putPrinted(own.hand, "SP01-063");
  const hidden = put(foe.hand, "hidden", foe);
  for(let i = 0; i < n; i++) put(foe.baseCovered, "back", foe);
  const start = accept(trigger(state, { type: "CHARACTER_PLACED", actor, cardId, placementKind: "effect", destination: "rear" }));
  invalid(start, "zone:rear");
  const end = answer(start, "zone:base");
  expect(end.players[actor].baseCards).toEqual([cat]);
  expect(end.players[actor ? 0 : 1].baseCovered).toEqual(n ? foe.baseCovered : [hidden]);
  expect(end.players[actor ? 0 : 1].hand).toEqual(n ? [hidden] : []);
});

it("SP01-064:dual-destiny-action-swap 结附卡换为宿主后获得空袭", () => {
  const { state, own, actor, put, putPrinted } = fixture();
  const host = put(own.field.rear);
  const source = putPrinted(state.attachments[host] = [], "SP01-064");
  const end = activate(state, source, "dual-destiny-action-swap");
  expect(end.players[actor].field.rear).toEqual([source]);
  expect(end.attachments[source]).toEqual([host]);
  expect(effectiveKeywordsV2(end, source)).toContain("airRaid");
  expect(effectiveKeywordsV2(end, host)).not.toContain("airRaid");
});

it("SP01-064:dual-destiny-turn-swap 仅敌方回合开始可替换，拦截给新宿主", () => {
  const { state, own, actor, put, putPrinted } = fixture();
  const source = putPrinted(own.field.rear, "SP01-064");
  const web = put(state.attachments[source] = []);
  expect(trigger(state, { type: "TURN_STARTED", actor }).decision).toBeNull();
  const end = answer(trigger(state, { type: "TURN_STARTED", actor: actor ? 0 : 1 }), web);
  expect(end.players[actor].field.rear).toEqual([web]);
  expect(end.attachments[web]).toEqual([source]);
  expect(effectiveKeywordsV2(end, web)).toContain("intercept");
});

it.each([3, 4])("SP01-066:multiverse-repair-strange Lv%i 的额外弃牌在入场后执行，不得少付或多付", level => {
  const { state, actor, own, put, putPrinted } = fixture();
  const source = putPrinted(own.field.vanguard, "SP01-066");
  const role = put(own.void);
  Object.assign(state.cards[role], { level, features: ["多元"] });
  const first = put(own.hand), extra = put(own.hand);
  const start = activate(state, source, "multiverse-repair-strange");
  invalid(start, first, role, "zone:rear", ...(level === 3 ? [extra] : []));
  const cost = level === 3 ? [first] : [first, extra];
  const end = answer(start, ...cost, role, "zone:rear").players[actor];
  expect(end.field.rear).toEqual([role]);
  expect(end.retreat).toEqual(cost);
  expect(end.hand).toEqual(level === 3 ? [extra] : []);
});

it.each([4000, 4001])("SP01-068:responsibility-inheritance-attach 敌方宿主战力 %i，盖伏后结附退到拥有者撤退区", power => {
  const { state, actor, own, foe, put, putPrinted } = fixture();
  const cardId = putPrinted(own.retreat, "SP01-068");
  const hostCardId = put(foe.field.vanguard, "machine", foe);
  state.cards[hostCardId].power = power;
  const end = atom(state, { kind: "ATTACH", cardId, hostCardId });
  const enemy = end.players[actor ? 0 : 1];
  expect(enemy.baseCovered).toEqual(power === 4000 ? [hostCardId] : []);
  expect(enemy.field.vanguard).toEqual(power === 4000 ? [] : [hostCardId]);
  expect(end.players[actor].retreat).toEqual(power === 4000 ? [cardId] : []);
  expect(enemy.retreat).toEqual([]);
});

it("SP01-069:spider-companion-mary-jane 排除盖卡，给蛛网加射程和战力后盖伏自身", () => {
  const { state, actor, own, put, putPrinted } = fixture();
  const source = putPrinted(own.baseCards, "SP01-069");
  const target = put(own.field.rear);
  const hidden = put(own.baseCovered);
  const start = activate(state, source, "spider-companion-mary-jane");
  invalid(start, hidden);
  const end = answer(start, target);
  expect(effectiveValueV2(end, target, "range")).toBe(4);
  expect(effectiveValueV2(end, target, "power")).toBe(5500);
  expect(end.players[actor].baseCovered).toEqual([hidden, source]);
});

it.each([
  ["SP01-070:multiverse-sense-attach-mill", 3],
  ["SP01-074:endgame-blip-attach", 2],
] as const)("%s 只弃置己方牌顶 %i 张，保持顺序", (key, count) => {
  const { state, actor, own, put, putPrinted } = fixture();
  const cardId = putPrinted(own.hand, key.split(":")[0]);
  const hostCardId = put(own.field.vanguard);
  const end = atom(state, { kind: "ATTACH", cardId, hostCardId });
  expect(end.attachments[hostCardId]).toEqual([cardId]);
  expect(end.players[actor].retreat).toEqual(own.deck.slice(0, count));
  expect(end.players[actor].deck[0]).toBe(own.deck[count]);
  expect(end.players[actor ? 0 : 1].retreat).toEqual([]);
});

it.each([true, false])("SP01-070:multiverse-sense-void-return 满战区仅能重用自己腾出的格，结附=%s", attached => {
  const { state, actor, own, put, putPrinted } = fixture();
  put(own.field.flankLeft); put(own.field.flankRight); put(own.field.rear);
  const slot = attached ? (state.attachments[put(own.field.vanguard)] = []) : own.field.vanguard;
  const source = putPrinted(slot, "SP01-070");
  const web = put(own.hand);
  state.cards[web].level = 3;
  const s = atom(state, { kind: "BANISH", cardIds: [web] });
  if (attached) {
    expect(s.players[actor].void).toEqual([web]);
    expect(s.decision).toBeNull();
    return;
  }
  const choose = accept(s);
  invalid(choose, web, "zone:rear");
  const end = answer(choose, web, "zone:vanguard").players[actor];
  expect(end.void).toEqual([source]);
  expect(end.field.vanguard).toEqual([web]);
});

it("SP01-072:top-hater-jameson-move 允许刚进场的蛛网移动，禁移仍有效，成功后恰抽一张", () => {
  const { state, actor, own, put, putPrinted } = fixture();
  const source = putPrinted(own.field.rear, "SP01-072");
  const target = put(own.field.vanguard), blocked = put(own.field.flankRight);
  state.usage.enteredThisTurn.push(target, blocked);
  state.usage.movementBlockedCardIds.push(blocked);
  const start = activate(state, source, "top-hater-jameson-move");
  invalid(start, blocked);
  const end = answer(start, target).players[actor];
  expect(end.baseCards).toEqual([target]);
  expect(end.hand).toEqual([own.deck[0]]);
});

it.each(["hand", "retreat"] as const)("SP01-075:spider-nemesis-jackal-banish SP01-075:spider-nemesis-jackal-place 裁剪人类后从 %s 找同名，拒绝异名", zone => {
  const { state, actor, own, put, putPrinted } = fixture();
  const source = putPrinted(own.field.rear, "SP01-075");
  const cost = put(own.hand, "A"), target = put(own[zone], "A"), wrong = put(own.retreat, "B");
  const s = accept(answer(activate(state, source, "spider-nemesis-jackal-banish"), cost));
  invalid(s, wrong, "zone:base");
  const end = answer(s, target, "zone:base").players[actor];
  expect(end.baseCards).toEqual([target]);
  expect(end.void).toEqual([cost]);
  expect(end.retreat).toEqual([wrong]);
});

it("SP01-078:mind-harbor-may 最后一格盖放蛛网，随后盖伏梅不占第七格", () => {
  const { state, actor, own, put, putPrinted } = fixture();
  const source = putPrinted(own.baseCards, "SP01-078");
  for (let i = 0; i < 4; i++) put(own.baseCovered);
  const target = put(own.retreat);
  const end = answer(activate(state, source, "mind-harbor-may"), target).players[actor];
  expect(end.baseCovered).toEqual([...own.baseCovered, target, source]);
  expect(end.baseCards).toEqual([]);
  expect(end.retreat).toEqual([]);
});

it("SP01-080:spider-nemesis-shocker-base 只移动敌方低等级明卡，盖卡、禁移、超等级与占用格均拒绝", () => {
  const { state, actor, own, foe, put, putPrinted } = fixture();
  const source = putPrinted(own.baseCards, "SP01-080");
  const enemyCard = (zone: string[]) => put(zone, "enemy", foe);
  const role = enemyCard(foe.baseCards), blocked = enemyCard(foe.baseCards), high = enemyCard(foe.baseCards);
  const back = enemyCard(foe.baseCovered);
  enemyCard(foe.field.vanguard);
  for (const id of [role, blocked, back]) state.cards[id].level = 3;
  state.usage.movementBlockedCardIds.push(blocked);
  const s = accept(trigger(state, call(state, source)));
  for (const id of [back, blocked, high]) invalid(s, id, "zone:rear");
  invalid(s, role, "zone:vanguard");
  const enemy = answer(s, role, "zone:rear").players[actor ? 0 : 1];
  expect(enemy.field.rear).toEqual([role]);
  expect(enemy.baseCovered).toEqual([back]);
  expect(enemy.baseCards).toEqual([blocked, high]);
});
