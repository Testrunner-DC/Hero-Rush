import { describe, expect, it } from "vitest";
import type { Card } from "../../types/card";
import { fieldZoneOf } from "../effects/selectors";
import {
  applyAtomicOperationsV2, cardControllerV2, createGameV2, executeAuthoritativeCommandV2,
  collectTriggeredEffectsV2, getEffectV2, executeCommandV2, validateStateInvariantsV2, type GameCommandV2, type GameStateV2,
} from "../index";

function game(): GameStateV2 {
  const mainDeck = Array.from({ length: 50 }, (_, i) => `main-${i}`);
  const rushDeck = Array.from({ length: 9 }, (_, i) => `rush-${i}`);
  const cardDefinitions = [...mainDeck, ...rushDeck].map((id, i): Card => ({
    id, card_no: id, name: id, card_type: i < 50 ? 1 : 2, card_type_name: "测试", cost: 1, cost_name: "Lv1",
    attribute: 1, attribute_name: "红", attribute_color: "#d33", pp_value: null, dp_value: null,
    power: i < 50 ? "1000" : null, signal_color: null, signal_color_text: null, feature: null, feature_text: null,
    effect: "", package: "TEST", package_short: "T", rarity: 1, rarity_code: "C", rarity_cn: "普通",
    rarity_color: "#000", image_url: "", r: 1,
  }));
  const initial = createGameV2({
    matchId: "control", seed: "control", cardDefinitions,
    players: [{ name: "A", mainDeck, rushDeck }, { name: "B", mainDeck, rushDeck }],
  });
  return { ...initial, status: "playing", flow: { kind: "ACTION", actor: initial.activePlayer }, decision: null };
}

it("借用角色消耗攻击机会后撤退仍通过状态校验", () => {
  let state = game();
  state.turnNumber = 2;
  const actor = state.activePlayer;
  const borrowed = state.players[actor === 0 ? 1 : 0].hand[0];
  state = applyAtomicOperationsV2(state, [{ kind: "PLACE_FIELD", controller: actor, cardId: borrowed, destination: "vanguard" }]).state;
  function submit(command: GameCommandV2) {
    const result = executeAuthoritativeCommandV2(state, { actor, commandId: "cmd" + state.revision, expectedRevision: state.revision, command });
    if (!result.ok) throw new Error(result.message);
    return result.state;
  }
  state = submit({ type: "END_ACTION_PHASE" });
  state = submit({ type: "SUBMIT_BATTLE_LAYOUT", layout: { vanguard: borrowed, flankLeft: null, flankRight: null, rear: null }, flankOrder: ["flankLeft", "flankRight"] });
  state = submit({ type: "DECLARE_ATTACK", attackerId: borrowed, target: { kind: "breach", zone: "vanguard" } });
  expect(validateStateInvariantsV2(state)).toEqual([]);
  const result = applyAtomicOperationsV2(state, [{ kind: "RETREAT", cardIds: [borrowed] }]);
  expect(result.trace[0].succeeded).toBe(true);
  expect(result.state.usage.attackedCardIdsByPlayer[actor]).toEqual([borrowed]);
  expect(result.state.usage.attackedCardIdsByPlayer[actor === 0 ? 1 : 0]).toEqual([]);
  expect(validateStateInvariantsV2(result.state)).toEqual([]);
});

