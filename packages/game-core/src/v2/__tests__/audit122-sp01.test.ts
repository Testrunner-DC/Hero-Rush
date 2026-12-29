import { expect, it } from "vitest";
import {
  applyAtomicOperationsV2, collectTriggeredEffectsV2, prepareTriggerResolutionV2, effectiveValueV2, effectiveKeywordsV2,
  validateStateInvariantsV2, executeAuthoritativeCommandV2, projectBattleViewV2, type GameStateV2, type AtomicOperationV2,
} from "../index";
import { expireTurnEffectsV2 } from "../effects/operations/stateChecks";
import { inspectActivationV2 } from "../effects/activation";
import { accept, answer, fixture, play, trigger } from "./expansionFixture";

function resolveAtom(state: GameStateV2, operation: AtomicOperationV2) {
  const result = applyAtomicOperationsV2(state, [operation]);
  expect(result.trace[0].succeeded).toBe(true);
  return prepareTriggerResolutionV2(result.state, collectTriggeredEffectsV2(result.state, result.events)).state;
}
const activate = (state: GameStateV2, sourceCardId: string, effectId: string) =>
  play(state, { type: "ACTIVATE_EFFECT", sourceCardId, effectId });
const power = (s: GameStateV2, id: string) => effectiveValueV2(s, id, "power");
const range = (s: GameStateV2, id: string) => effectiveValueV2(s, id, "range");

it("SP01-004:top-assassin-elektra-legacy 只能给本方明置角色加射程，回合结束撤销", () => {
  const { state, own, actor, put, putPrinted } = fixture();
  const target = put(own.baseCards, "host");
  const attached = put(state.attachments[target] = []);
  const source = putPrinted(own.field.rear, "SP01-004");
  put(own.baseCovered);
  const pending = resolveAtom(state, { kind: "RETREAT", cardIds: [source] });
  expect(pending.decision?.choices).toEqual([target]);
  const done = answer(pending, target);
  expect(done.players[actor].retreat).toEqual([source]);
  expect(range(done, target)).toBe(4);
  expect(range(done, attached)).toBe(3);
  expect(range(expireTurnEffectsV2(done).state, target)).toBe(3);
});

it.each(["retreat", "void"] as const)("SP01-014:shadow-rescue-follow-retreat 只随宿主撤退触发，从 %s 取回等级恰好三的蛛网", zone => {
  const { state, own, actor, put, putPrinted } = fixture();
  const host = put(own.field.rear, "host");
  const source = putPrinted(state.attachments[host] = [], "SP01-014");
  const target = putPrinted(own[zone], "SP01-025");
  putPrinted(own[zone], "SP01-024");
  putPrinted(own[zone], "SP01-020");
  expect(resolveAtom(state, { kind: "RETREAT", cardIds: [source] }).decision).toBeNull();
  const pending = resolveAtom(state, { kind: "RETREAT", cardIds: [host] });
  expect(pending.decision?.choices).toEqual([target]);
  const done = answer(pending, target);
  expect(done.players[actor].baseCards).toEqual([target]);
  expect(done.players[actor][zone]).not.toContain(target);
  expect(done.usage.enteredThisTurn).toContain(target);
});

it.each(["SP01-015", "SP01-025"])("SP01-015:destiny-pull-attack-mill SP01-025:gunfire-negotiation-attack-banish 只有宿主攻击才触发 %s", no => {
  const { state, own, foe, actor, put, putPrinted } = fixture();
  const host = put(own.field.vanguard);
  const other = put(own.field.flankLeft);
  putPrinted(state.attachments[host] = [], no);
  const attack = (attackerId: string) => trigger(state, { type: "ATTACK_DECLARED", actor, attackerId, target: { kind: "breach", zone: "vanguard" } });
  const miss = attack(other);
  expect(miss.decision).toBeNull();
  expect(miss.players[actor].void).toEqual([]);
  const pending = attack(host);
  const annie = no === "SP01-015";
  if (!annie) expect(pending.decision).toBeNull();
  const done = annie ? accept(pending) : pending;
  expect(done.players[actor].void).toEqual(own.deck.slice(0, 1));
  expect(done.players[actor === 0 ? 1 : 0].void).toEqual(foe.deck.slice(0, annie ? 1 : 0));
});

it.each([false, true])("SP01-015:destiny-pull-web-placement-mill 暂行裁定按蛛丝发动时身份检定，结附=%s", attached => {
  const { state, own, foe, actor, put, putPrinted } = fixture();
  const host = put(own.field.rear);
  const silk = putPrinted(attached ? state.attachments[host] = [] : own.baseCards, "SP01-070");
  const annie = putPrinted(own.field.vanguard, "SP01-015");
  const pending = resolveAtom(state, { kind: "BANISH", cardIds: [annie], sourceCardId: host });
  const placed = answer(accept(pending), annie, "zone:vanguard");
  expect(placed.players[actor].field.vanguard).toEqual([annie]);
  if (attached) expect(placed.decision).toBeNull();
  const done = attached ? placed : accept(placed);
  const count = attached ? 0 : 3;
  expect(done.players[actor].void).toEqual([silk, ...own.deck.slice(0, count)]);
  expect(done.players[actor === 0 ? 1 : 0].void).toEqual(foe.deck.slice(0, count));
});

it("SP01-020:spider-nemesis-tarantula-cover 狼蛛只盖等级达标的人类，敌方结附随之撤退", () => {
  const { state, own, foe, actor, put, putPrinted } = fixture();
  const source = putPrinted(own.baseCards, "SP01-020");
  const target = putPrinted(foe.baseCards, "SP01-037", foe);
  const follower = put(state.attachments[target] = [], "other", foe);
  putPrinted(foe.baseCards, "SP01-004", foe);
  putPrinted(foe.baseCards, "SP01-030", foe);
  const pending = activate(state, source, "spider-nemesis-tarantula-cover");
  expect(pending.decision?.choices).toEqual([target]);
  const done = answer(pending, target);
  const enemy = done.players[actor === 0 ? 1 : 0];
  expect(enemy.baseCovered).toEqual([target]);
  expect(enemy.retreat).toEqual([follower]);
  expect(done.players[actor].baseCovered).toEqual([source]);
});

it("SP01-021:web-of-destiny-attach 蛛网进场可向敌方基地角色结附，不能选盖卡或非蛛网费用", () => {
  const { state, actor, own, foe, put, putPrinted } = fixture();
  const source = putPrinted(own.baseCards, "SP01-021");
  const host = put(foe.baseCards, "foreign", foe);
  const hidden = put(foe.baseCovered, "covered", foe);
  const incoming = putPrinted(own.hand, "SP01-007");
  const follower = putPrinted(own.hand, "SP01-007");
  const invalid = putPrinted(own.hand, "SP01-020");
  const choice = accept(resolveAtom(state, { kind: "PLACE_FIELD", cardId: incoming, destination: "rear" }));
  expect(choice.decision?.choices).not.toContain(hidden);
  expect(choice.decision?.choices).not.toContain(invalid);
  const done = answer(choice, host, follower);
  expect(done.attachments[host]).toEqual([follower]);
  expect(done.players[actor].hand).toEqual([invalid]);
  expect(done.usage.effectUseKeysThisTurn).toContain(source + ":web-of-destiny-attach");
  expect(validateStateInvariantsV2(done)).toEqual([]);
});

it("SP01-022:phantom-strike-attach-combo 连击只授予本次宿主且到回合结束", () => {
  const { state, own, put, putPrinted } = fixture();
  const host = put(own.field.vanguard);
  const cardId = putPrinted(own.hand, "SP01-022");
  const done = resolveAtom(state, { kind: "ATTACH", cardId, hostCardId: host });
  expect(effectiveKeywordsV2(done, host)).toContain("combo");
  expect(effectiveKeywordsV2(done, cardId)).not.toContain("combo");
  expect(effectiveKeywordsV2(expireTurnEffectsV2(done).state, host)).not.toContain("combo");
});