describe.each([0, 1] as const)("场上卡牌由玩家 %i 控制", controller => {
  const owner = controller === 0 ? 1 : 0;

  it.each(["MOVE_TO_DECK_TOP", "MOVE_TO_DECK_BOTTOM"] as const)("301.25 %s 按结附顺序返回各自卡组", kind => {
    const s = game();
    const [host, first, last] = s.players[controller].hand;
    const [foreign] = s.players[owner].hand;
    const result = applyAtomicOperationsV2(s, [
      { kind: "PLACE_FIELD", cardId: host, destination: "rear" },
      ...[first, foreign, last].map(cardId => ({ kind: "ATTACH" as const, hostCardId: host, cardId })),
      { kind, cardId: host },
    ]);
    const top = kind === "MOVE_TO_DECK_TOP";
    expect(result.state.players[controller].deck).toEqual(top
      ? [last, first, host, ...s.players[controller].deck] : [...s.players[controller].deck, host, first, last]);
    expect(result.state.players[owner].deck.at(top ? 0 : -1)).toBe(foreign);
    expect(result.state.attachments[host]).toBeUndefined();
    expect(validateStateInvariantsV2(result.state)).toEqual([]);
  });

  it("301.25.l 原宿主变为结附卡时，旧结附归还各自撤退区", () => {
    const s = game();
    const [host, next] = s.players[controller].hand;
    const [foreign] = s.players[owner].hand;
    const result = applyAtomicOperationsV2(s, [
      { kind: "PLACE_FIELD", cardId: host, destination: "rear" },
      { kind: "PLACE_FIELD", cardId: next, destination: "vanguard" },
      { kind: "ATTACH", cardId: foreign, hostCardId: host },
      { kind: "ATTACH", cardId: host, hostCardId: next },
    ]);
    expect(result.state.attachments).toEqual({ [next]: [host] });
    expect(result.state.players[owner].retreat).toEqual([foreign]);
    expect(validateStateInvariantsV2(result.state)).toEqual([]);
  });

  it("SP01-054 只裁剪因减力撤退的角色，跟随的结附卡留在撤退区", () => {
    const s = game();
    const [lash] = s.players[controller].hand;
    const [target, attached] = s.players[owner].hand;
    s.cards[lash].cardNo = "SP01-054";
    const moved = applyAtomicOperationsV2(s, [
      { kind: "PLACE_FIELD", cardId: lash, destination: "rear" },
      { kind: "PLACE_FIELD", cardId: target, destination: "rear" },
      { kind: "ATTACH", cardId: attached, hostCardId: target },
      { kind: "MOVE_BATTLE_BASE", cardId: target, destination: "base" },
    ]);
    const trigger = collectTriggeredEffectsV2(moved.state, moved.events).find(t => t.effectId === "spider-nemesis-lash-move")!;
    const reduced = applyAtomicOperationsV2(moved.state, trigger.operations, lash);
    const follow = collectTriggeredEffectsV2(reduced.state, reduced.events).find(t => t.effectId === "spider-nemesis-lash-banish")!;
    const done = applyAtomicOperationsV2(reduced.state, follow.operations, lash);
    expect(done.state.players[owner].void).toEqual([target]);
    expect(done.state.players[owner].retreat).toEqual([attached]);
    expect(validateStateInvariantsV2(done.state)).toEqual([]);
  });

  it("SD02-002 借用的机械战败后由战败方盖放，原主同名卡不触发", () => {
    const s = game();
    const [attacker, ownRecycler, borrowed] = s.players[owner].hand;
    const [recycler] = s.players[controller].hand;
    s.activePlayer = owner;
    s.turnNumber = 3;
    for (const id of [ownRecycler, recycler]) s.cards[id].cardNo = "SD02-002";
    s.cards[borrowed].features = ["机械"];
    s.cards[attacker].power = 3000;
    const { state } = applyAtomicOperationsV2(s, [
      { kind: "PLACE_FIELD", cardId: attacker, destination: "vanguard" },
      { kind: "PLACE_FIELD", cardId: borrowed, controller, destination: "vanguard" },
      { kind: "PLACE_FIELD", cardId: recycler, destination: "rear" },
      { kind: "PLACE_FIELD", cardId: ownRecycler, destination: "rear" },
    ]);
    state.flow = { kind: "BATTLE_RESPONSE", actor: owner, priority: owner };
    state.battle = { order: ["vanguard"], cursor: 0, attackerId: attacker, target: { kind: "character", cardId: borrowed },
      priorityPlayer: owner, attackedCardIds: [attacker], consecutivePasses: 1, responseSummoned: [false, false] };
    const result = executeCommandV2(state, { actor: owner, expectedRevision: state.revision, commandId: "borrowed-loss", command: { type: "PASS_PRIORITY" } });
    if (!result.ok) throw new Error(result.message);
    const returned = result.events.find(e => e.type === "CARDS_RETREATED");
    expect(returned).toMatchObject({ fromFieldZones: { [borrowed]: "vanguard" }, previousControllers: { [borrowed]: controller } });
    const triggers = collectTriggeredEffectsV2(result.state, result.events).filter(t => t.effectId === "computing-recycle");
    expect(triggers.map(t => t.sourceCardId)).toEqual([recycler]);
    const covered = applyAtomicOperationsV2(result.state, triggers[0].operations, recycler).state;
    expect(covered.players[controller].baseCovered).toContain(borrowed);
    expect(covered.players[owner].baseCovered).not.toContain(borrowed);
    expect(validateStateInvariantsV2(covered)).toEqual([]);
  });

  it("BP01-101 只选择两个宿主时，随行两张结附不把 X 从 2 提高到 4", () => {
    const s = game();
    const [source, second, firstLink, nextLink, lv2, lv4] = s.players[controller].hand;
    s.cards[source].cardNo = "BP01-101";
    s.cards[lv2].level = 2;
    s.cards[lv4].level = 4;
    const placed = applyAtomicOperationsV2(s, [
      { kind: "MOVE_TO_BASE", cardId: source, face: "up" },
      { kind: "MOVE_TO_BASE", cardId: second, face: "up" },
      { kind: "ATTACH", cardId: firstLink, hostCardId: source },
      { kind: "ATTACH", cardId: nextLink, hostCardId: second },
    ]).state;
    const initial = getEffectV2("BP01-101", "split-arrow-retreat-base")!;
    const paid = applyAtomicOperationsV2(placed, initial.buildOperations(placed, controller, source, [source, second]), source);
    expect(paid.state.players[controller].retreat).toHaveLength(4);
    const follow = collectTriggeredEffectsV2(paid.state, paid.events).find(t => t.effectId === "split-arrow-place");
    expect(follow?.targeting?.choices).toContain(lv2);
    expect(follow?.targeting?.choices).not.toContain(lv4);
  });

  it("BP01-101 自身从正面基地撤退后可继续按支付数选择，跟随的结附不计入 X", () => {
    const s = game();
    const [source, attached, lv1, lv2] = s.players[controller].hand;
    s.cards[source].cardNo = "BP01-101";
    s.cards[lv2].level = 2;
    const placed = applyAtomicOperationsV2(s, [
      { kind: "MOVE_TO_BASE", cardId: source, face: "up" },
      { kind: "ATTACH", cardId: attached, hostCardId: source },
    ]).state;
    const initial = getEffectV2("BP01-101", "split-arrow-retreat-base")!;
    expect(initial.targeting!(placed, controller, source).choices).toContain(attached);
    const separate = applyAtomicOperationsV2(placed, initial.buildOperations(placed, controller, source, [attached]), source);
    expect(separate.state.players[controller].baseCards).toContain(source);
    expect(separate.state.players[controller].retreat).toEqual([attached]);
    const both = applyAtomicOperationsV2(placed, initial.buildOperations(placed, controller, source, [source, attached]), source);
    const bothFollow = collectTriggeredEffectsV2(both.state, both.events).find(t => t.effectId === "split-arrow-place");
    expect(bothFollow?.targeting?.choices).toContain(lv2);
    expect(bothFollow?.targeting?.choices).not.toContain(lv1);
    const paid = applyAtomicOperationsV2(placed, initial.buildOperations(placed, controller, source, [source]), source);
    const follow = collectTriggeredEffectsV2(paid.state, paid.events).find(t => t.effectId === "split-arrow-place");
    expect(follow?.targeting?.choices).toContain(lv1);
    expect(follow?.targeting?.choices).not.toContain(lv2);
  });

  it("借用角色授予唯一时只看控制者场上的同名角色", () => {
    const s = game();
    const [borrowed, duplicate] = s.players[owner].hand;
    s.cards[duplicate].cardNo = s.cards[borrowed].cardNo;
    const placed = applyAtomicOperationsV2(s, [
      { kind: "PLACE_FIELD", cardId: borrowed, controller, destination: "vanguard" },
    ]).state;
    for (const seat of [controller, owner] as const) {
      const result = applyAtomicOperationsV2(placed, [
        { kind: "MOVE_TO_BASE", cardId: duplicate, face: "up", controller: seat },
        { kind: "GRANT_KEYWORD", grant: { id: "unique", sourceCardId: borrowed, targetCardId: borrowed, keyword: "unique", duration: "turn" } },
      ]);
      expect(result.trace[1].succeeded).toBe(seat !== controller);
      expect(validateStateInvariantsV2(result.state)).toEqual([]);
    }
  });

  it("结附卡沿用宿主控制者，作为唯一的目标或同名卡都能阻止冲突", () => {
    const s = game();
    const [attached] = s.players[owner].hand;
    const [host, ally] = s.players[controller].hand;
    s.cards[attached].cardNo = s.cards[ally].cardNo;
    const result = applyAtomicOperationsV2(s, [
      { kind: "PLACE_FIELD", cardId: host, destination: "vanguard" },
      { kind: "PLACE_FIELD", cardId: ally, destination: "rear" },
      { kind: "ATTACH", cardId: attached, hostCardId: host },
      { kind: "GRANT_KEYWORD", grant: { id: "unique-ally", sourceCardId: host, targetCardId: ally, keyword: "unique", duration: "turn" } },
      { kind: "GRANT_KEYWORD", grant: { id: "unique-attached", sourceCardId: host, targetCardId: attached, keyword: "unique", duration: "turn" } },
    ]);
    expect(result.trace.slice(-2).map(step => step.succeeded)).toEqual([false, false]);
    expect(validateStateInvariantsV2(result.state)).toEqual([]);
  });

  it("战区移动按控制者空位执行，拥有者的同名战区互不影响", () => {
    const s = game();
    const [borrowed, opposite] = s.players[owner].hand;
    const [ally] = s.players[controller].hand;
    const placed = applyAtomicOperationsV2(s, [
      { kind: "PLACE_FIELD", cardId: borrowed, controller, destination: "vanguard" },
      { kind: "PLACE_FIELD", cardId: opposite, destination: "rear" },
      { kind: "PLACE_FIELD", cardId: ally, destination: "flankLeft" },
    ]).state;
    expect(cardControllerV2(placed, borrowed)).toBe(controller);
    expect(fieldZoneOf(placed, controller, borrowed)).toBe("vanguard");
    expect(fieldZoneOf(placed, owner, borrowed)).toBeNull();
    const result = applyAtomicOperationsV2(placed, [
      { kind: "MOVE_FIELD", cardId: borrowed, destination: "flankLeft" },
      { kind: "MOVE_FIELD", cardId: borrowed, destination: "rear" },
      { kind: "MOVE_FIELD", cardId: borrowed, destination: "rear" },
    ]);
    expect(result.trace.map(step => step.succeeded)).toEqual([false, true, false]);
    expect(result.events).toEqual([{ type: "CARD_MOVED_BY_EFFECT", actor: controller, cardId: borrowed, from: "vanguard", destination: "rear" }]);
    expect(result.state.players[controller].field).toMatchObject({ vanguard: [], rear: [borrowed], flankLeft: [ally] });
    expect(result.state.players[owner]).toEqual(placed.players[owner]);
    expect(result.state.cards[borrowed].owner).toBe(owner);
    expect(validateStateInvariantsV2(result.state)).toEqual([]);
  });

  it("撤退记录离场前的战区，宿主与结附卡分别回到各自拥有者的撤退区", () => {
    const s = game();
    const [borrowed] = s.players[owner].hand;
    const [attached, source] = s.players[controller].hand;
    const placed = applyAtomicOperationsV2(s, [
      { kind: "PLACE_FIELD", cardId: borrowed, controller, destination: "rear" },
      { kind: "ATTACH", cardId: attached, hostCardId: borrowed },
    ]).state;
    const result = applyAtomicOperationsV2(placed, [
      { kind: "RETREAT", cardIds: [borrowed], sourceCardId: source },
      { kind: "DRAW", actor: controller, count: 1, requiresPreviousSuccess: true },
    ]);
    expect(result.trace.map(step => step.succeeded)).toEqual([true, true]);
    expect(result.events[0]).toEqual({
      type: "CARDS_RETREATED", reason: "effect", sourceCardId: source, cardIds: [borrowed, attached],
      effectController: controller, fromFieldLevels: { [borrowed]: 1 },
      previousControllers: { [borrowed]: controller }, fromFieldCardIds: [borrowed], fromFieldZones: { [borrowed]: "rear" }, followedAttachmentCardIds: [attached],
    });
    expect(result.state.players[controller].field.rear).toEqual([]);
    expect(result.state.players[owner].retreat).toEqual([borrowed]);
    expect(result.state.players[controller].retreat).toEqual([attached]);
    expect(cardControllerV2(result.state, borrowed)).toBe(owner);
    expect(validateStateInvariantsV2(result.state)).toEqual([]);
  });

  it("他方明置基地可正常撤退，混入手牌时整组拒绝且不把基地记成战区", () => {
    const s = game();
    const [base, hand] = s.players[owner].hand;
    const placed = applyAtomicOperationsV2(s, [{ kind: "MOVE_TO_BASE", cardId: base, controller, face: "up" }]).state;
    const result = applyAtomicOperationsV2(placed, [
      { kind: "RETREAT", cardIds: [base, hand] },
      { kind: "RETREAT", cardIds: [base] },
      { kind: "RETREAT", cardIds: [base] },
    ]);
    expect(result.trace.map(step => step.succeeded)).toEqual([false, true, false]);
    expect(result.events).toEqual([{ type: "CARDS_RETREATED", cardIds: [base], reason: "effect", previousControllers: { [base]: controller }, fromFieldCardIds: [base], fromFieldLevels: { [base]: 1 } }]);
    expect(result.state.players[controller].baseCards).toEqual([]);
    expect(result.state.players[owner].retreat).toEqual([base]);
    expect(result.state.players[owner].hand).toContain(hand);
    expect(validateStateInvariantsV2(result.state)).toEqual([]);
  });

  it("批量撤退保留双方同名战区的来源，盖卡和单独撤退的结附卡没有战区", () => {
    const s = game();
    const [borrowed, attached] = s.players[owner].hand;
    const [opposite, covered, host] = s.players[controller].hand;
    const targets = [opposite, attached, borrowed, covered];
    const result = applyAtomicOperationsV2(s, [
      { kind: "PLACE_FIELD", cardId: borrowed, controller, destination: "rear" },
      { kind: "PLACE_FIELD", cardId: opposite, controller: owner, destination: "rear" },
      { kind: "MOVE_TO_BASE", cardId: covered, face: "down" },
      { kind: "PLACE_FIELD", cardId: host, destination: "vanguard" },
      { kind: "ATTACH", cardId: attached, hostCardId: host },
      { kind: "RETREAT", cardIds: targets },
    ]);
    expect(result.events.at(-1)).toEqual({
      type: "CARDS_RETREATED", reason: "effect", cardIds: targets, directAttachmentCardIds: [attached],
      previousControllers: { [borrowed]: controller, [opposite]: owner },
      fromFieldLevels: { [opposite]: 1, [borrowed]: 1 }, fromFieldCardIds: [opposite, borrowed], fromFieldZones: { [opposite]: "rear", [borrowed]: "rear" },
    });
    expect(result.state.players[controller].field.vanguard).toEqual([host]);
    expect(result.state.players[controller].retreat).toEqual([opposite, covered]);
    expect(result.state.players[owner].retreat).toEqual([attached, borrowed]);
    expect(validateStateInvariantsV2(result.state)).toEqual([]);
  });

  it("战区换位要求同一控制者，不能用拥有者相同代替", () => {
    const s = game();
    const [borrowed, opposite] = s.players[owner].hand;
    const [ally] = s.players[controller].hand;
    const result = applyAtomicOperationsV2(s, [
      { kind: "PLACE_FIELD", cardId: borrowed, controller, destination: "vanguard" },
      { kind: "PLACE_FIELD", cardId: opposite, destination: "rear" },
      { kind: "PLACE_FIELD", cardId: ally, destination: "flankRight" },
      { kind: "SWAP_POSITIONS", cardIds: [borrowed, opposite] },
      { kind: "SWAP_POSITIONS", cardIds: [borrowed, ally] },
    ]);
    expect(result.trace.slice(-2).map(step => step.succeeded)).toEqual([false, true]);
    expect(result.state.players[controller].field).toMatchObject({ vanguard: [ally], flankRight: [borrowed] });
    expect(result.state.players[owner].field.rear).toEqual([opposite]);
    expect(result.events.slice(-2)).toEqual([
      { type: "CARD_MOVED_BY_EFFECT", actor: controller, cardId: borrowed, from: "vanguard", destination: "flankRight" },
      { type: "CARD_MOVED_BY_EFFECT", actor: controller, cardId: ally, from: "flankRight", destination: "vanguard" },
    ]);
    expect(validateStateInvariantsV2(result.state)).toEqual([]);
  });

  it("借用的宿主与结附卡互换时保留控制者和所在战区", () => {
    const s = game();
    const [host] = s.players[owner].hand;
    const [attached] = s.players[controller].hand;
    const result = applyAtomicOperationsV2(s, [
      { kind: "PLACE_FIELD", cardId: host, controller, destination: "flankLeft" },
      { kind: "ATTACH", cardId: attached, hostCardId: host },
      { kind: "SWAP_POSITIONS", cardIds: [attached, host] },
    ]);
    expect(result.trace.map(step => step.succeeded)).toEqual([true, true, true]);
    expect(result.state.players[controller].field.flankLeft).toEqual([attached]);
    expect(result.state.attachments).toEqual({ [attached]: [host] });
    expect(cardControllerV2(result.state, host)).toBe(controller);
    expect(validateStateInvariantsV2(result.state)).toEqual([]);
  });

  it("借用角色与控制者的手牌互换时，离场角色回原拥有者手牌", () => {
    const s = game();
    const [borrowed, wrongHand] = s.players[owner].hand;
    const [incoming] = s.players[controller].hand;
    const result = applyAtomicOperationsV2(s, [
      { kind: "PLACE_FIELD", cardId: borrowed, controller, destination: "rear" },
      { kind: "SWAP_POSITIONS", cardIds: [wrongHand, borrowed] },
      { kind: "SWAP_POSITIONS", cardIds: [borrowed, incoming] },
    ]);
    expect(result.trace.map(step => step.succeeded)).toEqual([true, false, true]);
    expect(result.state.players[controller].field.rear).toEqual([incoming]);
    expect(result.state.players[owner].hand).toEqual(expect.arrayContaining([borrowed, wrongHand]));
    expect(result.state.players[controller].hand).not.toContain(borrowed);
    expect(validateStateInvariantsV2(result.state)).toEqual([]);
  });
});