it.each([true, false])("SP01-023:spider-nemesis-venom-knull 仅撤退纳尔和其结附，异主按拥有者离场 %s", knull => {
  const { state, own, foe, actor, put, putPrinted } = fixture();
  const host = put(foe.field.rear, knull ? "「神」纳尔" : "共生体", foe);
  const cardId = putPrinted(own.hand, "SP01-023");
  const done = resolveAtom(state, { kind: "ATTACH", cardId, hostCardId: host });
  expect(done.players[actor].retreat).toEqual(knull ? [cardId] : []);
  expect(done.players[actor === 0 ? 1 : 0].retreat).toEqual(knull ? [host] : []);
  expect(validateStateInvariantsV2(done)).toEqual([]);
});

it("SP01-024:mecha-pilot-penny-return SP01-024:mecha-pilot-penny-attach 可选择刚撤退的机械宿主，不能选非机械", () => {
  const { state, own, actor, putPrinted } = fixture();
  const host = putPrinted(own.field.rear, "SD01-016");
  const source = putPrinted(state.attachments[host] = [], "SP01-024");
  const wrong = putPrinted(own.retreat, "SP01-020");
  const pending = accept(resolveAtom(state, { kind: "RETREAT", cardIds: [host] }));
  const placed = answer(pending, "zone:rear");
  expect(placed.decision?.choices).toEqual([host]);
  const done = answer(placed, host);
  expect(done.attachments[source]).toEqual([host]);
  expect(done.players[actor].retreat).toEqual([wrong]);
  expect(done.players[actor].field.rear).toEqual([source]);
});

it("SP01-026:watch-beloved-attachment-swap 与人类宿主互换后保持顺序并继承移动状态", () => {
  const { state, own, actor, put, putPrinted } = fixture();
  const host = put(own.field.rear);
  const older = put(state.attachments[host] = [], "old");
  const card = putPrinted(state.attachments[host], "SP01-026");
  state.usage.movedCardIds.push(host);
  const effect = "watch-beloved-attachment-swap";
  state.cards[host].features = ["机械"];
  expect(inspectActivationV2(state, actor, card, effect).ok).toBe(false);
  state.cards[host].features = ["人类"];
  const done = activate(state, card, effect);
  expect(done.players[actor].field.rear).toEqual([card]);
  expect(done.attachments[card]).toEqual([older, host]);
  expect(done.usage.movedCardIds).toEqual([card]);
});

it("SP01-027:symbiote-suit-detach 解除到战区后才获得异名蛛网加成，不触发进场限制", () => {
  const { state, own, actor, put, putPrinted } = fixture();
  const host = put(own.baseCards);
  const cardId = putPrinted(own.hand, "SP01-027");
  putPrinted(own.void, "SP01-027");
  putPrinted(own.void, "SP01-007");
  putPrinted(own.void, "SP01-023");
  const pending = accept(resolveAtom(state, { kind: "ATTACH", cardId, hostCardId: host }));
  const done = answer(pending, "zone:vanguard");
  expect(done.players[actor].field.vanguard).toEqual([cardId]);
  expect(power(done, cardId)).toBe(3000);
  expect(done.usage.enteredThisTurn).not.toContain(cardId);
});

it.each(["SP01-028", "SP01-037"])("SP01-028:web-warrior-ultimate-return SP01-037:spider-mentor-woman-return 跟随撤退才可回场，落点各异 %s", no => {
  const { state, own, actor, put, putPrinted } = fixture();
  const host = put(own.field.vanguard);
  const source = putPrinted(state.attachments[host] = [], no);
  expect(resolveAtom(state, { kind: "RETREAT", cardIds: [source] }).decision).toBeNull();
  const accepted = accept(resolveAtom(state, { kind: "RETREAT", cardIds: [host] }));
  const field = no === "SP01-028";
  const done = field ? answer(accepted, "zone:vanguard") : accepted;
  expect(done.players[actor].retreat).toEqual([host]);
  expect(done.players[actor].baseCards).toEqual(field ? [] : [source]);
  expect(done.players[actor].field.vanguard).toEqual(field ? [source] : []);
});

it("SP01-030:multiverse-invitation-action-draw 只能裁剪手牌中的蛛网，另有合法手牌也不能再发动", () => {
  const { state, own, actor, putPrinted } = fixture();
  const source = putPrinted(own.field.rear, "SP01-030");
  const nonWeb = putPrinted(own.hand, "SP01-020");
  const cost = putPrinted(own.hand, "SP01-007");
  const spare = putPrinted(own.hand, "SP01-007");
  const effect = "multiverse-invitation-action-draw";
  const pending = activate(state, source, effect);
  expect(pending.decision?.choices).toEqual([cost, spare]);
  const done = answer(pending, cost);
  expect(done.players[actor].void).toEqual([cost]);
  expect(done.players[actor].hand).toEqual([nonWeb, spare, own.deck[0]]);
  expect(inspectActivationV2(done, actor, source, effect).ok).toBe(false);
});

it("SP01-030:multiverse-invitation-attach-draw 裁剪结附与撤退区蛛网后抽二，宿主不离场", () => {
  const { state, own, actor, put, putPrinted } = fixture();
  const hostCardId = put(own.field.rear);
  const cardId = putPrinted(own.hand, "SP01-030");
  const cost = putPrinted(own.retreat, "SP01-007");
  const wrong = putPrinted(own.retreat, "SP01-020");
  const pending = accept(resolveAtom(state, { kind: "ATTACH", cardId, hostCardId }));
  expect(pending.decision?.choices).toEqual([cost]);
  const done = answer(pending, cost);
  expect(done.players[actor].void).toEqual([cardId, cost]);
  expect(done.players[actor].retreat).toEqual([wrong]);
  expect(done.players[actor].field.rear).toEqual([hostCardId]);
  expect(done.players[actor].hand).toEqual(own.deck.slice(0, 2));
});

it.each([true, false])("SP01-032:alliance-leader-void-draw 对手结附卡具有蛛网才可裁三抽一 %s", web => {
  const { state, own, foe, actor, put, putPrinted } = fixture();
  const host = put(foe.field.rear, "host", foe);
  const cause = putPrinted(state.attachments[host] = [], web ? "SP01-007" : "SP01-020", foe);
  const leader = putPrinted(own.baseCards, "SP01-032");
  const pending = resolveAtom(state, { kind: "BANISH", cardIds: [leader], sourceCardId: cause });
  if (!web) expect(pending.decision).toBeNull();
  const done = web ? accept(pending) : pending;
  expect(done.players[actor].void).toEqual([leader, ...own.deck.slice(0, web ? 3 : 0)]);
  expect(done.players[actor].hand).toEqual(web ? [own.deck[3]] : []);
  expect(done.players[actor === 0 ? 1 : 0].deck).toEqual(foe.deck);
});

it("SP01-034:ultimate-mode-clear-attachments SP01-034:ultimate-mode-response-boost 旧结附归属各自撤退区，仅本方蛛网可支付给宿主加战力", () => {
  const { state, own, foe, actor, put, putPrinted } = fixture();
  const host = put(own.field.rear);
  const former = putPrinted(state.attachments[host] = [], "SP01-007");
  const other = putPrinted(state.attachments[host], "SP01-007", foe);
  const cardId = putPrinted(own.hand, "SP01-034");
  const cleared = resolveAtom(state, { kind: "ATTACH", hostCardId: host, cardId });
  expect(cleared.attachments[host]).toEqual([cardId]);
  expect(cleared.players[actor].retreat).toEqual([former]);
  expect(cleared.players[actor === 0 ? 1 : 0].retreat).toEqual([other]);
  const pending = activate(cleared, cardId, "ultimate-mode-response-boost");
  expect(pending.decision?.choices).toEqual([former]);
  const done = answer(pending, former);
  expect(done.players[actor].void).toEqual([former]);
  expect(power(done, host)).toBe(6000);
  expect(power(done, cardId)).toBe(500);
  expect(power(expireTurnEffectsV2(done).state, host)).toBe(5000);
});

it.each([1000, 1500])("SP01-038:spider-nemesis-boomerang-draw 自身撤退不计入击败，目标战力 %s", amount => {
  const { state, own, foe, actor, put, putPrinted } = fixture();
  const source = putPrinted(own.field.rear, "SP01-038");
  const target = put(foe.baseCards, "target", foe);
  state.cards[target].power = amount;
  const done = answer(activate(state, source, "spider-nemesis-boomerang"), target);
  expect(done.players[actor].retreat).toEqual([source]);
  expect(done.players[actor === 0 ? 1 : 0].retreat).toEqual(amount === 1000 ? [target] : []);
  expect(done.players[actor].hand).toEqual(amount === 1000 ? [own.deck[0]] : []);
  if (amount === 1500) expect(power(done, target)).toBe(500);
});

it.each([3, 4])("SP01-039:consciousness-spore-ultron 基地已有 %s 张时检查发动条件与最大容量", count => {
  const { state, own, actor, put, putPrinted } = fixture();
  const source = putPrinted(own.retreat, "SP01-039");
  const ally = put(own.retreat, "新奥创");
  put(own.retreat, "造物主");
  const covered = Array.from({ length: count }, () => put(own.baseCovered));
  const cards = Array.from({ length: 4 }, () => put(own.hand));
  const pending = resolveAtom(state, { kind: "PLACE_FIELD", cardId: source, destination: "rear" });
  if (count === 4) expect(pending.decision).toBeNull();
  const done = count === 3 ? answer(pending, ally, "zone:vanguard") : pending;
  expect(done.players[actor].field.vanguard).toEqual(count === 3 ? [ally] : []);
  expect(done.players[actor].baseCovered).toEqual([...covered, ...(count === 3 ? cards.slice(0, 3) : [])]);
  expect(done.players[actor].hand).toEqual(count === 3 ? cards.slice(3) : cards);
  expect(validateStateInvariantsV2(done)).toEqual([]);
});

it("SP01-044:spider-nemesis-electro-arrival 按原本等级选择敌方基地角色，完成后才强化", () => {
  const { state, own, foe, actor, putPrinted } = fixture();
  const cardId = putPrinted(own.hand, "SP01-044");
  const eligible = putPrinted(foe.baseCards, "SD03-004", foe);
  const wrong = putPrinted(own.baseCards, "SP01-024");
  state.modifiers.push({ id: "down", sourceCardId: wrong, targetCardId: wrong, type: "level", value: -2, duration: "turn" });
  expect(effectiveValueV2(state, eligible, "level")).toBe(4);
  expect(effectiveValueV2(state, wrong, "level")).toBe(2);
  const pending = accept(resolveAtom(state, { kind: "PLACE_FIELD", cardId, destination: "rear" }));
  expect(pending.decision?.choices).toEqual([eligible]);
  const done = answer(pending, eligible);
  expect(done.players[actor === 0 ? 1 : 0].baseCovered).toEqual([eligible]);
  expect([range(done, cardId), power(done, cardId)]).toEqual([4, 5000]);
  const expired = expireTurnEffectsV2(done).state;
  expect([range(expired, cardId), power(expired, cardId)]).toEqual([1, 2000]);
});

it("SP01-046:chaos-entropy-arrival 只统计盖卡，等级恰等于 X 可选，正面和结附不计入 X", () => {
  const { state, own, foe, actor, put, putPrinted } = fixture();
  const cardId = putPrinted(own.hand, "SP01-046");
  const host = put(own.baseCards);
  put(state.attachments[host] = []);
  put(own.baseCovered);
  put(own.baseCovered);
  const eligible = putPrinted(foe.baseCards, "SP01-020", foe);
  putPrinted(foe.baseCards, "SP01-004", foe);
  putPrinted(foe.baseCovered, "SP01-030", foe);
  const pending = resolveAtom(state, { kind: "PLACE_FIELD", cardId, destination: "rear" });
  expect(pending.decision?.choices).toEqual([eligible]);
  const done = answer(pending, eligible);
  expect(done.players[actor === 0 ? 1 : 0].void).toEqual([eligible]);
  expect([range(done, cardId), power(done, cardId)]).toEqual([3, 2500]);
});

it("SP01-047:symbiote-god-knull-arrival SP01-047:symbiote-god-knull-copy 四张共生体才允许进场，异名支付及本回合复制", () => {
  const { state, own, actor, foe, put, putPrinted } = fixture();
  const target = put(foe.baseCards, "target", foe);
  state.cards[target].power = 2000;
  const card = putPrinted(own.hand, "SP01-047");
  const first = putPrinted(own.retreat, "SP01-054");
  const repeat = putPrinted(own.retreat, "SP01-054");
  const second = putPrinted(own.retreat, "SP01-053");
  const enter = "symbiote-god-knull-arrival";
  expect(inspectActivationV2(state, actor, card, enter).ok).toBe(false);
  putPrinted(own.retreat, "SP01-050");
  const pending = activate(state, card, enter);
  expect(() => answer(pending, first, repeat, "zone:rear")).toThrow();
  const placed = answer(pending, first, second, "zone:rear");
  expect(placed.attachments[card]).toEqual([first, second]);
  expect([range(placed, card), power(placed, card)]).toEqual([2, 4500]);
  const copied = answer(activate(placed, card, "symbiote-god-knull-copy"), first);
  expect(copied.effectCopies).toEqual([expect.objectContaining({ copiedFromCardId: first, targetCardId: card, duration: "turn" })]);
  const after = resolveAtom(copied, { kind: "MOVE_BATTLE_BASE", cardId: target, destination: "vanguard" });
  expect(power(after, target)).toBe(1000);
  expect(expireTurnEffectsV2(after).state.effectCopies).toEqual([]);
});

it("SP01-048:spider-ally-daredevil-draw 只可支付明置人类角色，支付宿主只抽一张", () => {
  const { state, actor, own, put, putPrinted } = fixture();
  const source = putPrinted(own.baseCards, "SP01-048");
  const cost = put(own.field.vanguard);
  const attachment = put(state.attachments[cost] = []);
  put(own.baseCovered);
  putPrinted(own.baseCards, "SP01-030");
  const pending = activate(state, source, "spider-ally-daredevil-draw");
  expect(pending.decision?.choices.slice().sort()).toEqual([source, cost].sort());
  const done = answer(pending, cost);
  expect(done.players[actor].retreat).toEqual([cost, attachment]);
  expect(done.players[actor].hand).toEqual([own.deck[0]]);
});

it.each([1000, 1500])("SP01-054:spider-nemesis-lash-banish 战基移动后仅裁剪被皮鞭减至零的角色，战力 %s", amount => {
  const { state, own, foe, actor, put, putPrinted } = fixture();
  putPrinted(own.field.rear, "SP01-054");
  const cardId = put(foe.field.vanguard, "target", foe);
  state.cards[cardId].power = amount;
  const attachment = put(state.attachments[cardId] = [], "ally", foe);
  const done = resolveAtom(state, { kind: "MOVE_BATTLE_BASE", cardId, destination: "base" });
  const victim = done.players[actor === 0 ? 1 : 0];
  expect(victim.void).toEqual(amount === 1000 ? [cardId] : []);
  expect(victim.retreat).toEqual(amount === 1000 ? [attachment] : []);
  expect(victim.baseCards).toEqual(amount === 1000 ? [] : [cardId]);
});

it("SP01-055:spider-nemesis-vulture-move SP01-055:spider-nemesis-vulture-attach 弃牌后重算机械池，不可少弃，二次效果移动不重复触发", () => {
  const { state, own, actor, putPrinted } = fixture();
  const cardId = putPrinted(own.baseCards, "SP01-055");
  const cost = ["SP01-020", "SD01-016", "SP01-023"].map(no => putPrinted(own.hand, no));
  own.hand.push(...own.deck.splice(0, 3));
  const first = putPrinted(own.retreat, "SD01-016");
  const moved = play(state, { type: "MOVE_BATTLE_BASE", cardId, from: "base", destination: "rear" });
  const pending = accept(moved);
  expect(() => answer(pending, first, cost[0], cost[1])).toThrow();
  expect(() => answer(pending, ...cost.slice(0, 2))).toThrow();
  const paid = answer(pending, ...cost);
  expect(paid.decision?.choices).toEqual([first, cost[1]]);
  const done = answer(paid, cost[1]);
  expect(done.attachments[cardId]).toEqual([cost[1]]);
  expect(done.players[actor].retreat).toEqual([first, cost[0], cost[2]]);
  const again = resolveAtom(done, { kind: "MOVE_BATTLE_BASE", cardId, destination: "base" });
  expect(again.decision).toBeNull();
  expect(again.players[actor].hand).toHaveLength(3);
});

it.each(["match", "unmatched", "empty", "full"] as const)("SP01-060:spider-nemesis-lizard-move 必发展示，仅对所选盖卡强制同级盖放，%s", mode => {
  const { state, own, actor, put, putPrinted } = fixture();
  const cardId = putPrinted(own.field.vanguard, "SP01-060");
  const first = putPrinted(own.baseCovered, "SP01-025");
  const second = putPrinted(own.baseCovered, "SP01-024");
  const target = mode === "empty" ? null : putPrinted(own.retreat, "SP01-025");
  if (mode === "full") for (let i = 0; i < 3; i++) put(own.baseCards);
  const pending = play(state, { type: "MOVE_BATTLE_BASE", cardId, from: "vanguard", destination: "base" });
  const pair = mode === "match" || mode === "unmatched";
  expect(pending.decision).toMatchObject({
    kind: "EFFECT_TARGETS", min: 1, max: pair ? 2 : 1, choices: pair ? [first, second, target] : [first, second],
  });
  const enemy = actor === 0 ? 1 : 0;
  const view = projectBattleViewV2(pending, enemy, "pending");
  expect(view.decisionCards).toEqual([]);
  expect(view.players[actor].baseCovered).toEqual([]);
  if (pair && target) {
    expect(() => answer(pending, first)).toThrow();
    expect(() => answer(pending, target)).toThrow();
    expect(() => answer(pending, second, target)).toThrow();
  }
  const shown = mode === "unmatched" ? second : first;
  const placed = mode === "match" && target ? [target] : [];
  const result = executeAuthoritativeCommandV2(pending, {
    actor, expectedRevision: pending.revision, commandId: "reveal",
    command: { type: "ANSWER_DECISION", decisionId: pending.decision!.id, cardIds: [shown, ...placed] },
  });
  if (!result.ok) throw Error(result.message);
  expect(result.events.filter(e => e.type === "CARDS_REVEALED")).toEqual([{
    type: "CARDS_REVEALED", sourceCardId: cardId, cards: [{ instanceId: shown, definitionId: state.cards[shown].definitionId }],
  }]);
  const done = result.state;
  expect(done.players[actor].baseCovered).toEqual([first, second, ...placed]);
  expect(done.players[actor].retreat).toEqual(placed.length ? [] : own.retreat);
  expect(done.usage.effectUseKeysThisTurn).toContain(cardId + ":spider-nemesis-lizard-move");
  expect(projectBattleViewV2(done, enemy, "done").players[actor].baseCovered).toEqual([]);
  const again = resolveAtom(done, { kind: "MOVE_BATTLE_BASE", cardId, destination: "vanguard" });
  expect(again.decision).toBeNull();
  expect(validateStateInvariantsV2(again)).toEqual([]);
});

it("SP01-030:multiverse-invitation-attach-draw 牌库只剩一张也能支付，抽到末张后判负", () => {
  const { state, own, actor, put, putPrinted } = fixture();
  const hostCardId = put(own.field.rear);
  const cardId = putPrinted(own.hand, "SP01-030");
  const cost = putPrinted(own.retreat, "SP01-007");
  own.void.push(...own.deck.splice(1));
  const pending = resolveAtom(state, { kind: "ATTACH", cardId, hostCardId });
  const choose = accept(pending);
  const result = executeAuthoritativeCommandV2(choose, {
    actor, commandId: "short-draw", expectedRevision: choose.revision,
    command: { type: "ANSWER_DECISION", decisionId: choose.decision!.id, cardIds: [cost] },
  });
  if (!result.ok) throw Error(result.message);
  expect(result.state.players[actor].void).toEqual([...own.void, cardId, cost]);
  expect(result.state.players[actor].hand).toEqual(own.deck);
  expect(result.events.filter(e => e.type === "TURN_CARDS_DRAWN")).toEqual([
    { type: "TURN_CARDS_DRAWN", actor, sourceCardId: cardId, count: 1 },
  ]);
  expect(result.state).toMatchObject({ status: "finished", winner: actor === 0 ? 1 : 0, decision: null });
  expect(validateStateInvariantsV2(result.state)).toEqual([]);
});

it.each([1, 2])("SP01-031:stand-righteous-defeat-banish SP01-031:stand-righteous-void-return 必发裁三剩 %s 张时裁完判负，不接续进场", n => {
  const { state, own, actor, foe, put, putPrinted } = fixture();
  const source = putPrinted(own.retreat, "SP01-031");
  const targetId = put(foe.field.vanguard, "winner", foe);
  const web = putPrinted(own.void, "SP01-007");
  own.hand.push(...own.deck.splice(n));
  const done = trigger(state, {
    type: "CHARACTER_BATTLE_RESOLVED", attackerId: source, targetId, winnerCardId: targetId, defeatedCardIds: [source], tied: false,
  });
  expect(done.players[actor].void).toEqual([web, ...own.deck]);
  expect(done.players[actor].deck).toEqual([]);
  expect(done).toMatchObject({ status: "finished", winner: actor === 0 ? 1 : 0, decision: null });
  expect(validateStateInvariantsV2(done)).toEqual([]);
});

it.each([1, 2, 3, 4])("SP01-042:spider-nemesis-green-goblin-infiltrate 剩 %s 张时先裁一再抽二，牌库清空即终止", n => {
  const { state, own, actor, putPrinted } = fixture();
  const source = putPrinted(own.field.vanguard, "SP01-042");
  own.retreat.push(...own.deck.splice(n));
  const enemy = actor === 0 ? 1 : 0;
  const done = activate(state, source, "spider-nemesis-green-goblin-infiltrate");
  expect(done.players[actor].void).toEqual(own.deck.slice(0, 1));
  expect(done.players[actor].hand).toEqual(own.deck.slice(1, 3));
  expect(done.players[actor].deck).toEqual(own.deck.slice(3));
  expect(done.players[enemy].baseCards).toEqual(n > 3 ? [source] : []);
  if (n <= 3) expect(done).toMatchObject({ status: "finished", winner: enemy, decision: null });
  else expect(done.status).toBe("playing");
  expect(validateStateInvariantsV2(done)).toEqual([]);
});
