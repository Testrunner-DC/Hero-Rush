import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Card, CardDatabase } from "../../types/card";
import {
  applyAtomicOperationsV2,
  CARD_IMPLEMENTATIONS_V2,
  clearEffectRegistryForTestsV2,
  collectTriggeredEffectsV2,
  createGameV2,
  effectiveValueV2,
  effectRegistrySnapshotV2,
  executeAuthoritativeCommandV2,
  executeCommandV2,
  hasKeywordV2,
  isCardEffectSuppressedV2,
  prepareTriggerResolutionV2,
  promoAttackTargetRestrictionV2,
  promoSummonPaymentForbiddenV2,
  projectBattleViewV2,
  projectObserverBattleViewV2,
  PROMO_EFFECT_DEFINITIONS_SP01_V2,
  queueActivatedEffectV2,
  registerPromoEffectsSp01V2,
} from "../index";
import type { CreateGameInputV2, FieldZoneV2, GameEventV2, GameStateV2, PlayerIndex } from "../index";

function definition(id: string, type: 1 | 2): Card {
  return { id, card_no: id, name: id, card_type: type, card_type_name: "测试", cost: 1, cost_name: "Lv1", attribute: 1, attribute_name: "红", attribute_color: "#d33", pp_value: null, dp_value: null, power: type === 1 ? "1000" : null, signal_color: null, signal_color_text: null, feature: null, feature_text: null, effect: "", package: "TEST", package_short: "T", rarity: 1, rarity_code: "C", rarity_cn: "普通", rarity_color: "#000", image_url: `/cards/${id}.png`, r: 1 };
}

function fixtureInput(): CreateGameInputV2 {
  const main0 = Array.from({ length: 50 }, (_, index) => `A-${index}`);
  const main1 = Array.from({ length: 50 }, (_, index) => `B-${index}`);
  const rush0 = Array.from({ length: 9 }, (_, index) => `AR-${index}`);
  const rush1 = Array.from({ length: 9 }, (_, index) => `BR-${index}`);
  return { matchId: "promo-sp01", seed: "promo-sp01", cardDefinitions: [...main0.map((id) => definition(id, 1)), ...main1.map((id) => definition(id, 1)), ...rush0.map((id) => definition(id, 2)), ...rush1.map((id) => definition(id, 2))], players: [{ name: "A", mainDeck: main0, rushDeck: rush0 }, { name: "B", mainDeck: main1, rushDeck: rush1 }] };
}

function state(): GameStateV2 {
  const result = createGameV2(fixtureInput());
  return { ...structuredClone(result), status: "playing", flow: { kind: "ACTION", actor: result.firstPlayer }, decision: null };
}

type Zone = "hand" | "base" | "covered" | "retreat" | "void" | FieldZoneV2;
function place(game: GameStateV2, actor: PlayerIndex, zone: Zone, cardNo: string, options: Partial<{ name: string; level: number; range: number; power: number; attribute: number; features: string[]; printedKeywords: GameStateV2["cards"][string]["printedKeywords"] }> = {}): string {
  const cardId = game.players[actor].deck.shift()!;
  Object.assign(game.cards[cardId], { cardNo, ...options });
  if (zone === "hand") game.players[actor].hand.push(cardId);
  else if (zone === "base") game.players[actor].baseCards.push(cardId);
  else if (zone === "covered") game.players[actor].baseCovered.push(cardId);
  else if (zone === "retreat") game.players[actor].retreat.push(cardId);
  else if (zone === "void") game.players[actor].void.push(cardId);
  else game.players[actor].field[zone].push(cardId);
  return cardId;
}

function submitDecision(game: GameStateV2, cardIds: string[]) {
  const decision = game.decision!;
  return executeAuthoritativeCommandV2(game, {
    actor: decision.actor, commandId: `answer-${game.revision}`, expectedRevision: game.revision,
    command: { type: "ANSWER_DECISION", decisionId: decision.id, cardIds },
  });
}

function answer(game: GameStateV2, cardIds: string[]) {
  const result = submitDecision(game, cardIds);
  if (!result.ok) throw new Error(result.message);
  return result;
}

beforeEach(() => {
  clearEffectRegistryForTestsV2();
  registerPromoEffectsSp01V2();
});
afterEach(() => clearEffectRegistryForTestsV2());

describe("SP01 复用结算的边界", () => {
  it.each([
    ["SP01-008", "spider-companion-silver-sable-draw", "covered"],
    ["SP01-048", "spider-ally-daredevil-draw", "vanguard"],
  ] as const)("%s 撤退成功才抽牌并记录本回合使用，费用离场后不抽牌", (cardNo, effectId, zone) => {
    const game = state();
    const actor = game.activePlayer;
    const source = place(game, actor, "base", cardNo);
    const cost = place(game, actor, zone, "HUMAN", { features: ["人类"] });
    const effect = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === effectId)!;
    expect(effect.targeting?.(game, actor, source).choices).toContain(cost);
    const operations = effect.buildOperations(game, actor, source, [cost]);
    const resolved = applyAtomicOperationsV2(game, operations);
    expect(resolved.state.players[actor].retreat).toContain(cost);
    expect(resolved.state.players[actor].hand).toEqual([...game.players[actor].hand, game.players[actor].deck[0]]);
    expect(resolved.state.usage.effectUseKeysThisTurn).toEqual([`${source}:${effectId}`]);
    const absent = applyAtomicOperationsV2(game, [{ kind: "RETREAT", cardIds: [cost] }]).state;
    const failed = applyAtomicOperationsV2(absent, operations);
    expect(failed.trace.map((step) => step.succeeded)).toEqual([false, false, false]);
    expect(failed.state.players[actor].hand).toEqual(absent.players[actor].hand);
    expect(failed.state.usage.effectUseKeysThisTurn).toEqual([]);
  });

  it.each([
    ["SP01-070", "multiverse-sense-attach-mill", 1, 3],
    ["SP01-070", "multiverse-sense-attach-mill", 2, 3],
    ["SP01-070", "multiverse-sense-attach-mill", 3, 3],
    ["SP01-074", "endgame-blip-attach", 1, 2],
    ["SP01-074", "endgame-blip-attach", 2, 2],
  ] as const)("%s %s 仅响应自身结附，剩 %i 张时尽量弃顶 %i 并判负", (cardNo, effectId, remaining, count) => {
    const game = state();
    const actor = game.activePlayer;
    const enemy = actor === 0 ? 1 : 0;
    const host = place(game, actor, "vanguard", "HOST");
    const source = place(game, actor, "hand", cardNo);
    const attached = applyAtomicOperationsV2(game, [{ kind: "ATTACH", cardId: source, hostCardId: host }]);
    const player = attached.state.players[actor];
    player.hand.push(...player.deck.splice(remaining));
    const other = { type: "CARD_ATTACHED" as const, cardId: player.hand[0], hostCardId: host };
    expect(collectTriggeredEffectsV2(attached.state, [other])).toHaveLength(0);
    const triggers = collectTriggeredEffectsV2(attached.state, attached.events);
    expect(triggers).toMatchObject([{ effectId, optional: false, operations: [{ kind: "DISCARD_DECK_TOP", actor, count }] }]);
    const result = prepareTriggerResolutionV2(attached.state, triggers);
    expect(result.state.players[actor].retreat).toEqual(player.deck);
    expect(result.state.players[actor].deck).toEqual([]);
    expect(result.state).toMatchObject({ status: "finished", winner: enemy, decision: null });
    expect(result.events).toContainEqual({ type: "GAME_WON", reason: "deck_empty", winner: enemy });
    expect(collectTriggeredEffectsV2(result.state, attached.events)).toHaveLength(0);
  });

  it("SP01-032 与 SP01-053 的可选裁剪、舍弃仍须足额支付 3 张", () => {
    const game = state();
    const actor = game.activePlayer;
    const enemy = actor === 0 ? 1 : 0;
    const leader = place(game, actor, "void", "SP01-032");
    const cause = place(game, actor, "base", "WEB", { features: ["蛛网"] });
    place(game, actor, "hand", "SP01-053");
    const attacker = place(game, enemy, "rear", "HUMAN", { power: 3000, features: ["人类"] });
    const player = game.players[actor];
    player.hand.push(...player.deck.splice(3));
    const candidates = () => collectTriggeredEffectsV2(game, [
      { type: "CARDS_BANISHED", cardIds: [leader], sourceCardId: cause },
      { type: "ATTACK_DECLARED", actor: enemy, attackerId: attacker, target: { kind: "breach", zone: "rear" } },
    ]);
    expect(candidates()).toMatchObject([
      { effectId: "alliance-leader-void-draw", optional: true },
      { effectId: "spider-nemesis-riot-attach", optional: true },
    ]);
    player.hand.push(player.deck.pop()!);
    expect(candidates()).toEqual([]);
  });

  it("解除结附与跟随撤退均要求空战区，且不能由普通撤退触发回场", () => {
    const game = state();
    const actor = game.activePlayer;
    const host = place(game, actor, "vanguard", "HOST", { features: ["蛛网"] });
    const suit = place(game, actor, "hand", "SP01-027");
    const warrior = place(game, actor, "retreat", "SP01-028");
    place(game, actor, "flankLeft", "LEFT");
    place(game, actor, "flankRight", "RIGHT");
    const attached = applyAtomicOperationsV2(game, [{ kind: "ATTACH", cardId: suit, hostCardId: host }]);
    const retreat = { type: "CARDS_RETREATED" as const, cardIds: [warrior], reason: "effect" as const };
    expect(collectTriggeredEffectsV2(attached.state, [retreat])).toHaveLength(0);
    const events = [...attached.events, { ...retreat, followedAttachmentCardIds: [warrior] }];
    const candidates = collectTriggeredEffectsV2(attached.state, events);
    expect(candidates.map((candidate) => candidate.effectId).sort()).toEqual(["symbiote-suit-detach", "web-warrior-ultimate-return"]);
    for (const candidate of candidates) expect(candidate.targeting?.choices).toEqual(["zone:rear"]);
    place(attached.state, actor, "rear", "REAR");
    expect(collectTriggeredEffectsV2(attached.state, events)).toHaveLength(0);
  });

  it.each([
    ["SP01-044", "spider-nemesis-electro-arrival", "electro", 3],
    ["SP01-046", "chaos-entropy-arrival", "chaos-entropy", 2],
  ] as const)("%s 基地目标结算成功才追加本回合射程和战力，保留修正标识", (cardNo, effectId, prefix, amount) => {
    const game = state();
    const actor = game.activePlayer;
    const source = place(game, actor, "vanguard", cardNo, { range: 1, power: 1000 });
    const target = place(game, actor === 0 ? 1 : 0, "base", "TARGET", { level: 2 });
    place(game, actor, "covered", "FIRST");
    place(game, actor, "covered", "SECOND");
    const effect = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === effectId)!;
    const operations = effect.buildOperations(game, actor, source, [target]);
    expect(operations.slice(1)).toEqual(["range", "power"].map((type) => expect.objectContaining({
      kind: "ADD_MODIFIER", requiresPreviousSuccess: true,
      modifier: expect.objectContaining({ id: `promo:${source}:${prefix}-${type}:${source}`, type, duration: "turn" }),
    })));
    const resolved = applyAtomicOperationsV2(game, operations);
    expect(effectiveValueV2(resolved.state, source, "range")).toBe(1 + amount);
    expect(effectiveValueV2(resolved.state, source, "power")).toBe(1000 + 1000 * amount);
    const failed = applyAtomicOperationsV2(game, effect.buildOperations(game, actor, source, ["missing-target"]));
    expect(failed.trace.map((step) => step.succeeded)).toEqual([false, false, false]);
    expect(effectiveValueV2(failed.state, source, "range")).toBe(1);
    expect(effectiveValueV2(failed.state, source, "power")).toBe(1000);
  });

  it.each([3, 4, 5])("多元修复与多元感应放置 Lv%i 角色，均只在成功放置 Lv4 以上角色后追加弃牌", (level) => {
    const game = state();
    const actor = game.activePlayer;
    const repair = place(game, actor, "vanguard", "SP01-066");
    const sense = place(game, actor, "base", "SP01-070");
    const role = place(game, actor, "void", "TARGET", { level, features: ["多元", "蛛网"] });
    const first = place(game, actor, "hand", "FIRST");
    const second = place(game, actor, "hand", "SECOND");
    const repairEffect = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "multiverse-repair-strange")!;
    const senseEffect = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "multiverse-sense-void-return")!;
    const context = { triggerEvent: { type: "CARDS_BANISHED" as const, cardIds: [role] } };
    const targets = [role, "zone:rear"];
    const extra = level >= 4 ? [second] : [];
    const wrong = level >= 4 ? [] : [second];
    expect(repairEffect.validateTargets?.(game, actor, repair, [first, ...targets, ...wrong])).toBeTruthy();
    expect(senseEffect.validateTargets?.(game, actor, sense, [...targets, ...wrong], context)).toBeTruthy();
    expect(repairEffect.validateTargets?.(game, actor, repair, [first, ...targets, ...extra])).toBeNull();
    expect(senseEffect.validateTargets?.(game, actor, sense, [...targets, ...extra], context)).toBeNull();
    const repairOps = repairEffect.buildOperations(game, actor, repair, [first, ...targets, ...extra]);
    expect(repairOps[0]).toEqual({ kind: "DISCARD", cardIds: [first] });
    expect(repairOps.map((op) => op.kind)).toEqual(["DISCARD", "PLACE_FIELD", ...(level >= 4 ? ["DISCARD"] : []), "MARK_EFFECT_USED"]);
    const repaired = applyAtomicOperationsV2(game, repairOps, repair);
    expect(repaired.state.players[actor].field.rear).toEqual([role]);
    expect(repaired.state.players[actor].retreat).toEqual([first, ...extra]);
    expect(repaired.state.usage.effectUseKeysThisTurn).toEqual([`${repair}:multiverse-repair-strange`]);
    const senseOps = senseEffect.buildOperations(game, actor, sense, [...targets, ...extra], context);
    expect(senseOps.map((op) => op.kind)).toEqual(["BANISH", "PLACE_FIELD", ...(level >= 4 ? ["DISCARD"] : [])]);
    place(game, actor, "rear", "BLOCKING");
    const blockedRepair = applyAtomicOperationsV2(game, repairOps, repair);
    expect(blockedRepair.state.players[actor].hand).toContain(second);
    expect(blockedRepair.state.players[actor].void).toContain(role);
    expect(blockedRepair.state.players[actor].retreat).toEqual([first]);
    expect(blockedRepair.state.usage.effectUseKeysThisTurn).toEqual([]);
    const blocked = applyAtomicOperationsV2(game, senseOps);
    expect(blocked.state.players[actor].hand).toContain(second);
    expect(blocked.state.players[actor].void).toContain(role);
    expect(blocked.state.players[actor].void).toContain(sense);
  });

  it("多元修复在决策恢复后仍按选牌顺序结算，高等级角色放置夹在两次弃牌之间", () => {
    const game = state();
    const actor = game.activePlayer;
    const source = place(game, actor, "vanguard", "SP01-066");
    const role = place(game, actor, "void", "MULTIVERSE", { level: 4, features: ["多元"] });
    const extra = place(game, actor, "hand", "EXTRA");
    const first = place(game, actor, "hand", "FIRST");
    const effectId = "multiverse-repair-strange";
    const opened = executeCommandV2(game, {
      actor, commandId: "repair-start", expectedRevision: game.revision,
      command: { type: "ACTIVATE_EFFECT", sourceCardId: source, effectId },
    });
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    const recovered: GameStateV2 = JSON.parse(JSON.stringify(opened.state));
    const submit = (cardIds: string[]) => executeCommandV2(recovered, {
      actor, commandId: "repair-confirm", expectedRevision: recovered.revision,
      command: { type: "ANSWER_DECISION", decisionId: recovered.decision!.id, cardIds },
    });
    expect(submit([first, role, "zone:rear"]).ok).toBe(false);
    const answered = submit([role, first, "zone:rear", extra]);
    expect(answered.ok).toBe(true);
    if (!answered.ok) return;
    expect(answered.events.filter((event) => ["CARDS_DISCARDED", "CARD_PLACED_FIELD_BY_EFFECT"].includes(event.type))).toEqual([
      { type: "CARDS_DISCARDED", cardIds: [first] },
      expect.objectContaining({ type: "CARD_PLACED_FIELD_BY_EFFECT", cardId: role, sourceCardId: source, fromZone: "void" }),
      { type: "CARDS_DISCARDED", cardIds: [extra] },
    ]);
    expect(answered.state.usage.effectUseKeysThisTurn).toEqual([`${source}:${effectId}`]);
    expect(answered.state.players[actor].retreat).toEqual([first, extra]);
    expect(answered.state.players[actor].field.rear).toEqual([role]);
  });

  it("多元修复第一张手牌已不在手中时跳过放置、额外弃牌与使用次数登记", () => {
    const game = state();
    const actor = game.activePlayer;
    const source = place(game, actor, "vanguard", "SP01-066");
    const role = place(game, actor, "void", "MULTIVERSE", { level: 4, features: ["多元"] });
    const first = place(game, actor, "hand", "FIRST");
    const extra = place(game, actor, "hand", "EXTRA");
    const effect = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "multiverse-repair-strange")!;
    const operations = effect.buildOperations(game, actor, source, [first, role, "zone:rear", extra]);
    const moved = applyAtomicOperationsV2(game, [{ kind: "MOVE_TO_BASE", cardId: first, face: "up" }]).state;
    const failed = applyAtomicOperationsV2(moved, operations, source);
    expect(failed.trace.map((step) => step.succeeded)).toEqual([false, false, false, false]);
    expect(failed.events).toEqual([]);
    expect(failed.state.players[actor]).toEqual(moved.players[actor]);
    expect(failed.state.usage.effectUseKeysThisTurn).toEqual([]);
  });
});

describe("多元修复与多元感应的可支付选择", () => {
  const repairId = "multiverse-repair-strange";
  const senseId = "multiverse-sense-void-return";

  function oneOpenZone() {
    const game = state();
    const actor = game.activePlayer;
    const player = game.players[actor];
    player.deck.push(...player.hand.splice(0));
    place(game, actor, "flankLeft", "LEFT");
    place(game, actor, "flankRight", "RIGHT");
    return { game, actor };
  }

  it.each([3, 4])("多元修复仅有一组 Lv%i 角色、手牌和空战区时可以完成权威命令", (level) => {
    const { game, actor } = oneOpenZone();
    const source = place(game, actor, "vanguard", "SP01-066");
    const role = place(game, actor, "void", "TARGET", { level, features: ["多元"] });
    const hand = [place(game, actor, "hand", "FIRST")];
    if (level >= 4) hand.push(place(game, actor, "hand", "EXTRA"));
    const result = executeAuthoritativeCommandV2(game, {
      actor, commandId: "repair", expectedRevision: game.revision,
      command: { type: "ACTIVATE_EFFECT", sourceCardId: source, effectId: repairId },
    });
    if (!result.ok) throw new Error(result.message);
    const choices = [...hand, role, "zone:rear"];
    expect(result.state.decision).toMatchObject({ kind: "EFFECT_TARGETS", min: choices.length, max: choices.length, choices });
    const resolved = answer(result.state, choices);
    expect(resolved.state.players[actor].field.rear).toEqual([role]);
    expect(resolved.state.players[actor].retreat).toEqual(hand);
    expect(resolved.state.usage.effectUseKeysThisTurn).toContain(`${source}:${repairId}`);
  });

  it("多元修复手牌不足不会显示无法完成的起动或高等级目标，两档都可支付时允许 3 至 4 项", () => {
    const { game, actor } = oneOpenZone();
    const source = place(game, actor, "vanguard", "SP01-066");
    const high = place(game, actor, "void", "HIGH", { level: 4, features: ["多元"] });
    const first = place(game, actor, "hand", "FIRST");
    const start = () => executeAuthoritativeCommandV2(game, {
      actor, commandId: "repair", expectedRevision: game.revision,
      command: { type: "ACTIVATE_EFFECT", sourceCardId: source, effectId: repairId },
    });
    expect(start().ok).toBe(false);
    expect(projectBattleViewV2(game, actor, "test").legalActions.some((action) =>
      action.type === "ACTIVATE_EFFECT" && action.effectIds.includes(repairId))).toBe(false);
    const low = place(game, actor, "void", "LOW", { level: 3, features: ["多元"] });
    const filtered = start();
    if (!filtered.ok) throw new Error(filtered.message);
    expect(filtered.state.decision).toMatchObject({ min: 3, max: 3, choices: [first, low, "zone:rear"] });
    const extra = place(game, actor, "hand", "EXTRA");
    const both = start();
    if (!both.ok) throw new Error(both.message);
    expect(both.state.decision).toMatchObject({ min: 3, max: 4, choices: [first, extra, high, low, "zone:rear"] });
    expect(() => answer(both.state, [first, high, "zone:rear"])).toThrow();
    expect(() => answer(both.state, [first, extra, low, "zone:rear"])).toThrow();
  });

  it.each([3, 4])("应对中裁剪 Lv%i 蛛网后，多元感应可选回场并保留另一方优先权", (level) => {
    const { game, actor } = oneOpenZone();
    const enemy = actor === 0 ? 1 : 0;
    const host = place(game, actor, "vanguard", "HOST");
    const booster = place(game, actor, "hand", "SP01-034");
    const source = place(game, actor, "base", "SP01-070");
    const web = place(game, actor, "retreat", "WEB", { level, features: ["蛛网"] });
    const extra = level >= 4 ? [place(game, actor, "hand", "EXTRA")] : [];
    const attached = applyAtomicOperationsV2(game, [{ kind: "ATTACH", cardId: booster, hostCardId: host }]).state;
    const start = executeAuthoritativeCommandV2({
      ...attached, flow: { kind: "TURN_RESPONSE", actor, priority: actor },
      turnResponse: { priorityPlayer: actor, consecutivePasses: 0, responseSummoned: [false, false] },
    }, {
      actor, commandId: "prune-web", expectedRevision: game.revision,
      command: { type: "ACTIVATE_EFFECT", sourceCardId: booster, effectId: "ultimate-mode-response-boost" },
    });
    if (!start.ok) throw new Error(start.message);
    const optional = answer(start.state, [web]);
    expect(optional.state.decision).toMatchObject({ kind: "OPTIONAL_EFFECT", actor });
    const skipped = answer(optional.state, ["skip"]);
    expect(skipped.state.players[actor].void).toEqual([web]);
    expect(skipped.state.players[actor].baseCards).toContain(source);
    const choose = answer(JSON.parse(JSON.stringify(optional.state)), ["resolve"]);
    const choices = [web, "zone:rear", ...extra];
    expect(choose.state.decision).toMatchObject({ kind: "EFFECT_TARGETS", min: choices.length, max: choices.length, choices });
    const resolved = answer(choose.state, choices);
    expect(resolved.state.decision).toBeNull();
    expect(resolved.state.players[actor].field.rear).toEqual([web]);
    expect(resolved.state.players[actor].void).toEqual([source]);
    expect(resolved.state.players[actor].retreat).toEqual(extra);
    expect(resolved.state.flow).toMatchObject({ kind: "TURN_RESPONSE", priority: enemy });
  });

  it("多元感应仅列出本次裁剪、仍在己方虚空且能支付的蛛网，失效后跳过可选决策", () => {
    const { game, actor } = oneOpenZone();
    const source = place(game, actor, "vanguard", "SP01-070");
    const high = place(game, actor, "void", "HIGH", { level: 4, features: ["蛛网"] });
    const old = place(game, actor, "void", "OLD", { level: 3, features: ["蛛网"] });
    const enemy = place(game, actor === 0 ? 1 : 0, "void", "ENEMY", { level: 3, features: ["蛛网"] });
    const stale = place(game, actor, "retreat", "STALE", { level: 3, features: ["蛛网"] });
    const event = { type: "CARDS_BANISHED" as const, cardIds: [high, enemy, stale] };
    expect(collectTriggeredEffectsV2(game, [event])).toHaveLength(0);
    const low = place(game, actor, "void", "LOW", { level: 3, features: ["蛛网"] });
    event.cardIds.push(low);
    const queued = collectTriggeredEffectsV2(game, [event]);
    expect(queued).toHaveLength(1);
    expect(queued[0]).toMatchObject({ effectId: senseId, targeting: { min: 2, max: 2, choices: [low, "zone:rear", "zone:vanguard"] } });
    const effect = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === senseId)!;
    for (const invalid of [old, high, enemy, stale]) {
      const targets = [invalid, "zone:rear"];
      expect(effect.validateTargets?.(game, actor, source, targets, { triggerEvent: event })).toBeTruthy();
      expect(effect.buildOperations(game, actor, source, targets, { triggerEvent: event })).toEqual([]);
    }
    const moved = applyAtomicOperationsV2(game, [{ kind: "RETREAT", cardIds: [low], fromZone: "void" }]).state;
    expect(prepareTriggerResolutionV2(moved, queued).state.decision).toBeNull();
    const removed = applyAtomicOperationsV2(game, [{ kind: "RETREAT", cardIds: [source] }]).state;
    expect(prepareTriggerResolutionV2(removed, queued).state.decision).toBeNull();
    const extra = place(game, actor, "hand", "EXTRA");
    const mixed = collectTriggeredEffectsV2(game, [event]);
    expect(mixed[0].targeting).toMatchObject({ min: 2, max: 3, choices: [high, low, "zone:rear", "zone:vanguard", extra] });
    place(game, actor, "rear", "BLOCK");
    expect(prepareTriggerResolutionV2(game, mixed).state.decision?.kind).toBe("OPTIONAL_EFFECT");
    expect(collectTriggeredEffectsV2(game, [event])[0].targeting?.choices).toEqual([high, low, "zone:vanguard", extra]);
    const blocked = [low, "zone:rear"];
    expect(effect.validateTargets?.(game, actor, source, blocked, { triggerEvent: event })).toBeTruthy();
    expect(effect.buildOperations(game, actor, source, blocked, { triggerEvent: event })).toEqual([]);
  });
});

describe("SP01-077 多元逆转", () => {
  const effect = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "multiverse-reversal-punk")!;

  it.each([0, 1] as const)("玩家 %i 只将己方虚空区全部蛛网移回撤退区，不触发角色离场能力", (actor) => {
    const game = state();
    const enemy = actor === 0 ? 1 : 0;
    const source = place(game, actor, "hand", "SP01-077", { features: ["人类", "蛛网"], level: 3 });
    const first = place(game, actor, "void", "SP01-004", { features: ["蛛网"] });
    const other = place(game, actor, "void", "OTHER", { features: ["机械"] });
    const second = place(game, actor, "void", "WEB", { features: ["蛛网"] });
    const previous = place(game, actor, "retreat", "PREVIOUS", { features: ["蛛网"] });
    place(game, actor, "vanguard", "ALLY");
    place(game, enemy, "void", "ENEMY-WEB", { features: ["蛛网"] });
    place(game, enemy, "retreat", "ENEMY-RETIRED", { features: ["蛛网"] });
    expect(effect.targeting?.(game, actor, source).choices).toEqual(["mode:banish-retreat", "mode:return-void"]);
    const operations = effect.buildOperations(game, actor, source, ["mode:return-void"]);
    expect(operations[1]).toEqual({
      kind: "RETREAT", fromZone: "void", cardIds: [first, second], sourceCardId: source, requiresPreviousSuccess: true,
    });
    const resolved = applyAtomicOperationsV2(game, operations, source);
    expect(resolved.state.players[actor].void).toEqual([other]);
    expect(resolved.state.players[actor].retreat).toEqual([previous, source, first, second]);
    expect(resolved.state.players[enemy]).toEqual(game.players[enemy]);
    expect(resolved.events).toEqual([
      { type: "CARDS_DISCARDED", cardIds: [source] },
      { type: "CARDS_RETREATED", cardIds: [first, second], sourceCardId: source, reason: "effect", fromFieldCardIds: [] },
    ]);
    expect(collectTriggeredEffectsV2(resolved.state, resolved.events)).toHaveLength(0);
  });

  it("部分目标已离开虚空时拒绝整组移动，普通撤退也不能代替虚空回撤退", () => {
    const game = state();
    const actor = game.activePlayer;
    const source = place(game, actor, "hand", "SP01-077", { features: ["蛛网"] });
    const first = place(game, actor, "void", "FIRST", { features: ["蛛网"] });
    const second = place(game, actor, "void", "SECOND", { features: ["蛛网"] });
    const ordinary = applyAtomicOperationsV2(game, [{ kind: "RETREAT", cardIds: [first] }]);
    expect(ordinary.trace[0].succeeded).toBe(false);
    expect(ordinary.state.players[actor].void).toEqual([first, second]);
    const operations = effect.buildOperations(game, actor, source, ["mode:return-void"]);
    const moved = applyAtomicOperationsV2(game, [{ kind: "PLACE_FIELD", cardId: second, destination: "rear" }]).state;
    const failed = applyAtomicOperationsV2(moved, operations, source);
    expect(failed.trace.map((step) => step.succeeded)).toEqual([true, false]);
    expect(failed.events).toEqual([{ type: "CARDS_DISCARDED", cardIds: [source] }]);
    expect(failed.state.players[actor].field.rear).toEqual([second]);
    expect(failed.state.players[actor].void).toEqual([first]);
    expect(failed.state.players[actor].retreat).toEqual([source]);
  });

  it.each(["mode:return-void", "mode:banish-retreat"])("自身舍弃失败时不执行 %s", (mode) => {
    const game = state();
    const actor = game.activePlayer;
    const source = place(game, actor, "hand", "SP01-077", { features: ["蛛网"] });
    place(game, actor, "void", "VOID-WEB", { features: ["蛛网"] });
    place(game, actor, "retreat", "RETIRED-WEB", { features: ["蛛网"] });
    const operations = effect.buildOperations(game, actor, source, [mode]);
    const absent = applyAtomicOperationsV2(game, [{ kind: "MOVE_TO_BASE", cardId: source, face: "up" }]).state;
    expect(effect.canActivate?.(absent, actor, source)).toBe(false);
    const failed = applyAtomicOperationsV2(absent, operations, source);
    expect(failed.trace.map((step) => step.succeeded)).toEqual([false, false]);
    expect(failed.events).toEqual([]);
    expect(failed.state.players[actor]).toEqual(absent.players[actor]);
  });

  it("裁剪分支按舍弃后的撤退区结算，计入刚舍弃的蛛网来源", () => {
    const game = state();
    const actor = game.activePlayer;
    const enemy = actor === 0 ? 1 : 0;
    const source = place(game, actor, "hand", "SP01-077", { features: ["人类", "蛛网"] });
    const first = place(game, actor, "retreat", "WEB", { features: ["蛛网"] });
    const other = place(game, actor, "retreat", "NON-WEB");
    const alreadyInVoid = place(game, actor, "void", "OLD", { features: ["蛛网"] });
    place(game, enemy, "retreat", "ENEMY-WEB", { features: ["蛛网"] });
    const operations = effect.buildOperations(game, actor, source, ["mode:banish-retreat"]);
    const resolved = applyAtomicOperationsV2(game, operations, source);
    expect(resolved.state.players[actor].retreat).toEqual([other]);
    expect(resolved.state.players[actor].void).toEqual([alreadyInVoid, first, source]);
    expect(resolved.state.players[enemy]).toEqual(game.players[enemy]);
    expect(resolved.events).toEqual([
      { type: "CARDS_DISCARDED", cardIds: [source] },
      { type: "CARDS_BANISHED", cardIds: [first, source], sourceCardId: source, fromRetreatCardIds: [first, source] },
    ]);
  });

  it("仅自身是蛛网时可裁剪自身，空虚空和伪造模式均不可选", () => {
    const game = state();
    const actor = game.activePlayer;
    const source = place(game, actor, "hand", "SP01-077", { features: ["蛛网"] });
    expect(effect.canActivate?.(game, actor, source)).toBe(true);
    expect(effect.targeting?.(game, actor, source).choices).toEqual(["mode:banish-retreat"]);
    expect(effect.buildOperations(game, actor, source, ["mode:return-void"])).toEqual([]);
    expect(effect.buildOperations(game, actor, source, ["mode:forged"])).toEqual([]);
    const result = applyAtomicOperationsV2(game, effect.buildOperations(game, actor, source, ["mode:banish-retreat"]), source);
    expect(result.state.players[actor].void).toEqual([source]);
    expect(result.state.players[actor].retreat).toEqual([]);
  });
});

describe("SP01 结附/放置事件批次", () => {
  it("SP01-001～009 完成登记，13 个起动/触发效果进入注册表", () => {
    const records = CARD_IMPLEMENTATIONS_V2.filter((item) => /^SP01-00[1-9]$/.test(item.cardNo));
    expect(records).toHaveLength(9);
    expect(records.every((item) => item.tests.includes("promo-effects-sp01.test.ts"))).toBe(true);
    expect(PROMO_EFFECT_DEFINITIONS_SP01_V2.filter((item) => /^SP01-00[1-9]$/.test(item.cardNo))).toHaveLength(13);
    expect(effectRegistrySnapshotV2().filter((item) => /^SP01-00[1-9]$/.test(item.cardNo))).toHaveLength(13);
  });

  it("SP01-065 共用 EB01-014，其他 79 个卡号登记 104 个效果及续段", () => {
    const records = CARD_IMPLEMENTATIONS_V2.filter((item) => /^SP01-/.test(item.cardNo));
    expect(records).toHaveLength(79);
    expect(records.some(r => r.cardNo === "SP01-065")).toBe(false);
    expect(PROMO_EFFECT_DEFINITIONS_SP01_V2).toHaveLength(104);
    expect(effectRegistrySnapshotV2().filter((item) => /^SP01-/.test(item.cardNo))).toHaveLength(104);
  });

  it("SP01 每个效果均说明费用、对象、结算与期限，回合一次和回合持续分开记录", () => {
    const entries = effectRegistrySnapshotV2().filter((item) => item.cardNo.startsWith("SP01-"));
    for (const effect of entries) {
      expect(effect.semanticContract.sources, effect.identity).toMatchObject({
        cost: "declared", target: "declared", resolution: "declared", duration: "declared",
      });
      expect(["instant", "turn"], effect.identity).toContain(effect.semanticContract.duration);
      if (effect.cardNo === "SP01-064") {
        expect(effect.semanticContract.sources, effect.identity).toMatchObject({ condition: "declared", visibility: "declared" });
      }
    }
    const contract = (id: string) => entries.find((item) => item.effectId === id)!.semanticContract;
    expect(contract("spider-companion-silver-sable-draw")).toMatchObject({
      cost: "retreat-one-own-base-card-including-covered", target: "controller", duration: "instant",
    });
    expect(contract("spider-nemesis-electro-arrival")).toMatchObject({
      cost: "resolution-first:cover-base-character", duration: "turn",
    });
    expect(contract("spider-nemesis-negative-payment-lock")).toMatchObject({
      cost: "none", target: "controller", duration: "turn",
    });
    expect(contract("multiverse-sense-void-return")).toMatchObject({
      cost: "banish-self", resolution: "place-web-then-discard-one-hand-if-lv4-or-higher",
    });
  });

  it("「蜘蛛宿敌」卡耐基从场上撤退后支付手牌并结附，随后压低敌方最低战力角色", () => {
    const game = state();
    const actor = game.activePlayer;
    const enemy = (actor === 0 ? 1 : 0) as PlayerIndex;
    const source = place(game, actor, "retreat", "SP01-001", { level: 6 });
    const discard = place(game, actor, "hand", "DISCARD");
    const host = place(game, actor, "vanguard", "HUMAN-HOST", { level: 5, features: ["人类"], power: 3000 });
    const low = place(game, enemy, "vanguard", "LOW", { power: 2000 });
    place(game, enemy, "rear", "HIGH", { power: 4000 });
    const retreatEvent = { type: "CARDS_RETREATED" as const, cardIds: [source], reason: "effect" as const, fromFieldCardIds: [source] };
    const returnTrigger = collectTriggeredEffectsV2(game, [retreatEvent])[0];
    expect(returnTrigger.optional).toBe(true);
    expect(returnTrigger.targeting?.choices).toEqual(expect.arrayContaining([discard, host]));
    const returnEffect = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "spider-nemesis-carnage-return")!;
    const attached = applyAtomicOperationsV2(game, returnEffect.buildOperations(game, actor, source, [discard, host]));
    expect(attached.state.players[actor].retreat).toContain(discard);
    expect(attached.state.attachments[host]).toContain(source);

    const pressure = collectTriggeredEffectsV2(attached.state, attached.events).find((item) => item.effectId === "spider-nemesis-carnage-pressure")!;
    expect(pressure.targeting?.choices).toEqual([low]);
    const pressureEffect = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "spider-nemesis-carnage-pressure")!;
    const { state: resolved, events } = applyAtomicOperationsV2(attached.state, pressureEffect.buildOperations(attached.state, actor, source, [low]));
    expect(events).toContainEqual(expect.objectContaining({ type: "CARD_VALUE_CHANGED", targetCardId: low, valueType: "power", delta: -2000 }));
    expect(resolved.players[enemy].retreat).toContain(low);
    expect(effectiveValueV2(resolved, low, "power")).toBe(resolved.cards[low].power);
  });

  it.each(["absent", "drawn", "lost", "blocked", "empty"])("304.1.l 必须展示红色手牌时在结算点复查，不泄露其他可选手牌 %s", scenario => {
    const s = state(), actor = s.activePlayer, p = s.players[actor];
    p.deck.push(...p.hand.splice(0));
    const source = place(s, actor, "vanguard", "SP01-002", { level: 3 });
    const attached = p.deck.shift()!;
    s.attachments[source] = [attached];
    if (scenario !== "empty") place(s, actor, "hand", "BLUE", { attribute: 3 });
    const red = () => place(s, actor, "hand", "RED", { attribute: 1, level: 3, printedKeywords: ["unique"] });
    if (scenario === "blocked" || scenario === "lost") red();
    if (scenario === "blocked") place(s, actor, "base", "RED");
    const effects = collectTriggeredEffectsV2(s, [{ type: "CARD_ATTACHED", hostCardId: source, cardId: attached }]);
    expect(effects).toHaveLength(1);
    if (scenario === "drawn") red();
    if (scenario === "lost") p.retreat.push(p.hand.pop()!);
    const result = prepareTriggerResolutionV2(s, effects);
    const reveals = result.events.filter(e => e.type === "CARDS_REVEALED");
    if (scenario === "drawn" || scenario === "blocked") {
      expect(reveals).toHaveLength(0);
      expect(result.state.decision?.choices).toContain(p.hand[1]);
      expect(result.state.decision?.choices).not.toContain(p.hand[0]);
      if (scenario === "blocked") {
        expect(result.state.decision?.choices).toEqual([p.hand[1]]);
        const confirmed = answer(result.state, [p.hand[1]]);
        expect(confirmed.state.players[actor].hand).toEqual(p.hand);
        expect(confirmed.events.find(e => e.type === "CARDS_REVEALED")?.cards).toHaveLength(1);
      }
      return;
    }
    expect(result.state.decision).toBeNull();
    expect(reveals.flatMap(e => e.cards.map(c => c.instanceId))).toEqual(p.hand);
    expect(result.state.usage.effectUseKeysThisTurn).toContain(source + ":spider-nemesis-mysterio-illusion");
  });

  it.each([
    { full: true, level: 3, placed: false },
    { full: false, level: 3, placed: true },
    { full: false, level: 2, placed: false },
  ])("SP01-002 神秘客获得结附后展示 Lv$level 红手牌，满场 $full，放置 $placed，仍记录一次", ({ full, level, placed }) => {
    const game = state();
    const actor = game.activePlayer;
    const player = game.players[actor];
    player.deck.push(...player.hand.splice(0));
    const source = place(game, actor, "vanguard", "SP01-002", { level: 3 });
    const host = place(game, actor, "flankLeft", "SP01-009");
    place(game, actor, "flankRight", "OTHER");
    if (full) place(game, actor, "rear", "REAR");
    const red = place(game, actor, "hand", "RED", { level, attribute: 1 });
    if (level !== 3) place(game, actor, "hand", "RED-LV3", { level: 3, attribute: 1 });
    const blue = place(game, actor, "hand", "BLUE", { level: 3, attribute: 2 });
    const attachment = player.deck.shift()!;
    game.attachments[host] = [attachment];
    const rebind = executeAuthoritativeCommandV2(game, {
      actor, commandId: "rebind-to-mysterio", expectedRevision: game.revision,
      command: { type: "ACTIVATE_EFFECT", sourceCardId: host, effectId: "spider-ally-black-panther-rebind" },
    });
    if (!rebind.ok) throw new Error(rebind.message);
    const attached = answer(rebind.state, [attachment, source]);
    const pending = attached.state;
    expect(pending.decision).toMatchObject({ kind: "EFFECT_TARGETS", actor, min: 1, max: full ? 1 : 2 });
    expect(pending.decision!.choices).not.toContain(blue);
    if (full) expect(pending.decision!.choices).toEqual([red]);
    else {
      expect(pending.decision!.choices).toContain("zone:rear");
      const view = projectBattleViewV2(pending, actor, "test");
      expect(view.decisionCards.find(c => c.instanceId === red)?.placementOptions)
        .toEqual(placed ? [[red, "zone:rear"]] : [[red]]);
      expect(submitDecision(pending, placed ? [red] : [red, "zone:rear"])).toMatchObject({ ok: false, code: "INVALID_TARGET" });
    }
    const result = answer(pending, placed ? [red, "zone:rear"] : [red]);
    expect(result.events).toContainEqual({ type: "CARDS_REVEALED", fromHandCardIds: [red], handCounts: pending.players.map(p => p.hand.length), sourceCardId: source, cards: [{ instanceId: red, definitionId: game.cards[red].definitionId }] });
    expect(result.state.decision).toBeNull();
    expect(result.state.players[actor].field.rear).toEqual(placed ? [red] : player.field.rear);
    expect(result.state.players[actor].hand).toEqual(placed ? player.hand.filter(id => id !== red) : player.hand);
    expect(result.state.usage.effectUseKeysThisTurn).toContain(`${source}:spider-nemesis-mysterio-illusion`);
    expect(collectTriggeredEffectsV2(result.state, attached.events)).toHaveLength(0);
  });

  it("304.2.e 唯一冲突须在起动前排除，先撤退同名角色的合法路线仍可选", () => {
    const game = state();
    const actor = game.activePlayer, enemy = actor === 0 ? 1 : 0;
    const source = place(game, actor, "retreat", "SP01-003", { printedKeywords: ["unique"] });
    const duplicate = place(game, actor, "vanguard", "SP01-003", { level: 5 });
    const other = place(game, actor, "rear", "OTHER", { level: 6 });
    for (const zone of ["vanguard", "flankLeft", "rear"] as const) place(game, enemy, zone, zone);
    const activate = () => executeCommandV2(game, { actor, commandId: "phoenix", expectedRevision: game.revision,
      command: { type: "ACTIVATE_EFFECT", sourceCardId: source, effectId: "phoenix-host-return" } });
    expect(activate()).toMatchObject({ ok: false, code: "EFFECT_NOT_AVAILABLE" });
    game.cards[duplicate].level = 6;
    const allowed = activate();
    if (!allowed.ok) throw Error(allowed.message);
    expect(allowed.state.decision?.choices).toContain(duplicate);
    expect(allowed.state.decision?.choices).not.toContain(other);
    const done = answer(allowed.state, [duplicate, "zone:vanguard"]);
    expect(done.state.players[actor].field.vanguard).toEqual([source]);
    expect(done.state.players[actor].retreat).toContain(duplicate);
  });

  it("304.2.e 无法合法放置的手牌应对起动不支付费用也不展示来源", () => {
    const game = state(), actor = game.activePlayer;
    const source = place(game, actor, "hand", "SP01-005", { printedKeywords: ["unique"] });
    place(game, actor, "base", "SP01-005");
    const armor = place(game, actor, "rear", "ARMOR", { name: "装甲" });
    const activated = executeCommandV2(game, { actor, commandId: "armor", expectedRevision: game.revision,
      command: { type: "ACTIVATE_EFFECT", sourceCardId: source, effectId: "endgame-iron-man-arrival" } });
    expect(activated).toMatchObject({ ok: false, code: "EFFECT_NOT_AVAILABLE" });
    expect(game.players[actor].field.rear).toEqual([armor]);
    expect(game.players[actor].hand).toContain(source);
  });

  it("SP01-003 选中的战区角色是费用，落点属于回归角色，不能按费用卡位置误判为仅能去基地", () => {
    const game = state();
    const actor = game.activePlayer;
    const enemy = actor === 0 ? 1 : 0;
    const source = place(game, actor, "retreat", "SP01-003", { level: 6 });
    const cost = place(game, actor, "vanguard", "OWN-LV6", { level: 6 });
    place(game, enemy, "vanguard", "ENEMY-1");
    place(game, enemy, "rear", "ENEMY-2");
    const result = executeCommandV2(game, {
      actor, commandId: "phoenix-placement", expectedRevision: game.revision,
      command: { type: "ACTIVATE_EFFECT", sourceCardId: source, effectId: "phoenix-host-return" },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const view = projectBattleViewV2(result.state, actor, "test");
    expect(view.decisionCards.find(card => card.instanceId === cost)?.destinationChoices)
      .toEqual(["zone:flankLeft", "zone:flankRight", "zone:rear", "zone:base", "zone:vanguard"]);
    expect(projectBattleViewV2(result.state, enemy, "test").decisionCards).toEqual([]);
    expect(projectObserverBattleViewV2(result.state, "public", "test").decisionCards).toEqual([]);
    const answered = executeCommandV2(result.state, {
      actor, commandId: "phoenix-confirm", expectedRevision: result.state.revision,
      command: { type: "ANSWER_DECISION", decisionId: view.pendingDecision!.id, cardIds: [cost, "zone:rear"] },
    });
    expect(answered.ok).toBe(true);
    if (answered.ok) expect(answered.state.players[actor].field.rear).toContain(source);
  });

  it("「凤凰宿主」从撤退区回归后完成敌方 Lv6 撤退、手牌回底，并禁止自身作为本回合号召素材", () => {
    const game = state();
    const actor = game.activePlayer;
    const enemy = (actor === 0 ? 1 : 0) as PlayerIndex;
    const source = place(game, actor, "retreat", "SP01-003", { level: 6 });
    const ownLv6 = place(game, actor, "vanguard", "OWN-LV6", { level: 6 });
    const enemyLv6 = place(game, enemy, "vanguard", "ENEMY-LV6", { level: 6 });
    place(game, enemy, "rear", "ENEMY-OTHER", { level: 2 });
    const hand = place(game, actor, "hand", "HAND-TO-BOTTOM", { level: 1 });
    const returnEffect = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "phoenix-host-return")!;
    expect(returnEffect.canActivate?.(game, actor, source)).toBe(true);
    const returned = applyAtomicOperationsV2(game, returnEffect.buildOperations(game, actor, source, [ownLv6, "zone:rear"]));
    expect(returned.state.players[actor].retreat).toContain(ownLv6);
    expect(returned.state.players[actor].field.rear).toContain(source);
    expect(returned.events).toContainEqual(expect.objectContaining({ type: "CARD_PLACED_FIELD_BY_EFFECT", cardId: source, fromZone: "retreat" }));

    const arrival = collectTriggeredEffectsV2(returned.state, returned.events).find((item) => item.effectId === "phoenix-host-arrival")!;
    expect(arrival.targeting?.choices).toEqual(expect.arrayContaining([enemyLv6, hand]));
    const arrivalEffect = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "phoenix-host-arrival")!;
    const resolved = applyAtomicOperationsV2(returned.state, arrivalEffect.buildOperations(returned.state, actor, source, [enemyLv6, hand])).state;
    expect(resolved.players[enemy].retreat).toContain(enemyLv6);
    expect(resolved.players[actor].deck.at(-1)).toBe(hand);
    expect(resolved.usage.summonPaymentBlockedCardIds).toContain(source);

    const highSummon = place(resolved, actor, "hand", "HIGH-SUMMON", { level: 6 });
    const rejected = executeCommandV2(resolved, { actor, commandId: "blocked-summon-material", expectedRevision: resolved.revision, command: { type: "SUMMON_CHARACTER", cardId: highSummon, destination: "vanguard" } });
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) expect(rejected.code).toBe("COST_MISMATCH");
  });

  it("「顶级刺客」艾丽卡响应敌方低级人类入场；存在夜魔侠时在自身入场后裁剪敌人", () => {
    const game = state();
    const actor = game.activePlayer;
    const enemy = (actor === 0 ? 1 : 0) as PlayerIndex;
    const source = place(game, actor, "hand", "SP01-004");
    place(game, actor, "base", "DAREDEVIL", { name: "「无畏守护」夜魔侠" });
    const enemyRole = place(game, enemy, "vanguard", "ENEMY-HUMAN", { level: 3, features: ["人类"] });
    const event = { type: "CHARACTER_PLACED" as const, actor: enemy, cardId: enemyRole, destination: "vanguard" as const, placementKind: "summon" as const };
    const trigger = collectTriggeredEffectsV2(game, [event])[0];
    expect(trigger.optional).toBe(true);
    const effect = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "top-assassin-elektra-arrival")!;
    const resolved = applyAtomicOperationsV2(game, effect.buildOperations(game, actor, source, ["zone:rear"], { triggerEvent: event })).state;
    expect(resolved.players[actor].field.rear).toContain(source);
    expect(resolved.players[enemy].void).toContain(enemyRole);
  });

  it("艾丽卡因效果从场上撤退时，为我方场上角色提供本回合 R+1", () => {
    const game = state();
    const actor = game.activePlayer;
    const source = place(game, actor, "retreat", "SP01-004");
    const target = place(game, actor, "base", "TARGET", { range: 2 });
    const event = { type: "CARDS_RETREATED" as const, cardIds: [source], reason: "effect" as const, fromFieldCardIds: [source] };
    const trigger = collectTriggeredEffectsV2(game, [event])[0];
    expect(trigger.targeting?.choices).toContain(target);
    const effect = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "top-assassin-elektra-legacy")!;
    const resolved = applyAtomicOperationsV2(game, effect.buildOperations(game, actor, source, [target])).state;
    expect(effectiveValueV2(resolved, target, "range")).toBe(3);
  });

  it("301.46.b 所有装甲为零时不能起动 SP01-005，盖卡也不能拿来满足名称条件", () => {
    const game = state(), actor = game.activePlayer;
    const source = place(game, actor, "hand", "SP01-005");
    place(game, actor, "covered", "COVERED", { name: "装甲" });
    const effect = PROMO_EFFECT_DEFINITIONS_SP01_V2.find(d => d.effectId === "endgame-iron-man-arrival")!;
    expect(effect.canActivate?.(game, actor, source)).toBe(false);
    expect(effect.buildOperations(game, actor, source, ["zone:rear"])).toEqual([]);
    const host = place(game, actor, "vanguard", "HOST");
    const attached = game.players[actor].deck.shift()!;
    game.cards[attached].name = "反浩克装甲";
    game.attachments[host] = [attached];
    expect(effect.canActivate?.(game, actor, source)).toBe(true);
    const resolved = applyAtomicOperationsV2(game, effect.buildOperations(game, actor, source, ["zone:rear"]));
    expect(resolved.state.players[actor].retreat).toContain(attached);
    expect(resolved.state.players[actor].field.rear).toEqual([source]);
  });

  it("「终局之战」撤退全部装甲后应对入场，并按撤退区装甲角色数实时增加战力", () => {
    const game = state();
    const actor = game.activePlayer;
    const source = place(game, actor, "hand", "SP01-005", { power: 500 });
    const armorA = place(game, actor, "vanguard", "ARMOR-A", { name: "MK50装甲", power: 2000 });
    const armorB = place(game, actor, "base", "ARMOR-B", { name: "反浩克装甲", power: 2000 });
    const effect = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "endgame-iron-man-arrival")!;
    const resolved = applyAtomicOperationsV2(game, effect.buildOperations(game, actor, source, ["zone:rear"])).state;
    expect(resolved.players[actor].retreat).toEqual(expect.arrayContaining([armorA, armorB]));
    expect(resolved.players[actor].field.rear).toContain(source);
    expect(effectiveValueV2(resolved, source, "power")).toBe(2500);
  });

  it("「蜘蛛宿敌」红魔按自身与另一张场上卡的 Lv 合计裁剪敌方对应角色", () => {
    const game = state();
    const actor = game.activePlayer;
    const enemy = (actor === 0 ? 1 : 0) as PlayerIndex;
    const source = place(game, actor, "vanguard", "SP01-006", { level: 2 });
    const other = place(game, actor, "base", "OTHER", { level: 1 });
    const target = place(game, enemy, "vanguard", "TARGET-LV3", { level: 3 });
    const effect = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "spider-nemesis-red-goblin")!;
    expect(effect.canActivate?.(game, actor, source)).toBe(true);
    expect(effect.validateTargets?.(game, actor, source, [other, target])).toBeNull();
    const resolved = applyAtomicOperationsV2(game, effect.buildOperations(game, actor, source, [other, target])).state;
    expect(resolved.players[actor].void).toEqual(expect.arrayContaining([source, other]));
    expect(resolved.players[enemy].void).toContain(target);
  });

  it("「蜘蛛伴侣」花网结附时授予【强袭】和蛛网 R+1；起动后加战力并撤退自身", () => {
    const game = state();
    const actor = game.activePlayer;
    const host = place(game, actor, "vanguard", "WEB-HOST", { range: 1, power: 3000, features: ["蛛网"] });
    const source = place(game, actor, "hand", "SP01-007");
    game.players[actor].hand = game.players[actor].hand.filter((id) => id !== source);
    game.attachments[host] = [source];
    expect(hasKeywordV2(game, host, "assault")).toBe(true);
    expect(effectiveValueV2(game, host, "range")).toBe(2);
    const effect = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "spider-companion-flower-web-boost")!;
    const resolved = applyAtomicOperationsV2(game, effect.buildOperations(game, actor, source, [host])).state;
    expect(resolved.players[actor].retreat).toContain(source);
    expect(effectiveValueV2(resolved, host, "power")).toBe(5000);
    expect(hasKeywordV2(resolved, host, "assault")).toBe(false);
    expect(effectiveValueV2(resolved, host, "range")).toBe(1);
  });

  it("「蜘蛛伴侣」西尔弗在己方人类从场上撤退时，支付基地卡后抽牌并记录回合一次", () => {
    const game = state();
    const actor = game.activePlayer;
    const source = place(game, actor, "base", "SP01-008");
    const human = place(game, actor, "retreat", "HUMAN", { features: ["人类"] });
    const baseCost = place(game, actor, "covered", "BASE-COST");
    const handBefore = game.players[actor].hand.length;
    const event = { type: "CARDS_RETREATED" as const, cardIds: [human], reason: "effect" as const, fromFieldCardIds: [human] };
    const trigger = collectTriggeredEffectsV2(game, [event])[0];
    expect(trigger.optional).toBe(true);
    const effect = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "spider-companion-silver-sable-draw")!;
    const resolved = applyAtomicOperationsV2(game, effect.buildOperations(game, actor, source, [baseCost])).state;
    expect(resolved.players[actor].retreat).toContain(baseCost);
    expect(resolved.players[actor].hand).toHaveLength(handBefore + 1);
    expect(resolved.usage.effectUseKeysThisTurn).toContain(`${source}:spider-companion-silver-sable-draw`);
  });

  it("「蜘蛛战友」黑豹只在自身效果把结附卡移到此卡时舍弃敌方卡组顶 2 张", () => {
    const game = state();
    const actor = game.activePlayer;
    const enemy = (actor === 0 ? 1 : 0) as PlayerIndex;
    const source = place(game, actor, "vanguard", "SP01-009");
    const oldHost = place(game, actor, "rear", "OLD-HOST");
    const attached = place(game, actor, "hand", "ATTACHED");
    game.players[actor].hand = game.players[actor].hand.filter((id) => id !== attached);
    game.attachments[oldHost] = [attached];
    const effect = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "spider-ally-black-panther-rebind")!;
    expect(effect.validateTargets?.(game, actor, source, [attached, source])).toBeNull();
    const moved = applyAtomicOperationsV2(game, effect.buildOperations(game, actor, source, [attached, source]));
    expect(moved.state.attachments[source]).toContain(attached);
    const trigger = collectTriggeredEffectsV2(moved.state, moved.events).find((item) => item.effectId === "spider-ally-black-panther-mill")!;
    expect(trigger).toBeTruthy();
    const deckBefore = moved.state.players[enemy].deck.length;
    const resolved = applyAtomicOperationsV2(moved.state, trigger.operations).state;
    expect(resolved.players[enemy].deck).toHaveLength(deckBefore - 2);
    expect(resolved.players[enemy].retreat).toHaveLength(2);
    expect(collectTriggeredEffectsV2(moved.state, [{ type: "CARD_ATTACHED", cardId: attached, hostCardId: source }])).toHaveLength(0);
    expect(collectTriggeredEffectsV2(moved.state, [{ type: "CARD_ATTACHED", cardId: attached, hostCardId: oldHost, sourceCardId: source }])).toHaveLength(0);
  });

  it.each([
    ["SP01-009-MR", 1], ["SP01-009-SR", 1],
    ["SP01-009-MR", 2], ["SP01-009-SR", 2],
  ] as const)("%s 起动转移结附，敌方牌库仅剩 %i 张时尽可能舍弃并判负", (printId, count) => {
    const catalog = JSON.parse(readFileSync(new URL("../../../../../public/cards.json", import.meta.url), "utf8")) as CardDatabase;
    const print = catalog.cards.find(card => card.id === printId)!;
    expect(print).toMatchObject({ card_no: "SP01-009", abilityKinds: "ACTI,TRIG" });
    const input = fixtureInput();
    input.cardDefinitions = [...input.cardDefinitions, print];
    for (const player of input.players) player.mainDeck[0] = printId;
    const game = createGameV2(input);
    const actor = game.activePlayer;
    const enemy = actor === 0 ? 1 : 0;
    game.status = "playing";
    game.flow = { kind: "ACTION", actor };
    game.decision = null;
    const player = game.players[actor];
    const source = [...player.deck, ...player.hand].find(id => game.cards[id].definitionId === printId)!;
    player.hand = player.hand.filter(id => id !== source);
    player.deck = player.deck.filter(id => id !== source);
    player.field.vanguard.push(source);
    const oldHost = place(game, actor, "base", "OLD-HOST");
    const attached = player.hand.shift()!;
    game.attachments[oldHost] = [attached];
    const opponent = game.players[enemy];
    opponent.retreat.push(...opponent.deck.splice(count));
    const remaining = [...opponent.deck];

    const requested = executeAuthoritativeCommandV2(game, {
      actor, commandId: "rebind", expectedRevision: game.revision,
      command: { type: "ACTIVATE_EFFECT", sourceCardId: source, effectId: "spider-ally-black-panther-rebind" },
    });
    if (!requested.ok) throw new Error(requested.message);
    expect(requested.state.decision).toMatchObject({ actor, kind: "EFFECT_TARGETS" });
    expect(requested.state.players[enemy].deck).toEqual(remaining);
    const result = executeAuthoritativeCommandV2(requested.state, {
      actor, commandId: "attach", expectedRevision: requested.state.revision,
      command: { type: "ANSWER_DECISION", decisionId: requested.state.decision!.id, cardIds: [attached, source] },
    });
    if (!result.ok) throw new Error(result.message);
    expect(result.state.attachments[source]).toEqual([attached]);
    expect(result.events.filter(event => ["CARD_ATTACHED", "EFFECT_PRESENTED", "CARDS_DISCARDED", "GAME_WON"].includes(event.type))).toMatchObject([
      { type: "EFFECT_PRESENTED", definitionId: printId, effectId: "spider-ally-black-panther-rebind" },
      { type: "CARD_ATTACHED", cardId: attached, hostCardId: source, sourceCardId: source },
      { type: "EFFECT_PRESENTED", definitionId: printId, effectId: "spider-ally-black-panther-mill" },
      { type: "CARDS_DISCARDED", cardIds: remaining },
      { type: "GAME_WON", winner: actor, reason: "deck_empty" },
    ]);
    expect(result.state.players[enemy].deck).toEqual([]);
    expect(result.state.players[enemy].retreat).toEqual([...opponent.retreat, ...remaining]);
    expect(result.state).toMatchObject({ status: "finished", flow: { kind: "FINISHED" }, winner: actor, decision: null });
  });

  it("「杀意解放」按敌方战区角色数舍弃等量手牌，并同步获得 Lv、R、战力增幅", () => {
    const game = state();
    const actor = game.activePlayer;
    const enemy = (actor === 0 ? 1 : 0) as PlayerIndex;
    const source = place(game, actor, "vanguard", "SP01-011", { level: 3, range: 1, power: 9000 });
    const handA = game.players[actor].hand[0];
    const handB = game.players[actor].hand[1];
    place(game, enemy, "vanguard", "ENEMY-A");
    place(game, enemy, "rear", "ENEMY-B");
    const effect = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "killing-intent-hulk")!;
    const resolved = applyAtomicOperationsV2(game, effect.buildOperations(game, actor, source, [handA, handB])).state;
    expect(resolved.players[actor].retreat).toEqual(expect.arrayContaining([handA, handB]));
    expect(effectiveValueV2(resolved, source, "level")).toBe(5);
    expect(effectiveValueV2(resolved, source, "range")).toBe(3);
    expect(effectiveValueV2(resolved, source, "power")).toBe(11000);
    const stale = applyAtomicOperationsV2(game, [{ kind: "DISCARD", cardIds: [handA] }]).state;
    const failed = applyAtomicOperationsV2(stale, effect.buildOperations(game, actor, source, [handA, handB]), source);
    expect(failed.state.modifiers).toEqual(stale.modifiers);
    expect(failed.state.players[actor].hand).toContain(handB);
    expect(failed.state.usage.effectUseKeysThisTurn).toEqual(stale.usage.effectUseKeysThisTurn);
  });

  it("敌方战区为 0 张时，「杀意解放」无需打开空选择弹框即可完成", () => {
    const game = state();
    const actor = game.activePlayer;
    const source = place(game, actor, "vanguard", "SP01-011", { level: 3 });
    const resolved = executeCommandV2(game, { actor, commandId: "zero-killing-intent", expectedRevision: game.revision, command: { type: "ACTIVATE_EFFECT", sourceCardId: source, effectId: "killing-intent-hulk" } });
    expect(resolved.ok).toBe(true);
    if (resolved.ok) {
      expect(resolved.state.decision).toBeNull();
      expect(resolved.state.usage.effectUseKeysThisTurn).toContain(`${source}:killing-intent-hulk`);
    }
  });

  it("「蜘蛛战友」秘客先撤退己方人类；结算后我方较少时裁剪敌方 Lv3 以下角色", () => {
    const game = state();
    const actor = game.activePlayer;
    const enemy = (actor === 0 ? 1 : 0) as PlayerIndex;
    const source = place(game, actor, "vanguard", "SP01-012");
    const cost = place(game, actor, "rear", "HUMAN-COST", { features: ["人类"] });
    const target = place(game, enemy, "vanguard", "ENEMY-LV3", { level: 3 });
    place(game, enemy, "rear", "ENEMY-OTHER", { level: 4 });
    const effect = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "spider-ally-magik")!;
    expect(effect.validateTargets?.(game, actor, source, [cost, target])).toBeNull();
    const resolved = applyAtomicOperationsV2(game, effect.buildOperations(game, actor, source, [cost, target])).state;
    expect(resolved.players[actor].retreat).toContain(cost);
    expect(resolved.players[enemy].void).toContain(target);
  });

  it("SP01-016 只在基地增加时获得射程，敌方空场也结算，等量换位不重复触发", () => {
    const s = state();
    const actor = s.activePlayer;
    const source = place(s, actor, "vanguard", "SP01-016", { range: 1 });
    const cardId = place(s, actor, "base", "ALLY");
    const increases: GameEventV2[] = [
      { type: "BASE_DEPLOYED", actor, cardId, drawnCount: 1 },
      { type: "CHARACTER_SUMMONED", actor, cardId, destination: "base", paymentCardIds: [], summonKind: "action" },
      { type: "BATTLE_BASE_MOVED", actor, cardId, from: "rear", destination: "base" },
      { type: "CARD_DETACHED", cardId, destination: "base" },
    ];
    for (const event of increases) {
      const triggers = collectTriggeredEffectsV2(s, [event]);
      expect(triggers).toHaveLength(1);
      const after = prepareTriggerResolutionV2(s, triggers).state;
      expect(after.decision).toBeNull();
      expect(effectiveValueV2(after, source, "range")).toBe(2);
    }
    expect(collectTriggeredEffectsV2(s, [{ type: "BATTLE_BASE_MOVED", actor, cardId, from: "rear", destination: "base", swap: true }])).toHaveLength(0);
  });

  it("「蜘蛛战友」卢克·凯奇在己方基地增加时，本回合自身 R+1 且敌方角色战力 -500", () => {
    const game = state();
    const actor = game.activePlayer;
    const enemy = (actor === 0 ? 1 : 0) as PlayerIndex;
    const source = place(game, actor, "vanguard", "SP01-016", { range: 1 });
    const target = place(game, enemy, "base", "ENEMY", { power: 3000 });
    const event = { type: "CARDS_PLACED_IN_BASE" as const, actor, cardIds: ["x"], face: "down" as const };
    const trigger = collectTriggeredEffectsV2(game, [event])[0];
    expect(trigger.targeting?.choices).toContain(target);
    const effect = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "spider-ally-luke-cage")!;
    const resolved = applyAtomicOperationsV2(game, effect.buildOperations(game, actor, source, [target])).state;
    expect(effectiveValueV2(resolved, source, "range")).toBe(2);
    expect(effectiveValueV2(resolved, target, "power")).toBe(2500);
  });

  it("「蜘蛛宿敌」猎人克莱文仅在战斗阶段按敌方战区有效能力总数增加战力", () => {
    const game = state();
    const actor = game.activePlayer;
    const enemy = (actor === 0 ? 1 : 0) as PlayerIndex;
    const source = place(game, actor, "vanguard", "SP01-018", { power: 2000 });
    place(game, enemy, "vanguard", "ENEMY-A", { printedKeywords: ["unique", "intercept"] });
    place(game, enemy, "rear", "ENEMY-B", { printedKeywords: ["combo"] });
    expect(effectiveValueV2(game, source, "power")).toBe(2000);
    game.flow = { kind: "BATTLE_ADJUST", actor };
    expect(effectiveValueV2(game, source, "power")).toBe(5000);
  });

  it("「蜘蛛战友」杰西卡使用可回放随机状态展示敌方手牌，再盖放同 Lv 撤退区角色", () => {
    const game = state();
    const actor = game.activePlayer;
    const enemy = (actor === 0 ? 1 : 0) as PlayerIndex;
    for (const id of game.players[enemy].hand) game.cards[id].level = 2;
    const target = place(game, actor, "retreat", "MATCH-LV2", { level: 2, features: ["蛛网"] });
    const source = place(game, actor, "vanguard", "SP01-010");
    const effect = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "spider-ally-jessica-random-reveal")!;
    const cursorBefore = game.randomState.cursor;
    const revealed = applyAtomicOperationsV2(game, effect.buildOperations(game, actor, source, []));
    expect(revealed.state.randomState.cursor).toBe(cursorBefore + 1);
    const revealEvent = revealed.events.find((event) => event.type === "CARDS_REVEALED");
    expect(revealEvent?.type === "CARDS_REVEALED" ? revealEvent.cards : []).toHaveLength(1);
    const followup = collectTriggeredEffectsV2(revealed.state, revealed.events).find((item) => item.effectId === "spider-ally-jessica-cover")!;
    expect(followup.targeting?.choices).toContain(target);
    const cover = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "spider-ally-jessica-cover")!;
    const resolved = applyAtomicOperationsV2(revealed.state, cover.buildOperations(revealed.state, actor, source, [target])).state;
    expect(resolved.players[actor].baseCovered).toContain(target);
  });

  it("「蜘蛛战友」托尼只抵消已有战力减少，不会把减益反转成加成", () => {
    const game = state();
    const actor = game.activePlayer;
    const source = place(game, actor, "rear", "SP01-013");
    place(game, actor, "base", "LV6", { level: 6 });
    const target = place(game, actor, "vanguard", "TARGET", { power: 4000 });
    game.modifiers.push({ id: "debuff", sourceCardId: source, targetCardId: target, type: "power", value: -2000, duration: "turn" });
    expect(effectiveValueV2(game, target, "power")).toBe(2500);
    game.modifiers[0].value = -300;
    expect(effectiveValueV2(game, target, "power")).toBe(4000);
  });

  it("「暗影救援」蜘蛛女孩仅在作为结附卡跟随宿主撤退时触发基地救援", () => {
    const game = state();
    const actor = game.activePlayer;
    const host = place(game, actor, "vanguard", "HOST");
    const source = place(game, actor, "hand", "SP01-014", { level: 6, features: ["蛛网"] });
    game.players[actor].hand = game.players[actor].hand.filter((id) => id !== source);
    game.attachments[host] = [source];
    const rescued = place(game, actor, "retreat", "WEB-LV3", { level: 3, features: ["蛛网"] });
    const retreated = applyAtomicOperationsV2(game, [{ kind: "RETREAT", cardIds: [host] }]);
    const retreatEvent = retreated.events.find((event) => event.type === "CARDS_RETREATED");
    expect(retreatEvent?.type === "CARDS_RETREATED" ? retreatEvent.followedAttachmentCardIds : []).toContain(source);
    const candidate = collectTriggeredEffectsV2(retreated.state, retreated.events).find((item) => item.effectId === "shadow-rescue-follow-retreat")!;
    expect(candidate.targeting?.choices).toContain(rescued);
    const effect = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "shadow-rescue-follow-retreat")!;
    const resolved = applyAtomicOperationsV2(retreated.state, effect.buildOperations(retreated.state, actor, source, [rescued])).state;
    expect(resolved.players[actor].baseCards).toContain(rescued);
  });

  it("「暗影救援」手牌起动先舍弃自身，再把基地盖卡移回手牌", () => {
    const game = state();
    const actor = game.activePlayer;
    const source = place(game, actor, "hand", "SP01-014");
    const covered = place(game, actor, "covered", "COVERED");
    const effect = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "shadow-rescue-covered-return")!;
    const resolved = applyAtomicOperationsV2(game, effect.buildOperations(game, actor, source, [covered])).state;
    expect(resolved.players[actor].retreat).toContain(source);
    expect(resolved.players[actor].hand).toContain(covered);
  });

  it("「命运牵引」仅在结附宿主攻击时裁剪双方各 1 张，按结算时牌库顶进入虚空", () => {
    const game = state();
    const actor = game.activePlayer;
    const enemy = (actor === 0 ? 1 : 0) as PlayerIndex;
    const host = place(game, actor, "vanguard", "HOST");
    const source = place(game, actor, "hand", "SP01-015", { features: ["蛛网"] });
    game.players[actor].hand = game.players[actor].hand.filter((id) => id !== source);
    game.attachments[host] = [source];
    const attack = { type: "ATTACK_DECLARED" as const, actor, attackerId: host, target: { kind: "breach" as const, zone: "vanguard" as const } };
    const other = place(game, actor, "rear", "OTHER");
    expect(collectTriggeredEffectsV2(game, [{ ...attack, attackerId: other }])).toHaveLength(0);
    const attackTrigger = collectTriggeredEffectsV2(game, [attack]).find((item) => item.effectId === "destiny-pull-attack-mill")!;
    expect(attackTrigger.optional).toBe(true);
    const before = applyAtomicOperationsV2(game, [{ kind: "DRAW", actor, count: 1 }, { kind: "DRAW", actor: enemy, count: 1 }]).state;
    const resolved = applyAtomicOperationsV2(before, attackTrigger.operations);
    expect(resolved.events).toEqual([actor, enemy].map((seat) => ({
      type: "CARDS_BANISHED", sourceCardId: source, cardIds: before.players[seat].deck.slice(0, 1),
    })));
    for (const seat of [actor, enemy]) {
      expect(resolved.state.players[seat].void).toEqual(before.players[seat].deck.slice(0, 1));
      expect(resolved.state.players[seat].deck).toEqual(before.players[seat].deck.slice(1));
      expect(resolved.state.players[seat].retreat).toEqual(before.players[seat].retreat);
    }
  });

  it("「命运牵引」仅由蛛网效果放置时双方各裁剪 3 张", () => {
    const game = state();
    const actor = game.activePlayer;
    const enemy = actor === 0 ? 1 : 0;
    const source = place(game, actor, "hand", "SP01-015", { features: ["蛛网"] });
    const cause = place(game, actor, "base", "WEB-CAUSE", { features: ["蛛网"] });
    const other = place(game, actor, "base", "OTHER");
    const nonWeb = applyAtomicOperationsV2(game, [{ kind: "PLACE_FIELD", cardId: source, destination: "vanguard", sourceCardId: other }]);
    expect(collectTriggeredEffectsV2(nonWeb.state, nonWeb.events)).toHaveLength(0);
    const placed = applyAtomicOperationsV2(game, [{ kind: "PLACE_FIELD", cardId: source, destination: "vanguard", sourceCardId: cause }]);
    const trigger = collectTriggeredEffectsV2(placed.state, placed.events).find((item) => item.effectId === "destiny-pull-web-placement-mill")!;
    expect(trigger.optional).toBe(true);
    const before = placed.state;
    const resolved = applyAtomicOperationsV2(before, trigger.operations);
    expect(resolved.events).toEqual([actor, enemy].map((seat) => ({
      type: "CARDS_BANISHED", sourceCardId: source, cardIds: before.players[seat].deck.slice(0, 3),
    })));
    expect(resolved.events.some((event) => event.type === "CARDS_DISCARDED")).toBe(false);
    for (const seat of [actor, enemy]) {
      expect(resolved.state.players[seat].void).toEqual(before.players[seat].deck.slice(0, 3));
      expect(resolved.state.players[seat].deck).toEqual(before.players[seat].deck.slice(3));
      expect(resolved.state.players[seat].retreat).toEqual(before.players[seat].retreat);
    }
  });

  it.each([1, 3])("「命运牵引」先裁剪我方仅余的 %i 张，牌库耗尽后对局结束", (remaining) => {
    const game = state();
    const actor = game.activePlayer;
    const enemy = actor === 0 ? 1 : 0;
    const source = place(game, actor, "vanguard", "SP01-015");
    game.players[actor].hand.push(...game.players[actor].deck.splice(remaining));
    const effect = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "destiny-pull-web-placement-mill")!;
    const resolved = applyAtomicOperationsV2(game, effect.buildOperations(game, actor, source, []));
    expect(resolved.events).toEqual([
      { type: "CARDS_BANISHED", cardIds: game.players[actor].deck, sourceCardId: source },
      { type: "GAME_WON", reason: "deck_empty", winner: enemy },
    ]);
    expect(resolved.state.players[actor].void).toEqual(game.players[actor].deck);
    expect(resolved.state.players[enemy].deck).toEqual(game.players[enemy].deck);
  });

  it("「蜘蛛伴侣」银貂支付两张侧翼角色后，撤退敌方侧翼或后卫 Lv5 以下角色", () => {
    const game = state();
    const actor = game.activePlayer;
    const enemy = (actor === 0 ? 1 : 0) as PlayerIndex;
    const source = place(game, actor, "flankLeft", "SP01-019");
    const partner = place(game, actor, "flankRight", "PARTNER", { range: 2 });
    const target = place(game, enemy, "rear", "TARGET", { level: 5 });
    const effect = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "spider-companion-silver-sable-flank")!;
    expect(effect.canActivate?.(game, actor, source)).toBe(true);
    expect(effect.validateTargets?.(game, actor, source, [partner, target])).toBeNull();
    const resolved = applyAtomicOperationsV2(game, effect.buildOperations(game, actor, source, [partner, target])).state;
    expect(resolved.players[actor].retreat).toEqual(expect.arrayContaining([source, partner]));
    expect(resolved.players[enemy].retreat).toContain(target);
  });

  it("「蜘蛛宿敌」狼蛛先盖伏合法敌方基地人类，再盖伏自身", () => {
    const game = state();
    const actor = game.activePlayer;
    const enemy = (actor === 0 ? 1 : 0) as PlayerIndex;
    const source = place(game, actor, "base", "SP01-020", { level: 2 });
    const target = place(game, enemy, "base", "HUMAN", { level: 2, features: ["人类"] });
    const effect = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "spider-nemesis-tarantula-cover")!;
    const resolved = applyAtomicOperationsV2(game, effect.buildOperations(game, actor, source, [target])).state;
    expect(resolved.players[enemy].baseCovered).toContain(target);
    expect(resolved.players[actor].baseCovered).toContain(source);
  });

  it("「命运之网」在蛛网角色进场时结附手牌，并在被己方效果裁剪后回到基地", () => {
    const game = state();
    const actor = game.activePlayer;
    const source = place(game, actor, "base", "SP01-021", { features: ["蛛网"] });
    const placed = place(game, actor, "vanguard", "WEB-PLACED", { features: ["蛛网"] });
    const attachment = place(game, actor, "hand", "WEB-HAND", { features: ["蛛网"] });
    const placementEvent = { type: "CHARACTER_PLACED" as const, actor, cardId: placed, destination: "vanguard" as const, placementKind: "effect" as const };
    const attachCandidate = collectTriggeredEffectsV2(game, [placementEvent]).find((item) => item.effectId === "web-of-destiny-attach")!;
    expect(attachCandidate.optional).toBe(true);
    const attachEffect = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "web-of-destiny-attach")!;
    const attached = applyAtomicOperationsV2(game, attachEffect.buildOperations(game, actor, source, [attachment, placed])).state;
    expect(attached.attachments[placed]).toContain(attachment);

    const banished = applyAtomicOperationsV2(attached, [{ kind: "BANISH", cardIds: [source], sourceCardId: placed }]);
    const returnCandidate = collectTriggeredEffectsV2(banished.state, banished.events).find((item) => item.effectId === "web-of-destiny-return")!;
    expect(returnCandidate).toBeTruthy();
    const returnEffect = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "web-of-destiny-return")!;
    const returned = applyAtomicOperationsV2(banished.state, returnEffect.buildOperations(banished.state, actor, source, [])).state;
    expect(returned.players[actor].baseCards).toContain(source);
  });

  it("「瞬击魅影」结附时授予宿主连击；蛛网角色攻击获胜后可从手牌互换进场", () => {
    const game = state();
    const actor = game.activePlayer;
    const host = place(game, actor, "vanguard", "WEB-HOST", { features: ["蛛网"] });
    const attachedSource = place(game, actor, "hand", "SP01-022");
    const attached = applyAtomicOperationsV2(game, [{ kind: "ATTACH", cardId: attachedSource, hostCardId: host }]);
    const attachTrigger = collectTriggeredEffectsV2(attached.state, attached.events).find((item) => item.effectId === "phantom-strike-attach-combo")!;
    const comboState = applyAtomicOperationsV2(attached.state, attachTrigger.operations).state;
    expect(hasKeywordV2(comboState, host, "combo")).toBe(true);

    const swapGame = state();
    const swapActor = swapGame.activePlayer;
    const attacker = place(swapGame, swapActor, "vanguard", "WEB-ATTACKER", { features: ["蛛网"] });
    const source = place(swapGame, swapActor, "hand", "SP01-022");
    const battleEvent = { type: "CHARACTER_BATTLE_RESOLVED" as const, attackerId: attacker, targetId: "target", winnerCardId: attacker, defeatedCardIds: ["target"], tied: false };
    const swapCandidate = collectTriggeredEffectsV2(swapGame, [battleEvent]).find((item) => item.effectId === "phantom-strike-victory-swap")!;
    const swapped = applyAtomicOperationsV2(swapGame, swapCandidate.operations).state;
    expect(swapped.players[swapActor].field.vanguard).toEqual([source]);
    expect(swapped.players[swapActor].hand).toContain(attacker);
    expect(hasKeywordV2(swapped, source, "combo")).toBe(true);
  });

  it("「蜘蛛宿敌」毒液结附纳尔时撤退宿主，并可裁剪低等级人类获得其战力", () => {
    const game = state();
    const actor = game.activePlayer;
    const host = place(game, actor, "vanguard", "KNNULL", { name: "纳尔" });
    const attachedSource = place(game, actor, "hand", "SP01-023");
    const attached = applyAtomicOperationsV2(game, [{ kind: "ATTACH", cardId: attachedSource, hostCardId: host }]);
    const retreatTrigger = collectTriggeredEffectsV2(attached.state, attached.events).find((item) => item.effectId === "spider-nemesis-venom-knull")!;
    const retreated = applyAtomicOperationsV2(attached.state, retreatTrigger.operations).state;
    expect(retreated.players[actor].retreat).toEqual(expect.arrayContaining([host, attachedSource]));

    const boostGame = state();
    const boostActor = boostGame.activePlayer;
    const source = place(boostGame, boostActor, "vanguard", "SP01-023", { power: 9000 });
    const cost = place(boostGame, boostActor, "rear", "HUMAN", { level: 3, power: 2500, features: ["人类"] });
    const boost = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "spider-nemesis-venom-boost")!;
    const boosted = applyAtomicOperationsV2(boostGame, boost.buildOperations(boostGame, boostActor, source, [cost])).state;
    expect(boosted.players[boostActor].void).toContain(cost);
    expect(effectiveValueV2(boosted, source, "power")).toBe(11500);
  });

  it("「驾驶机甲」令机械宿主战力 -1000，跟随撤退后可回场并结附撤退区机械", () => {
    const game = state();
    const actor = game.activePlayer;
    const host = place(game, actor, "vanguard", "MACHINE-HOST", { power: 4000, features: ["机械"] });
    const source = place(game, actor, "hand", "SP01-024");
    game.players[actor].hand = game.players[actor].hand.filter((id) => id !== source);
    game.attachments[host] = [source];
    expect(effectiveValueV2(game, host, "power")).toBe(3000);
    const machine = place(game, actor, "retreat", "MACHINE", { features: ["机械"] });
    const retreated = applyAtomicOperationsV2(game, [{ kind: "RETREAT", cardIds: [host] }]);
    const candidate = collectTriggeredEffectsV2(retreated.state, retreated.events).find((item) => item.effectId === "mecha-pilot-penny-return");
    expect(candidate).toBeDefined();
    const effect = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "mecha-pilot-penny-return")!;
    const placed = applyAtomicOperationsV2(retreated.state, effect.buildOperations(retreated.state, actor, source, ["zone:rear"]));
    const next = collectTriggeredEffectsV2(placed.state, placed.events).find(item => item.effectId === "mecha-pilot-penny-attach")!;
    expect(next.targeting?.choices).toEqual(expect.arrayContaining([host, machine]));
    const attach = PROMO_EFFECT_DEFINITIONS_SP01_V2.find(item => item.effectId === next.effectId)!;
    const resolved = applyAtomicOperationsV2(placed.state, attach.buildOperations(placed.state, actor, source, [machine])).state;
    expect(resolved.players[actor].field.rear).toEqual([source]);
    expect(resolved.attachments[source]).toContain(machine);
  });

  it("「枪火谈判」在宿主攻击时裁剪卡组顶，号召进场时检索顶 3 张【蛛网】并裁剪其余", () => {
    const game = state();
    const actor = game.activePlayer;
    const host = place(game, actor, "vanguard", "HOST");
    const source = place(game, actor, "hand", "SP01-025");
    game.players[actor].hand = game.players[actor].hand.filter((id) => id !== source);
    game.attachments[host] = [source];
    const attack = { type: "ATTACK_DECLARED" as const, actor, attackerId: host, target: { kind: "breach" as const, zone: "vanguard" as const } };
    const attackTrigger = collectTriggeredEffectsV2(game, [attack]).find((item) => item.effectId === "gunfire-negotiation-attack-banish")!;
    const attacked = applyAtomicOperationsV2(game, attackTrigger.operations).state;
    expect(attacked.players[actor].void).toHaveLength(1);

    const summonGame = state();
    const summonActor = summonGame.activePlayer;
    const summoned = place(summonGame, summonActor, "vanguard", "SP01-025");
    const top = summonGame.players[summonActor].deck.slice(0, 3);
    summonGame.cards[top[0]].features = ["蛛网"];
    const event = { type: "CHARACTER_SUMMONED" as const, actor: summonActor, cardId: summoned, destination: "vanguard" as const, paymentCardIds: [], summonKind: "action" as const };
    const candidate = collectTriggeredEffectsV2(summonGame, [event]).find((item) => item.effectId === "gunfire-negotiation-summon-search");
    expect(candidate).toBeDefined();
    const effect = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "gunfire-negotiation-summon-search")!;
    const resolved = applyAtomicOperationsV2(summonGame, effect.buildOperations(summonGame, summonActor, summoned, [top[0]])).state;
    expect(resolved.players[summonActor].hand).toContain(top[0]);
    expect(resolved.players[summonActor].void).toEqual(expect.arrayContaining(top.slice(1)));
  });

  it("「守望挚爱」支持结附位与宿主互换，也支持从手牌替换格温并压低敌方战力", () => {
    const game = state();
    const actor = game.activePlayer;
    const host = place(game, actor, "vanguard", "HUMAN-HOST", { features: ["人类"] });
    const source = place(game, actor, "hand", "SP01-026");
    game.players[actor].hand = game.players[actor].hand.filter((id) => id !== source);
    game.attachments[host] = [source];
    const swap = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "watch-beloved-attachment-swap")!;
    const swapped = applyAtomicOperationsV2(game, swap.buildOperations(game, actor, source, [])).state;
    expect(swapped.players[actor].field.vanguard).toEqual([source]);
    expect(swapped.attachments[source]).toContain(host);

    const handGame = state();
    const handActor = handGame.activePlayer;
    const enemy = (handActor === 0 ? 1 : 0) as PlayerIndex;
    const handSource = place(handGame, handActor, "hand", "SP01-026");
    const gwen = place(handGame, handActor, "vanguard", "GWEN", { name: "格温" });
    const target = place(handGame, enemy, "vanguard", "ENEMY", { power: 3000 });
    const response = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "watch-beloved-hand-swap")!;
    const responded = applyAtomicOperationsV2(handGame, response.buildOperations(handGame, handActor, handSource, [gwen, target])).state;
    expect(responded.players[handActor].field.vanguard).toEqual([handSource]);
    expect(effectiveValueV2(responded, target, "power")).toBe(2000);
  });

  it("「共生战衣」按虚空中异名蛛网角色增幅，并可从蛛网宿主解除至战区", () => {
    const game = state();
    const actor = game.activePlayer;
    const source = place(game, actor, "vanguard", "SP01-027", { name: "共生战衣", power: 2500 });
    place(game, actor, "retreat", "VOID-WEB", { name: "其他蛛网", features: ["蛛网"] });
    const voidWeb = game.players[actor].retreat.pop()!;
    game.players[actor].void.push(voidWeb);
    expect(effectiveValueV2(game, source, "power")).toBe(3000);

    const host = place(game, actor, "rear", "WEB-HOST", { features: ["蛛网"] });
    game.players[actor].field.vanguard = [];
    game.attachments[host] = [source];
    const event = { type: "CARD_ATTACHED" as const, cardId: source, hostCardId: host };
    const candidate = collectTriggeredEffectsV2(game, [event]).find((item) => item.effectId === "symbiote-suit-detach");
    expect(candidate).toBeDefined();
    const effect = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "symbiote-suit-detach")!;
    const resolved = applyAtomicOperationsV2(game, effect.buildOperations(game, actor, source, ["zone:vanguard"])).state;
    expect(resolved.players[actor].field.vanguard).toEqual([source]);
  });

  it("「纵横二代」令宿主 R-1，并在跟随撤退后返回空战区", () => {
    const game = state();
    const actor = game.activePlayer;
    const host = place(game, actor, "vanguard", "HOST", { range: 3 });
    const source = place(game, actor, "hand", "SP01-028");
    game.players[actor].hand = game.players[actor].hand.filter((id) => id !== source);
    game.attachments[host] = [source];
    expect(effectiveValueV2(game, host, "range")).toBe(2);
    const retreated = applyAtomicOperationsV2(game, [{ kind: "RETREAT", cardIds: [host] }]);
    const candidate = collectTriggeredEffectsV2(retreated.state, retreated.events).find((item) => item.effectId === "web-warrior-ultimate-return");
    expect(candidate).toBeDefined();
    const effect = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "web-warrior-ultimate-return")!;
    const resolved = applyAtomicOperationsV2(retreated.state, effect.buildOperations(retreated.state, actor, source, ["zone:rear"])).state;
    expect(resolved.players[actor].field.rear).toEqual([source]);
  });

  it("「蜘蛛机甲」从基地结附并给予 R+1；作为 Lv4 唯一结附卡时再给予战力 +3000", () => {
    const game = state();
    const actor = game.activePlayer;
    const source = place(game, actor, "base", "SP01-029");
    const host = place(game, actor, "vanguard", "HOST", { level: 4, range: 1, power: 2000 });
    const effect = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "spider-mecha-attach")!;
    const resolved = applyAtomicOperationsV2(game, effect.buildOperations(game, actor, source, [host])).state;
    expect(resolved.attachments[host]).toEqual([source]);
    expect(effectiveValueV2(resolved, host, "range")).toBe(2);
    expect(effectiveValueV2(resolved, host, "power")).toBe(5000);
  });

  it("「多元邀请」结附时可裁剪自身与撤退区蛛网抽 2，战区起动可裁剪蛛网手牌抽 1", () => {
    const game = state();
    const actor = game.activePlayer;
    const host = place(game, actor, "vanguard", "HOST");
    const source = place(game, actor, "hand", "SP01-030");
    const web = place(game, actor, "retreat", "WEB", { features: ["蛛网"] });
    const attached = applyAtomicOperationsV2(game, [{ kind: "ATTACH", cardId: source, hostCardId: host }]);
    const candidate = collectTriggeredEffectsV2(attached.state, attached.events).find((item) => item.effectId === "multiverse-invitation-attach-draw");
    expect(candidate).toBeDefined();
    const effect = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "multiverse-invitation-attach-draw")!;
    const handBefore = attached.state.players[actor].hand.length;
    const resolved = applyAtomicOperationsV2(attached.state, effect.buildOperations(attached.state, actor, source, [web])).state;
    expect(resolved.players[actor].void).toEqual(expect.arrayContaining([source, web]));
    expect(resolved.players[actor].hand).toHaveLength(handBefore + 2);

    const actionGame = state();
    const actionActor = actionGame.activePlayer;
    const actionSource = place(actionGame, actionActor, "vanguard", "SP01-030");
    const handWeb = place(actionGame, actionActor, "hand", "HAND-WEB", { features: ["蛛网"] });
    const action = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "multiverse-invitation-action-draw")!;
    const actionResolved = applyAtomicOperationsV2(actionGame, action.buildOperations(actionGame, actionActor, actionSource, [handWeb])).state;
    expect(actionResolved.players[actionActor].void).toContain(handWeb);
  });

  it("「坚守正道」战败后先裁剪顶 3 张，再按更新后的虚空选择最低 Lv 蛛网回场", () => {
    const game = state();
    const actor = game.activePlayer;
    const source = place(game, actor, "retreat", "SP01-031");
    const existing = place(game, actor, "retreat", "OLD-WEB", { level: 4, features: ["蛛网"] });
    game.players[actor].retreat = game.players[actor].retreat.filter((id) => id !== existing);
    game.players[actor].void.push(existing);
    const top = game.players[actor].deck.slice(0, 3);
    game.cards[top[0]].features = ["蛛网"];
    game.cards[top[0]].level = 2;
    const battle = { type: "CHARACTER_BATTLE_RESOLVED" as const, attackerId: source, targetId: "target", winnerCardId: "target", defeatedCardIds: [source], tied: false };
    const first = collectTriggeredEffectsV2(game, [battle]).find((item) => item.effectId === "stand-righteous-defeat-banish")!;
    const banished = applyAtomicOperationsV2(game, first.operations);
    const second = collectTriggeredEffectsV2(banished.state, banished.events).find((item) => item.effectId === "stand-righteous-void-return")!;
    expect(second.targeting?.choices).toContain(top[0]);
    expect(second.targeting?.choices).not.toContain(existing);
    const effect = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "stand-righteous-void-return")!;
    const resolved = applyAtomicOperationsV2(banished.state, effect.buildOperations(banished.state, actor, source, [top[0], "zone:vanguard"])).state;
    expect(resolved.players[actor].field.vanguard).toEqual([top[0]]);
  });

  it("「联盟领袖」按敌方角色的蛛网结附数压低战力，并在被蛛网效果裁剪后裁剪 3 抽 1", () => {
    const game = state();
    const actor = game.activePlayer;
    const enemy = (actor === 0 ? 1 : 0) as PlayerIndex;
    const source = place(game, actor, "base", "SP01-032");
    const target = place(game, enemy, "vanguard", "TARGET", { power: 5000 });
    const webA = place(game, enemy, "hand", "WEB-A", { features: ["蛛网"] });
    const webB = place(game, enemy, "hand", "WEB-B", { features: ["蛛网"] });
    game.players[enemy].hand = game.players[enemy].hand.filter((id) => id !== webA && id !== webB);
    game.attachments[target] = [webA, webB];
    expect(effectiveValueV2(game, target, "power")).toBe(3000);

    const webCause = place(game, actor, "vanguard", "WEB-CAUSE", { features: ["蛛网"] });
    const banished = applyAtomicOperationsV2(game, [{ kind: "BANISH", cardIds: [source], sourceCardId: webCause }]);
    const candidate = collectTriggeredEffectsV2(banished.state, banished.events).find((item) => item.effectId === "alliance-leader-void-draw")!;
    const handBefore = banished.state.players[actor].hand.length;
    const resolved = applyAtomicOperationsV2(banished.state, candidate.operations).state;
    expect(resolved.players[actor].hand).toHaveLength(handBefore + 1);
  });

  it("「蜘蛛导师」同时叠加宿主增幅与己方回合等量战区蛛网增幅", () => {
    const game = state();
    const actor = game.activePlayer;
    const enemy = (actor === 0 ? 1 : 0) as PlayerIndex;
    const mentor = place(game, actor, "vanguard", "SP01-033", { power: 2000, features: ["蛛网"] });
    const host = place(game, actor, "rear", "WEB-HOST", { power: 2000, range: 1, features: ["蛛网"] });
    const attachedMentor = place(game, actor, "hand", "SP01-033");
    game.players[actor].hand = game.players[actor].hand.filter((id) => id !== attachedMentor);
    game.attachments[host] = [attachedMentor];
    place(game, enemy, "vanguard", "ENEMY-A");
    place(game, enemy, "rear", "ENEMY-B");
    // 301.25.k: the attached copy grants both its FIELD bonus to the host
    // and its BATTLE bonus to the two Web characters. It is not a third character.
    expect(effectiveValueV2(game, host, "power")).toBe(5000);
    expect(effectiveValueV2(game, host, "range")).toBe(4);
    expect(effectiveValueV2(game, mentor, "power")).toBe(4000);
    game.usage.suppressedCardIds = [attachedMentor];
    expect(effectiveValueV2(game, host, "power")).toBe(3000);
    expect(effectiveValueV2(game, host, "range")).toBe(2);
    expect(effectiveValueV2(game, mentor, "power")).toBe(3000);
  });

  it("「终极模式」结附时撤退其他结附卡，应对时裁剪蛛网并强化宿主", () => {
    const game = state();
    const actor = game.activePlayer;
    const host = place(game, actor, "vanguard", "HOST", { power: 3000 });
    const old = place(game, actor, "hand", "OLD-ATTACH");
    const source = place(game, actor, "hand", "SP01-034");
    game.players[actor].hand = game.players[actor].hand.filter((id) => id !== old && id !== source);
    game.attachments[host] = [old, source];
    const attachEvent = { type: "CARD_ATTACHED" as const, cardId: source, hostCardId: host };
    const clear = collectTriggeredEffectsV2(game, [attachEvent]).find((item) => item.effectId === "ultimate-mode-clear-attachments")!;
    const cleared = applyAtomicOperationsV2(game, clear.operations).state;
    expect(cleared.players[actor].retreat).toContain(old);
    const web = place(cleared, actor, "retreat", "WEB", { features: ["蛛网"] });
    const boost = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "ultimate-mode-response-boost")!;
    const resolved = applyAtomicOperationsV2(cleared, boost.buildOperations(cleared, actor, source, [web])).state;
    expect(resolved.players[actor].void).toContain(web);
    expect(effectiveValueV2(resolved, host, "power")).toBe(4000);
  });

  it.each(["SP01-035", "SP01-039"])("%s 唯一角色仍须指定落点，候选失效后按实际可用区域刷新", cardNo => {
    const game = state();
    const actor = game.activePlayer;
    const source = place(game, actor, "vanguard", cardNo);
    const human = place(game, actor, "retreat", "HUMAN", { features: ["人类"] });
    const mirror = cardNo === "SP01-035";
    const zone = mirror ? "void" : "retreat";
    const options = mirror ? { name: "蜘蛛侠", level: 3 } : { name: "奥创" };
    const target = place(game, actor, zone, "TARGET", options);
    const queued = collectTriggeredEffectsV2(game, [mirror
      ? { type: "CHARACTER_BATTLE_RESOLVED", attackerId: human, targetId: "target", winnerCardId: "target", defeatedCardIds: [human], tied: false }
      : { type: "CARD_PLACED_FIELD_BY_EFFECT", actor, cardId: source, destination: "vanguard", fromZone: "retreat" },
    ]);
    expect(queued).toHaveLength(1);
    const prepared = prepareTriggerResolutionV2(game, queued).state;
    const pending = mirror ? answer(prepared, ["resolve"]).state : prepared;
    expect(pending.decision).toMatchObject({ min: 2, max: 2, choices: expect.arrayContaining([target, "zone:rear"]) });
    expect(answer(pending, [target, "zone:rear"]).state.players[actor].field.rear).toEqual([target]);

    const absent = applyAtomicOperationsV2(game, [{ kind: "MOVE_TO_HAND", cardIds: [target] }]).state;
    expect(prepareTriggerResolutionV2(absent, queued).state.decision).toBeNull();
    place(game, actor, zone, "OTHER", options);
    for (const occupied of ["rear", "flankLeft", "flankRight"] as const) place(game, actor, occupied, "OCCUPIED");
    const full = prepareTriggerResolutionV2(game, queued).state;
    if (!mirror) {
      expect(full.decision).toBeNull();
      return;
    }
    const refreshed = answer(full, ["resolve"]).state;
    expect(refreshed.decision?.choices.filter(id => id.startsWith("zone:")).sort()).toEqual(["zone:base", "zone:vanguard"]);
    const faceUp = answer(refreshed, [target, "zone:base"]);
    expect(faceUp.state.players[actor].baseCards).toEqual([target]);
    expect(faceUp.state.players[actor].baseCovered).toEqual([]);
    expect(faceUp.state.players[actor].void).toContain(source);
    expect(faceUp.events).toContainEqual(expect.objectContaining({ type: "CHARACTER_PLACED", destination: "base", cardId: target }));
    for (let n = 0; n < 6; n++) place(game, actor, n % 2 ? "covered" : "base", "BASE");
    const noBase = answer(prepareTriggerResolutionV2(game, queued).state, ["resolve"]).state;
    expect(noBase.decision?.choices.filter(id => id.startsWith("zone:"))).toEqual(["zone:vanguard"]);
    expect(submitDecision(noBase, [target, "zone:base"])).toMatchObject({ ok: false, code: "CHOICE_NOT_AVAILABLE" });
    const replaced = answer(JSON.parse(JSON.stringify(noBase)), ["zone:vanguard", target]);
    expect(replaced.state.players[actor].field.vanguard).toEqual([target]);
    expect(replaced.state.players[actor].void).toContain(source);
    const lostSource = applyAtomicOperationsV2(game, [{ kind: "RETREAT", cardIds: [source] }]).state;
    expect(prepareTriggerResolutionV2(lostSource, queued).state.decision).toBeNull();
  });

  it("「命运镜像」在人类战败时裁剪自身，把虚空 Lv3 蜘蛛侠放置进空战区", () => {
    const game = state();
    const actor = game.activePlayer;
    const source = place(game, actor, "rear", "SP01-035");
    const defeated = place(game, actor, "retreat", "HUMAN", { features: ["人类"] });
    const spider = place(game, actor, "void", "SPIDER", { name: "蜘蛛侠", level: 3 });
    const other = place(game, actor, "void", "OTHER-SPIDER", { name: "蜘蛛侠", level: 3 });
    const battle = { type: "CHARACTER_BATTLE_RESOLVED" as const, attackerId: defeated, targetId: "target", winnerCardId: "target", defeatedCardIds: [defeated], tied: false };
    const candidate = collectTriggeredEffectsV2(game, [battle]).find((item) => item.effectId === "destiny-mirror-prowler")!;
    expect(candidate.optional).toBe(true);
    const optional = prepareTriggerResolutionV2(game, [candidate]).state;
    const pending = answer(optional, ["resolve"]).state;
    expect(submitDecision(pending, [spider, other])).toMatchObject({ ok: false, code: "INVALID_TARGET" });
    expect(submitDecision(pending, ["zone:vanguard", "zone:flankLeft"])).toMatchObject({ ok: false, code: "INVALID_TARGET" });
    const resolved = answer(pending, ["zone:vanguard", spider]).state;
    expect(resolved.players[actor].void).toContain(source);
    expect(resolved.players[actor].void).toContain(other);
    expect(resolved.players[actor].field.vanguard).toEqual([spider]);
  });

  it("「蜘蛛感应」给予宿主 +1000，并可裁剪自身把黄色人类移回手牌", () => {
    const game = state();
    const actor = game.activePlayer;
    const host = place(game, actor, "vanguard", "YELLOW-HUMAN", { power: 3000, attribute: 2, features: ["人类"] });
    const source = place(game, actor, "hand", "SP01-036");
    game.players[actor].hand = game.players[actor].hand.filter((id) => id !== source);
    game.attachments[host] = [source];
    expect(effectiveValueV2(game, host, "power")).toBe(4000);
    const effect = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "spider-sense-return-yellow")!;
    const resolved = applyAtomicOperationsV2(game, effect.buildOperations(game, actor, source, [host])).state;
    expect(resolved.players[actor].void).toContain(source);
    expect(resolved.players[actor].hand).toContain(host);
  });

  it("「蜘蛛导师」蜘蛛女侠给予宿主 R+2，跟随撤退后可返回基地", () => {
    const game = state();
    const actor = game.activePlayer;
    const host = place(game, actor, "vanguard", "HOST", { range: 1 });
    const source = place(game, actor, "hand", "SP01-037");
    game.players[actor].hand = game.players[actor].hand.filter((id) => id !== source);
    game.attachments[host] = [source];
    expect(effectiveValueV2(game, host, "range")).toBe(3);
    const retreated = applyAtomicOperationsV2(game, [{ kind: "RETREAT", cardIds: [host] }]);
    const candidate = collectTriggeredEffectsV2(retreated.state, retreated.events).find((item) => item.effectId === "spider-mentor-woman-return")!;
    const resolved = applyAtomicOperationsV2(retreated.state, candidate.operations).state;
    expect(resolved.players[actor].baseCards).toContain(source);
  });

  it("「蜘蛛宿敌」回旋镖使目标降至 0 撤退时，凭同一效果来源事件额外抽 1", () => {
    const game = state();
    const actor = game.activePlayer;
    const enemy = (actor === 0 ? 1 : 0) as PlayerIndex;
    const source = place(game, actor, "vanguard", "SP01-038");
    const target = place(game, enemy, "vanguard", "TARGET", { power: 1000 });
    const effect = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "spider-nemesis-boomerang")!;
    const reduced = applyAtomicOperationsV2(game, effect.buildOperations(game, actor, source, [target]));
    expect(reduced.state.players[enemy].retreat).toContain(target);
    const stateEvent = reduced.events.find((event) => event.type === "CARDS_RETREATED" && event.reason === "state");
    expect(stateEvent?.type === "CARDS_RETREATED" ? stateEvent.sourceCardId : null).toBe(source);
    const draw = collectTriggeredEffectsV2(reduced.state, reduced.events).find((item) => item.effectId === "spider-nemesis-boomerang-draw")!;
    const handBefore = reduced.state.players[actor].hand.length;
    const resolved = applyAtomicOperationsV2(reduced.state, draw.operations).state;
    expect(resolved.players[actor].hand).toHaveLength(handBefore + 1);
  });

  it("「意识孢子」从撤退区放置时扩散另一张奥创，并把手牌依容量盖放基地", () => {
    const game = state();
    const actor = game.activePlayer;
    const source = place(game, actor, "retreat", "SP01-039");
    const ultron = place(game, actor, "retreat", "ULTRON", { name: "奥创" });
    const other = place(game, actor, "retreat", "OTHER-ULTRON", { name: "奥创" });
    const placed = applyAtomicOperationsV2(game, [{ kind: "PLACE_FIELD", cardId: source, destination: "vanguard", sourceCardId: source }]);
    const candidate = collectTriggeredEffectsV2(placed.state, placed.events).find((item) => item.effectId === "consciousness-spore-ultron")!;
    const hand = [...placed.state.players[actor].hand];
    const pending = prepareTriggerResolutionV2(placed.state, [candidate]).state;
    expect(pending.decision?.choices).not.toContain("zone:base");
    expect(submitDecision(pending, [ultron, "zone:base"])).toMatchObject({ ok: false, code: "CHOICE_NOT_AVAILABLE" });
    expect(submitDecision(pending, [ultron, other])).toMatchObject({ ok: false, code: "INVALID_TARGET" });
    expect(submitDecision(pending, ["zone:rear", "zone:flankRight"])).toMatchObject({ ok: false, code: "INVALID_TARGET" });
    const resolved = answer(pending, [ultron, "zone:rear"]).state;
    expect(resolved.players[actor].field.rear).toEqual([ultron]);
    expect(resolved.players[actor].retreat).toContain(other);
    expect(resolved.players[actor].baseCovered).toEqual(expect.arrayContaining(hand));
  });

  it("「抑制装置」在场上以 R 替换 Lv，并以被裁剪浩克的 Lv 压低同 Lv 敌人", () => {
    const game = state();
    const actor = game.activePlayer;
    const enemy = (actor === 0 ? 1 : 0) as PlayerIndex;
    const source = place(game, actor, "hand", "SP01-040", { level: 6, range: 3 });
    const hulk = place(game, actor, "vanguard", "HULK", { name: "浩克", level: 4 });
    const target = place(game, enemy, "vanguard", "TARGET", { level: 4, power: 5000 });
    const effect = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "suppression-device-hulk")!;
    expect(effect.validateTargets?.(game, actor, source, [hulk, "zone:rear", target])).toBeNull();
    const resolved = applyAtomicOperationsV2(game, effect.buildOperations(game, actor, source, [hulk, "zone:rear", target])).state;
    expect(resolved.players[actor].void).toContain(hulk);
    expect(effectiveValueV2(resolved, source, "level")).toBe(3);
    expect(effectiveValueV2(resolved, target, "power")).toBe(1000);
  });

  it("SP01-040 满场支付后可用原位，有同级目标时强制选择，无同级目标时仍可入场", () => {
    const game = state();
    const actor = game.activePlayer;
    const source = place(game, actor, "hand", "SP01-040");
    const low = place(game, actor, "vanguard", "LOW", { name: "浩克", level: 1 });
    const high = place(game, actor, "rear", "HIGH", { name: "浩克", level: 5 });
    place(game, actor, "flankLeft", "LEFT");
    place(game, actor, "flankRight", "RIGHT");
    const target = place(game, actor === 0 ? 1 : 0, "rear", "ENEMY", { level: 5, power: 6000 });
    const result = executeCommandV2(game, { actor, commandId: "activate", expectedRevision: game.revision,
      command: { type: "ACTIVATE_EFFECT", sourceCardId: source, effectId: "suppression-device-hulk" } });
    if (!result.ok || !result.state.decision) throw Error("missing decision");
    const decisionId = result.state.decision.id;
    const view = projectBattleViewV2(result.state, actor, "test");
    expect(view.decisionCards.find(card => card.instanceId === low)?.placementOptions).toEqual([[low, "zone:vanguard"]]);
    expect(view.decisionCards.find(card => card.instanceId === high)?.placementOptions).toEqual([[high, target, "zone:rear"]]);
    const answer = (...cardIds: string[]) => executeCommandV2(result.state, { actor, commandId: "answer", expectedRevision: result.state.revision,
      command: { type: "ANSWER_DECISION", decisionId, cardIds } });
    expect(answer(high, "zone:rear").ok).toBe(false);
    expect(answer(low, "zone:rear").ok).toBe(false);
    expect(answer(low, target, "zone:vanguard").ok).toBe(false);
    const legal = answer(low, "zone:vanguard");
    if (!legal.ok) throw Error(legal.message);
    expect(legal.state.players[actor].field.vanguard).toEqual([source]);
    expect(legal.state.players[actor].void).toContain(low);
    expect(effectiveValueV2(legal.state, target, "power")).toBe(6000);
  });

  it("「蜘蛛宿敌」章鱼博士按结附数压低敌方先锋 R，战胜后移动并在有机械时裁剪目标", () => {
    const game = state();
    const actor = game.activePlayer;
    const enemy = (actor === 0 ? 1 : 0) as PlayerIndex;
    const source = place(game, actor, "vanguard", "SP01-041");
    const attachment = place(game, actor, "hand", "ATTACH");
    game.players[actor].hand = game.players[actor].hand.filter((id) => id !== attachment);
    game.attachments[source] = [attachment];
    const target = place(game, enemy, "vanguard", "TARGET", { power: 4000, range: 2 });
    place(game, actor, "base", "MACHINE", { features: ["机械"] });
    expect(effectiveValueV2(game, target, "range")).toBe(1);
    const event = { type: "CHARACTER_BATTLE_RESOLVED" as const, attackerId: source, targetId: "loser", winnerCardId: source, defeatedCardIds: ["loser"], tied: false };
    const candidate = collectTriggeredEffectsV2(game, [event]).find((item) => item.effectId === "spider-nemesis-octopus-victory");
    expect(candidate).toBeDefined();
    const effect = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "spider-nemesis-octopus-victory")!;
    const resolved = applyAtomicOperationsV2(game, effect.buildOperations(game, actor, source, [target])).state;
    expect(resolved.players[enemy].void).toContain(target);
  });

  it("「蜘蛛宿敌」绿魔裁剪顶 1 抽 2 后进入敌方基地，并在该方回合开始裁剪其卡组底 3", () => {
    const game = state();
    const actor = game.activePlayer;
    const enemy = (actor === 0 ? 1 : 0) as PlayerIndex;
    const source = place(game, actor, "vanguard", "SP01-042");
    const effect = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "spider-nemesis-green-goblin-infiltrate")!;
    const infiltrated = applyAtomicOperationsV2(game, effect.buildOperations(game, actor, source, []));
    expect(infiltrated.state.players[enemy].baseCards).toContain(source);
    const bottom = infiltrated.state.players[enemy].deck.slice(-3);
    const turnDraw = { type: "TURN_STARTED" as const, actor: enemy };
    const candidate = collectTriggeredEffectsV2(infiltrated.state, [turnDraw]).find((item) => item.effectId === "spider-nemesis-green-goblin-bottom-banish")!;
    const resolved = applyAtomicOperationsV2(infiltrated.state, candidate.operations).state;
    expect(resolved.players[enemy].void).toEqual(expect.arrayContaining(bottom));
    expect(collectTriggeredEffectsV2(resolved, [turnDraw])).toEqual([]);
  });

  it.each([1, 2, 3])("SP01-042 异主绿魔强制裁剪控制者卡组底仅余的 %i 张并判负", remaining => {
    const game = state();
    const actor = game.activePlayer;
    const owner = actor === 0 ? 1 : 0;
    const source = place(game, owner, "vanguard", "SP01-042");
    const controlled = applyAtomicOperationsV2(game, [{ kind: "MOVE_TO_BASE", cardId: source, controller: actor, face: "up" }]).state;
    const player = controlled.players[actor];
    player.hand.push(...player.deck.splice(remaining));
    const triggers = collectTriggeredEffectsV2(controlled, [{ type: "TURN_STARTED", actor }]);
    expect(triggers).toMatchObject([{ effectId: "spider-nemesis-green-goblin-bottom-banish", controller: actor, optional: false }]);
    const result = prepareTriggerResolutionV2(controlled, triggers);
    expect(result.state.players[actor].void).toEqual(player.deck);
    expect(result.state.players[actor].deck).toEqual([]);
    expect(result.state.players[owner].deck).toEqual(game.players[owner].deck);
    expect(result.state).toMatchObject({ status: "finished", winner: owner, decision: null });
    expect(result.events).toContainEqual({ type: "GAME_WON", reason: "deck_empty", winner: owner });
  });

  it("「蜘蛛宿敌」金并在后卫支付 1 张手牌，可选择是否继续放置宿敌援军", () => {
    const game = state();
    const actor = game.activePlayer;
    const source = place(game, actor, "rear", "SP01-043");
    const discard = place(game, actor, "hand", "DISCARD");
    const reinforcement = place(game, actor, "hand", "NEMESIS", { name: "蜘蛛宿敌" });
    const effect = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "spider-nemesis-kingpin")!;
    expect(effect.validateTargets?.(game, actor, source, [discard])).toBeNull();
    expect(effect.validateTargets?.(game, actor, source, [discard, reinforcement, "zone:vanguard"])).toBeNull();
    const resolved = applyAtomicOperationsV2(game, effect.buildOperations(game, actor, source, [discard, reinforcement, "zone:vanguard"])).state;
    expect(resolved.players[actor].retreat).toContain(discard);
    expect(resolved.players[actor].field.vanguard).toEqual([reinforcement]);
  });

  it("「蜘蛛宿敌」电王入场盖伏原本 Lv3 以下基地角色，并获得本回合 R 与战力增幅", () => {
    const game = state();
    const actor = game.activePlayer;
    const enemy = (actor === 0 ? 1 : 0) as PlayerIndex;
    const source = place(game, actor, "vanguard", "SP01-044", { range: 1, power: 2000 });
    const target = place(game, enemy, "base", "TARGET", { level: 3 });
    const event = { type: "CHARACTER_PLACED" as const, actor, cardId: source, destination: "vanguard" as const, placementKind: "effect" as const };
    const candidate = collectTriggeredEffectsV2(game, [event]).find((item) => item.effectId === "spider-nemesis-electro-arrival");
    expect(candidate).toBeDefined();
    const effect = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "spider-nemesis-electro-arrival")!;
    const resolved = applyAtomicOperationsV2(game, effect.buildOperations(game, actor, source, [target])).state;
    expect(resolved.players[enemy].baseCovered).toContain(target);
    expect(effectiveValueV2(resolved, source, "range")).toBe(4);
    expect(effectiveValueV2(resolved, source, "power")).toBe(5000);
  });

  it("「时间制御」按我方战区原本战力 500 的角色数替换全队 R", () => {
    const game = state();
    const actor = game.activePlayer;
    const source = place(game, actor, "vanguard", "SP01-045", { power: 5000, range: 1 });
    const lowA = place(game, actor, "flankLeft", "LOW-A", { power: 500, range: 3 });
    const lowB = place(game, actor, "rear", "LOW-B", { power: 500, range: 0 });
    expect(effectiveValueV2(game, source, "range")).toBe(2);
    expect(effectiveValueV2(game, lowA, "range")).toBe(2);
    expect(effectiveValueV2(game, lowB, "range")).toBe(2);
  });

  it("「混沌熵增」按基地盖卡数裁剪敌方基地角色并同步获得 R/战力", () => {
    const game = state();
    const actor = game.activePlayer;
    const enemy = (actor === 0 ? 1 : 0) as PlayerIndex;
    const source = place(game, actor, "vanguard", "SP01-046", { range: 1, power: 500 });
    place(game, actor, "covered", "COVER-A");
    place(game, actor, "covered", "COVER-B");
    const target = place(game, enemy, "base", "TARGET", { level: 2 });
    const event = { type: "CHARACTER_PLACED" as const, actor, cardId: source, destination: "vanguard" as const, placementKind: "summon" as const };
    const candidate = collectTriggeredEffectsV2(game, [event]).find((item) => item.effectId === "chaos-entropy-arrival");
    expect(candidate).toBeDefined();
    const effect = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "chaos-entropy-arrival")!;
    const resolved = applyAtomicOperationsV2(game, effect.buildOperations(game, actor, source, [target])).state;
    expect(resolved.players[enemy].void).toContain(target);
    expect(effectiveValueV2(resolved, source, "range")).toBe(3);
    expect(effectiveValueV2(resolved, source, "power")).toBe(2500);
  });

  it("「共生体之神」纳尔从手牌降临并结附任意张不同名共生体，按结附数同步强化", () => {
    const game = state();
    const actor = game.activePlayer;
    const source = place(game, actor, "hand", "SP01-047", { level: 6, range: 0, power: 2500, printedKeywords: ["unique"] });
    const first = place(game, actor, "retreat", "SP01-049", { name: "共生体甲", features: ["共生体"], printedKeywords: ["assault"] });
    const second = place(game, actor, "retreat", "SYMBIOTE-B", { name: "共生体乙", features: ["共生体"] });
    const duplicate = place(game, actor, "retreat", "SYMBIOTE-C", { name: "共生体乙", features: ["共生体"] });
    place(game, actor, "retreat", "SYMBIOTE-D", { name: "共生体丁", features: ["共生体"] });
    const arrival = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "symbiote-god-knull-arrival")!;
    expect(arrival.validateTargets?.(game, actor, source, ["zone:vanguard", second, duplicate])).not.toBeNull();
    const arrived = applyAtomicOperationsV2(game, arrival.buildOperations(game, actor, source, ["zone:vanguard", first, second])).state;
    expect(arrived.players[actor].field.vanguard).toEqual([source]);
    expect(arrived.attachments[source]).toEqual([first, second]);
    expect(effectiveValueV2(arrived, source, "range")).toBe(2);
    expect(effectiveValueV2(arrived, source, "power")).toBe(4500);

    const copy = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "symbiote-god-knull-copy")!;
    const copied = applyAtomicOperationsV2(arrived, copy.buildOperations(arrived, actor, source, [first]), source).state;
    expect(hasKeywordV2(copied, source, "assault")).toBe(true);
    expect(queueActivatedEffectV2(copied, actor, source, "spider-ally-harry-balance")).not.toBeNull();
  });

  it("纳尔复制的触发与持续效果均以纳尔自身作为效果来源执行", () => {
    const game = state();
    const actor = game.activePlayer;
    const enemy = (actor === 0 ? 1 : 0) as PlayerIndex;
    const source = place(game, actor, "vanguard", "SP01-047", { level: 6, range: 0, power: 2500 });
    const copiedCard = place(game, actor, "retreat", "SP01-054", { name: "皮鞭", features: ["共生体"] });
    game.attachments[source] = [copiedCard];
    const copied = applyAtomicOperationsV2(game, [{ kind: "GRANT_COPIED_EFFECTS", grant: { id: "copy-trigger", sourceCardId: source, targetCardId: source, copiedFromCardId: copiedCard, copiedCardNo: "SP01-054", duration: "turn" } }], source).state;
    const moved = place(copied, enemy, "base", "MOVED", { power: 3000 });
    const event = { type: "BATTLE_BASE_MOVED" as const, actor: enemy, cardId: moved, from: "vanguard" as const, destination: "base" as const };
    const trigger = collectTriggeredEffectsV2(copied, [event]).find((item) => item.sourceCardId === source && item.effectId === "spider-nemesis-lash-move")!;
    expect(trigger).toBeTruthy();
    expect(trigger.operations[0].kind).toBe("ADD_MODIFIER");

    const continuousCard = place(copied, actor, "retreat", "SP01-051");
    copied.effectCopies = [{ id: "copy-continuous", sourceCardId: source, targetCardId: source, copiedFromCardId: continuousCard, copiedCardNo: "SP01-051", duration: "turn" }];
    place(copied, enemy, "rear", "ENEMY-LV1", { level: 1 });
    place(copied, enemy, "flankLeft", "ENEMY-LV6", { level: 6 });
    expect(hasKeywordV2(copied, source, "combo")).toBe(true);
    expect(hasKeywordV2(copied, source, "assault")).toBe(true);
  });

  it("「蜘蛛战友」夜魔侠从基地应对，撤退人类后抽 1 张并记录回合一次", () => {
    const game = state();
    const actor = game.activePlayer;
    const source = place(game, actor, "base", "SP01-048");
    const human = place(game, actor, "vanguard", "HUMAN", { features: ["人类"] });
    const handBefore = game.players[actor].hand.length;
    const effect = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "spider-ally-daredevil-draw")!;
    const resolved = applyAtomicOperationsV2(game, effect.buildOperations(game, actor, source, [human])).state;
    expect(resolved.players[actor].retreat).toContain(human);
    expect(resolved.players[actor].hand).toHaveLength(handBefore + 1);
    expect(resolved.usage.effectUseKeysThisTurn).toContain(`${source}:spider-ally-daredevil-draw`);
  });

  it("「蜘蛛战友」哈利只让战区角色较少的一方抽 1，再舍弃该方卡组底 1", () => {
    const game = state();
    const actor = game.activePlayer;
    const enemy = (actor === 0 ? 1 : 0) as PlayerIndex;
    const source = place(game, actor, "vanguard", "SP01-049");
    place(game, enemy, "vanguard", "ENEMY-A");
    place(game, enemy, "rear", "ENEMY-B");
    const bottom = game.players[actor].deck.at(-1)!;
    const handBefore = game.players[actor].hand.length;
    const effect = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "spider-ally-harry-balance")!;
    const resolved = applyAtomicOperationsV2(game, effect.buildOperations(game, actor, source, [])).state;
    expect(resolved.players[actor].hand).toHaveLength(handBefore + 1);
    expect(resolved.players[actor].retreat).toContain(bottom);
  });

  it("「蜘蛛宿敌」吞噬夺取敌方撤退区 Lv3 人类并结附，宿主及结附组免疫 Lv1 卡牌效果", () => {
    const game = state();
    const actor = game.activePlayer;
    const enemy = (actor === 0 ? 1 : 0) as PlayerIndex;
    const source = place(game, actor, "vanguard", "SP01-050", { level: 3 });
    const human = place(game, enemy, "retreat", "ENEMY-HUMAN", { level: 3, power: 3000, features: ["人类"] });
    const summon = { type: "CHARACTER_SUMMONED" as const, actor, cardId: source, destination: "vanguard" as const, paymentCardIds: [], summonKind: "action" as const };
    const candidate = collectTriggeredEffectsV2(game, [summon]).find((item) => item.effectId === "spider-nemesis-devour-summon")!;
    expect(candidate.optional).toBe(true);
    const effect = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "spider-nemesis-devour-summon")!;
    const captured = applyAtomicOperationsV2(game, effect.buildOperations(game, actor, source, [human, "zone:rear"])).state;
    expect(captured.players[actor].field.rear).toEqual([human]);
    expect(captured.attachments[human]).toContain(source);

    const lv1 = place(captured, enemy, "base", "LV1-SOURCE", { level: 1 });
    const immune = applyAtomicOperationsV2(captured, [{ kind: "ADD_MODIFIER", modifier: { id: "lv1-hit", sourceCardId: lv1, targetCardId: human, type: "power", value: -1000, duration: "turn" } }], lv1);
    expect(immune.trace[0].succeeded).toBe(false);
    expect(effectiveValueV2(immune.state, human, "power")).toBe(3000);

    const lv2 = place(immune.state, enemy, "base", "LV2-SOURCE", { level: 2 });
    const affected = applyAtomicOperationsV2(immune.state, [{ kind: "ADD_MODIFIER", modifier: { id: "lv2-hit", sourceCardId: lv2, targetCardId: human, type: "power", value: -1000, duration: "turn" } }], lv2);
    expect(affected.trace[0].succeeded).toBe(true);
    expect(effectiveValueV2(affected.state, human, "power")).toBe(2000);
  });

  it("吞噬免疫同样屏蔽 Lv1 结附卡的持续增幅，但不屏蔽 Lv2 来源", () => {
    const game = state();
    const actor = game.activePlayer;
    const host = place(game, actor, "vanguard", "HOST", { power: 3000, range: 1 });
    const devour = place(game, actor, "rear", "SP01-050", { level: 3 });
    const lv1Attachment = place(game, actor, "flankLeft", "SP01-033", { level: 1 });
    game.attachments[host] = [devour, lv1Attachment];
    expect(effectiveValueV2(game, host, "power")).toBe(3000);
    expect(effectiveValueV2(game, host, "range")).toBe(1);
    game.cards[lv1Attachment].level = 2;
    expect(effectiveValueV2(game, host, "power")).toBe(4000);
    expect(effectiveValueV2(game, host, "range")).toBe(2);
  });

  it("「蜘蛛宿敌」极端按敌方 Lv1/Lv6 场况分别获得连击与强袭", () => {
    const game = state();
    const actor = game.activePlayer;
    const enemy = (actor === 0 ? 1 : 0) as PlayerIndex;
    const source = place(game, actor, "vanguard", "SP01-051");
    place(game, enemy, "base", "LV1", { level: 1 });
    place(game, enemy, "vanguard", "LV6", { level: 6 });
    expect(hasKeywordV2(game, source, "combo")).toBe(true);
    expect(hasKeywordV2(game, source, "assault")).toBe(true);
  });

  it("「蜘蛛宿敌」嚎叫把获得的战力减少总量翻倍，但不翻倍正向增幅", () => {
    const game = state();
    const actor = game.activePlayer;
    const source = place(game, actor, "vanguard", "SP01-052", { power: 9000 });
    game.modifiers.push(
      { id: "down", sourceCardId: source, targetCardId: source, type: "power", value: -1000, duration: "turn" },
      { id: "up", sourceCardId: source, targetCardId: source, type: "power", value: 500, duration: "turn" },
    );
    expect(effectiveValueV2(game, source, "power")).toBe(7500);
  });

  it("「蜘蛛宿敌」暴乱在低战力人类攻击时舍弃卡组底 3 并侵附，按宿主原本 R 降战力", () => {
    const game = state();
    const actor = game.activePlayer;
    const enemy = (actor === 0 ? 1 : 0) as PlayerIndex;
    const source = place(game, actor, "hand", "SP01-053");
    const attacker = place(game, enemy, "vanguard", "HUMAN", { power: 3000, range: 2, features: ["人类"] });
    const bottom = game.players[actor].deck.slice(-3);
    const event = { type: "ATTACK_DECLARED" as const, actor: enemy, attackerId: attacker, target: { kind: "breach" as const, zone: "vanguard" as const } };
    const candidate = collectTriggeredEffectsV2(game, [event]).find((item) => item.effectId === "spider-nemesis-riot-attach")!;
    const resolved = applyAtomicOperationsV2(game, candidate.operations).state;
    expect(resolved.players[actor].retreat).toEqual(expect.arrayContaining(bottom));
    expect(resolved.attachments[attacker]).toContain(source);
    expect(effectiveValueV2(resolved, attacker, "power")).toBe(1000);
  });

  it("「蜘蛛宿敌」皮鞭在敌方战基移动后减战力，若因此归零撤退则继续裁剪", () => {
    const game = state();
    const actor = game.activePlayer;
    const enemy = (actor === 0 ? 1 : 0) as PlayerIndex;
    place(game, actor, "vanguard", "SP01-054");
    const target = place(game, enemy, "base", "TARGET", { power: 1000 });
    const movedEvent = { type: "BATTLE_BASE_MOVED" as const, actor: enemy, cardId: target, from: "vanguard" as const, destination: "base" as const };
    const first = collectTriggeredEffectsV2(game, [movedEvent]).find((item) => item.effectId === "spider-nemesis-lash-move")!;
    const reduced = applyAtomicOperationsV2(game, first.operations);
    expect(reduced.state.players[enemy].retreat).toContain(target);
    const second = collectTriggeredEffectsV2(reduced.state, reduced.events).find((item) => item.effectId === "spider-nemesis-lash-banish")!;
    const resolved = applyAtomicOperationsV2(reduced.state, second.operations).state;
    expect(resolved.players[enemy].void).toContain(target);
  });

  it("「蜘蛛宿敌」秃鹫战基移动后可舍弃 3 手牌，把撤退区机械结附于自身", () => {
    const game = state();
    const actor = game.activePlayer;
    const source = place(game, actor, "vanguard", "SP01-055");
    const hand = [place(game, actor, "hand", "H1"), place(game, actor, "hand", "H2"), place(game, actor, "hand", "H3")];
    const machine = place(game, actor, "retreat", "MACHINE", { features: ["机械"] });
    const event = { type: "BATTLE_BASE_MOVED" as const, actor, cardId: source, from: "base" as const, destination: "vanguard" as const };
    const candidate = collectTriggeredEffectsV2(game, [event]).find((item) => item.effectId === "spider-nemesis-vulture-move")!;
    expect(candidate.optional).toBe(true);
    const effect = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "spider-nemesis-vulture-move")!;
    const paid = applyAtomicOperationsV2(game, effect.buildOperations(game, actor, source, hand));
    const next = collectTriggeredEffectsV2(paid.state, paid.events).find(item => item.effectId === "spider-nemesis-vulture-attach")!;
    expect(next.targeting?.choices).toContain(machine);
    const attach = PROMO_EFFECT_DEFINITIONS_SP01_V2.find(item => item.effectId === next.effectId)!;
    const resolved = applyAtomicOperationsV2(paid.state, attach.buildOperations(paid.state, actor, source, [machine])).state;
    expect(resolved.players[actor].retreat).toEqual(expect.arrayContaining(hand));
    expect(resolved.attachments[source]).toContain(machine);
  });

  it("「蜘蛛宿敌」犀牛人用确定性随机状态撤退敌方 1 张基地盖卡", () => {
    const game = state();
    const actor = game.activePlayer;
    const enemy = (actor === 0 ? 1 : 0) as PlayerIndex;
    const source = place(game, actor, "vanguard", "SP01-056");
    const coveredA = place(game, enemy, "covered", "COVER-A");
    const coveredB = place(game, enemy, "covered", "COVER-B");
    const event = { type: "BATTLE_BASE_MOVED" as const, actor, cardId: source, from: "base" as const, destination: "vanguard" as const };
    const candidate = collectTriggeredEffectsV2(game, [event]).find((item) => item.effectId === "spider-nemesis-rhino-move")!;
    const cursorBefore = game.randomState.cursor;
    const resolved = applyAtomicOperationsV2(game, candidate.operations).state;
    expect(resolved.randomState.cursor).toBe(cursorBefore + 1);
    expect(resolved.players[enemy].retreat.filter((id) => id === coveredA || id === coveredB)).toHaveLength(1);
  });

  it("「烧杀掳掠」在敌方 Lv2 人类放置时舍弃自身并撤退该角色", () => {
    const game = state();
    const actor = game.activePlayer;
    const enemy = (actor === 0 ? 1 : 0) as PlayerIndex;
    const source = place(game, actor, "hand", "SP01-057");
    const target = place(game, enemy, "vanguard", "HUMAN", { level: 2, features: ["人类"] });
    const event = { type: "CHARACTER_PLACED" as const, actor: enemy, cardId: target, destination: "vanguard" as const, placementKind: "effect" as const };
    const candidate = collectTriggeredEffectsV2(game, [event]).find((item) => item.effectId === "burn-loot-hand")!;
    const resolved = applyAtomicOperationsV2(game, candidate.operations).state;
    expect(resolved.players[actor].retreat).toContain(source);
    expect(resolved.players[enemy].retreat).toContain(target);
  });

  it("「蜘蛛宿敌」墓碑按敌方侧翼角色数舍弃双方卡组底，并获得等量 R", () => {
    const game = state();
    const actor = game.activePlayer;
    const enemy = (actor === 0 ? 1 : 0) as PlayerIndex;
    const source = place(game, actor, "vanguard", "SP01-058", { range: 0 });
    place(game, enemy, "flankLeft", "FLANK-A");
    place(game, enemy, "flankRight", "FLANK-B");
    const ownBottom = game.players[actor].deck.slice(-2);
    const enemyBottom = game.players[enemy].deck.slice(-2);
    const effect = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "spider-nemesis-tombstone-flanks")!;
    const resolved = applyAtomicOperationsV2(game, effect.buildOperations(game, actor, source, [])).state;
    expect(resolved.players[actor].retreat).toEqual(expect.arrayContaining(ownBottom));
    expect(resolved.players[enemy].retreat).toEqual(expect.arrayContaining(enemyBottom));
    expect(effectiveValueV2(resolved, source, "range")).toBe(2);
  });

  it("「基因反噬」结附人类并增幅；己方回合结束时宿主未攻击则裁剪宿主", () => {
    const game = state();
    const actor = game.activePlayer;
    const source = place(game, actor, "hand", "SP01-059");
    const host = place(game, actor, "vanguard", "HUMAN", { power: 2000, features: ["人类"] });
    const attach = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "genetic-backlash-attach")!;
    const attached = applyAtomicOperationsV2(game, attach.buildOperations(game, actor, source, [host])).state;
    expect(effectiveValueV2(attached, host, "power")).toBe(3000);
    const event = { type: "END_TRIGGERS_PROCESSED" as const, actor };
    const candidate = collectTriggeredEffectsV2(attached, [event]).find((item) => item.effectId === "genetic-backlash-end-banish")!;
    const resolved = applyAtomicOperationsV2(attached, candidate.operations).state;
    expect(resolved.players[actor].void).toContain(host);
    expect(resolved.players[actor].retreat).toContain(source);
  });

  it("「蜘蛛宿敌」蜥蜴展示基地盖卡后，只允许同 Lv 撤退区角色盖放基地", () => {
    const game = state();
    const actor = game.activePlayer;
    const source = place(game, actor, "vanguard", "SP01-060");
    const covered = place(game, actor, "covered", "COVER", { level: 3 });
    const target = place(game, actor, "retreat", "MATCH", { level: 3 });
    const event = { type: "BATTLE_BASE_MOVED" as const, actor, cardId: source, from: "base" as const, destination: "vanguard" as const };
    const candidate = collectTriggeredEffectsV2(game, [event]).find((item) => item.effectId === "spider-nemesis-lizard-move");
    expect(candidate).toBeDefined();
    const effect = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "spider-nemesis-lizard-move")!;
    expect(effect.validateTargets?.(game, actor, source, [covered, target])).toBeNull();
    const resolved = applyAtomicOperationsV2(game, effect.buildOperations(game, actor, source, [covered, target])).state;
    expect(resolved.players[actor].baseCovered).toContain(target);
  });

  it("「蜘蛛宿敌」底片先生从手牌进入侧翼并翻面全部基地，入场后持续封锁 Lv5 以上号召素材", () => {
    const game = state();
    const actor = game.activePlayer;
    const source = place(game, actor, "hand", "SP01-061", { level: 6 });
    const faceUp = place(game, actor, "base", "FACE-UP", { level: 1 });
    const covered = place(game, actor, "covered", "COVERED", { level: 1 });
    const arrival = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "spider-nemesis-negative-hand-arrival")!;
    const unequal = structuredClone(game);
    place(unequal, actor, "vanguard", "UNRELATED");
    expect(arrival.canActivate?.(unequal, actor, source)).toBe(true);
    place(unequal, actor, "covered", "EXTRA-BACK");
    expect(arrival.canActivate?.(unequal, actor, source)).toBe(false);
    expect(arrival.canActivate?.(game, actor, source)).toBe(true);
    const placed = applyAtomicOperationsV2(game, arrival.buildOperations(game, actor, source, ["zone:flankLeft"]));
    expect(placed.state.players[actor].field.flankLeft).toEqual([source]);
    expect(placed.state.players[actor].baseCovered).toContain(faceUp);
    expect(placed.state.players[actor].baseCards).toContain(covered);
    const lock = collectTriggeredEffectsV2(placed.state, placed.events).find((item) => item.effectId === "spider-nemesis-negative-payment-lock")!;
    const locked = applyAtomicOperationsV2(placed.state, lock.operations).state;
    expect(locked.usage.minimumSummonPaymentLevelBlockedThisTurn[actor]).toBe(5);

    const highPayment = place(locked, actor, "base", "HIGH-PAYMENT", { level: 5 });
    const summon = place(locked, actor, "hand", "LV5-SUMMON", { level: 5 });
    const result = executeCommandV2(locked, { actor, commandId: "blocked-payment", expectedRevision: locked.revision, command: { type: "SUMMON_CHARACTER", cardId: summon } });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("COST_MISMATCH");
    expect(locked.players[actor].baseCards).toContain(highPayment);

    // A level lock must never look at the hidden face of a covered payment card.
    locked.cards[faceUp].level = 5;
    locked.cards[covered].level = 3;
    locked.cards[summon].level = 4;
    const view = projectBattleViewV2(locked, actor, "test");
    expect(view.legalActions).toContainEqual(expect.objectContaining({
      type: "SUMMON_CHARACTER", cardId: summon, requiresPayment: true,
    }));
    const started = executeCommandV2(locked, {
      actor, commandId: "covered-payment", expectedRevision: locked.revision,
      command: { type: "SUMMON_CHARACTER", cardId: summon },
    });
    if (!started.ok) throw new Error(started.message);
    expect(started.state.decision?.choices).toEqual([covered, faceUp]);
    const paid = answer(started.state, [covered, faceUp]);
    expect(paid.state.players[actor].retreat).toEqual(expect.arrayContaining([covered, faceUp]));
  });

  it("「地狱之王」墨菲斯托保留献祭角色 Lv 上下文，抽牌后可选同 Lv 无效果角色入场", () => {
    const game = state();
    const actor = game.activePlayer;
    const source = place(game, actor, "base", "SP01-062", { level: 3, printedKeywords: ["unique"] });
    const human = place(game, actor, "hand", "HUMAN-COST", { level: 3, features: ["人类"] });
    const drawn = game.players[actor].deck[0];
    Object.assign(game.cards[drawn], { level: 3, hasEffectText: false });
    const activation = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "hell-lord-mephisto-banish-draw")!;
    const first = applyAtomicOperationsV2(game, activation.buildOperations(game, actor, source, [human]), source);
    expect(first.state.players[actor].void).toContain(human);
    expect(first.state.players[actor].hand).toContain(drawn);
    expect(first.state.usage.effectUseKeysThisTurn).toContain(`${source}:hell-lord-mephisto-banish-draw`);
    const drawEvent = first.events.find((event) => event.type === "TURN_CARDS_DRAWN")!;
    expect(drawEvent.type === "TURN_CARDS_DRAWN" && drawEvent.contextValue).toBe(3);
    const followup = collectTriggeredEffectsV2(first.state, first.events).find((item) => item.effectId === "hell-lord-mephisto-place")!;
    expect(followup.optional).toBe(true);
    expect(followup.targeting?.choices).toContain(drawn);
    const placement = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "hell-lord-mephisto-place")!;
    const resolved = applyAtomicOperationsV2(first.state, placement.buildOperations(first.state, actor, source, [drawn, "zone:rear"], { triggerEvent: drawEvent })).state;
    expect(resolved.players[actor].field.rear).toEqual([drawn]);
  });

  it("「蜘蛛战友」反毒液号召进场后可结附，使宿主自身效果失效并在离开后恢复", () => {
    const game = state();
    const actor = game.activePlayer;
    const enemy = (actor === 0 ? 1 : 0) as PlayerIndex;
    const source = place(game, actor, "vanguard", "SP01-067");
    const host = place(game, actor, "rear", "SP01-051", { printedKeywords: ["intercept", "unique"] });
    place(game, enemy, "vanguard", "ENEMY-LV1", { level: 1 });
    const summon = { type: "CHARACTER_SUMMONED" as const, actor, cardId: source, destination: "vanguard" as const, paymentCardIds: [], summonKind: "action" as const };
    const candidate = collectTriggeredEffectsV2(game, [summon]).find((item) => item.effectId === "spider-ally-anti-venom-attach")!;
    expect(candidate.optional).toBe(true);
    const effect = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "spider-ally-anti-venom-attach")!;
    const attached = applyAtomicOperationsV2(game, effect.buildOperations(game, actor, source, [host])).state;
    expect(isCardEffectSuppressedV2(attached, host)).toBe(true);
    expect(hasKeywordV2(attached, host, "intercept")).toBe(false);
    expect(hasKeywordV2(attached, host, "combo")).toBe(false);
    expect(hasKeywordV2(attached, host, "unique")).toBe(true);

    const detached = applyAtomicOperationsV2(attached, [{ kind: "DETACH", cardId: source, destination: "retreat" }]).state;
    expect(isCardEffectSuppressedV2(detached, host)).toBe(false);
    expect(hasKeywordV2(detached, host, "intercept")).toBe(true);
    expect(hasKeywordV2(detached, host, "combo")).toBe(true);
  });

  it.each([
    ["SP01-064", "dual-destiny", "vanguard"],
    ["SP01-064", "dual-destiny", "base"],
  ] as const)("%s（%s）在 %s 与蛛网宿主互换获得空袭，敌方回合开始换回后由新宿主获得拦截", (cardNo, prefix, zone) => {
    const actionId = `${prefix}-action-swap`;
    const turnId = `${prefix}-turn-swap`;
    expect(CARD_IMPLEMENTATIONS_V2.find((card) => card.cardNo === cardNo)?.effectIds).toEqual([actionId, turnId]);
    const records = effectRegistrySnapshotV2().filter((item) => item.cardNo === cardNo);
    expect(records).toHaveLength(2);
    for (const record of records) {
      expect(record.usage).toBe("turn_once");
      expect(Object.values(record.semanticContract.sources)).toEqual(Array(6).fill("declared"));
    }
    const game = state();
    const actor = game.activePlayer;
    const enemy: PlayerIndex = actor === 0 ? 1 : 0;
    const host = place(game, actor, zone, "WEB", { features: ["蛛网"] });
    const other = place(game, actor, "hand", "OTHER");
    const source = place(game, actor, "hand", cardNo);
    const attached = applyAtomicOperationsV2(game, [
      { kind: "ATTACH", cardId: other, hostCardId: host },
      { kind: "ATTACH", cardId: source, hostCardId: host },
    ]).state;
    const activate = (input: GameStateV2) => executeAuthoritativeCommandV2(input, {
      actor, commandId: "swap", expectedRevision: input.revision,
      command: { type: "ACTIVATE_EFFECT", sourceCardId: source, effectId: actionId },
    });
    const action = activate(attached);
    if (!action.ok) throw new Error(action.message);
    const moved = action.state;
    const zoneCards = (input: GameStateV2) => zone === "base" ? input.players[actor].baseCards : input.players[actor].field[zone];
    expect(zoneCards(moved)).toEqual([source]);
    expect(moved.attachments[source]).toEqual([other, host]);
    expect(moved.attachments[host]).toBeUndefined();
    expect(moved.usage.enteredThisTurn).toEqual(attached.usage.enteredThisTurn);
    expect(action.events.some((event) => event.type === "CHARACTER_PLACED")).toBe(false);
    expect(hasKeywordV2(moved, source, "airRaid")).toBe(true);
    expect(hasKeywordV2(moved, host, "airRaid")).toBe(false);
    expect(moved.usage.effectUseKeysThisTurn).toContain(`${source}:${actionId}`);
    const swappedBack = applyAtomicOperationsV2(moved, [{ kind: "SWAP_POSITIONS", cardIds: [source, host] }]).state;
    expect(activate(swappedBack).ok).toBe(false);

    const effectDraw = applyAtomicOperationsV2(moved, [{ kind: "DRAW", actor: enemy, count: 2 }], other);
    expect(collectTriggeredEffectsV2(effectDraw.state, effectDraw.events)).toHaveLength(0);
    expect(collectTriggeredEffectsV2(moved, [{ type: "TURN_CARDS_DRAWN", actor, count: 2 }])).toHaveLength(0);
    const turn = executeAuthoritativeCommandV2({
      ...moved, flow: { kind: "TURN_RESPONSE", actor, priority: actor },
      turnResponse: { priorityPlayer: actor, consecutivePasses: 1, responseSummoned: [false, false] },
    }, { actor, commandId: "pass", expectedRevision: moved.revision, command: { type: "PASS_PRIORITY" } });
    if (!turn.ok) throw new Error(turn.message);
    expect(turn.state.activePlayer).toBe(enemy);
    expect(hasKeywordV2(turn.state, source, "airRaid")).toBe(false);
    expect(turn.state.decision).toMatchObject({ actor, kind: "EFFECT_TARGETS", choices: [host], min: 1, max: 1 });
    const answer = executeAuthoritativeCommandV2(turn.state, {
      actor, commandId: "choose", expectedRevision: turn.state.revision,
      command: { type: "ANSWER_DECISION", decisionId: turn.state.decision!.id, cardIds: [host] },
    });
    if (!answer.ok) throw new Error(answer.message);
    expect(zoneCards(answer.state)).toEqual([host]);
    expect(answer.state.attachments[host]).toEqual([other, source]);
    expect(hasKeywordV2(answer.state, host, "intercept")).toBe(true);
    expect(hasKeywordV2(answer.state, source, "intercept")).toBe(false);
    expect(answer.state.usage.effectUseKeysThisTurn).toContain(`${source}:${turnId}`);
    const restored = applyAtomicOperationsV2(answer.state, [{ kind: "SWAP_POSITIONS", cardIds: [source, host] }]).state;
    expect(collectTriggeredEffectsV2(restored, turn.events)).toHaveLength(0);
  });

  it("SP01-064 不能从手牌、非蛛网宿主起动，替换失败也不获得空袭", () => {
    const game = state();
    const actor = game.activePlayer;
    const source = place(game, actor, "hand", "SP01-064");
    const host = place(game, actor, "vanguard", "OTHER");
    const action = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "dual-destiny-action-swap")!;
    expect(action.canActivate?.(game, actor, source)).toBe(false);
    const attached = applyAtomicOperationsV2(game, [{ kind: "ATTACH", cardId: source, hostCardId: host }]).state;
    expect(action.canActivate?.(attached, actor, source)).toBe(false);
    attached.cards[host].features = ["蛛网"];
    const operations = action.buildOperations(attached, actor, source, []);
    const removed = applyAtomicOperationsV2(attached, [{ kind: "DETACH", cardId: source, destination: "base" }]).state;
    expect(action.buildOperations(removed, actor, source, [])).toEqual([]);
    const resolved = applyAtomicOperationsV2(removed, operations);
    expect(resolved.trace.map((item) => item.succeeded)).toEqual([false, false, false]);
    expect(hasKeywordV2(resolved.state, source, "airRaid")).toBe(false);
    expect(resolved.state.usage.effectUseKeysThisTurn).toHaveLength(0);
  });

  it("反毒液抑制层统一阻止宿主的起动与触发效果", () => {
    const game = state();
    const actor = game.activePlayer;
    const activator = place(game, actor, "base", "SP01-069");
    const triggerSource = place(game, actor, "vanguard", "SP01-064");
    const antiA = place(game, actor, "rear", "SP01-067");
    const antiB = place(game, actor, "flankLeft", "SP01-067");
    game.attachments[activator] = [antiA];
    game.attachments[triggerSource] = [antiB];
    expect(queueActivatedEffectV2(game, actor, activator, "spider-companion-mary-jane")).toBeNull();
    const turnDraw = { type: "TURN_STARTED" as const, actor: (actor === 0 ? 1 : 0) as PlayerIndex };
    expect(collectTriggeredEffectsV2(game, [turnDraw]).some((item) => item.sourceCardId === triggerSource)).toBe(false);
  });

  it("「责任继承」战败后结附敌方低战力角色，令其战基移动并在有其他机械时盖伏", () => {
    const game = state();
    const actor = game.activePlayer;
    const enemy = (actor === 0 ? 1 : 0) as PlayerIndex;
    const source = place(game, actor, "retreat", "SP01-068", { features: ["机械"] });
    const host = place(game, enemy, "vanguard", "HOST", { power: 4000 });
    place(game, actor, "base", "OTHER-MACHINE", { features: ["机械"] });
    const battle = { type: "CHARACTER_BATTLE_RESOLVED" as const, attackerId: source, targetId: "winner", winnerCardId: "winner", defeatedCardIds: [source], tied: false };
    const first = collectTriggeredEffectsV2(game, [battle]).find((item) => item.effectId === "responsibility-inheritance-defeat")!;
    const attached = applyAtomicOperationsV2(game, first.targeting ? PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "responsibility-inheritance-defeat")!.buildOperations(game, actor, source, [host]) : first.operations);
    const second = collectTriggeredEffectsV2(attached.state, attached.events).find((item) => item.effectId === "responsibility-inheritance-attach")!;
    const resolved = applyAtomicOperationsV2(attached.state, second.operations).state;
    expect(resolved.players[enemy].baseCovered).toContain(host);
    expect(resolved.players[actor].retreat).toContain(source);
  });

  it("「蜘蛛伴侣」玛丽简从基地应对，强化蛛网角色后盖伏自身", () => {
    const game = state();
    const actor = game.activePlayer;
    const source = place(game, actor, "base", "SP01-069");
    const target = place(game, actor, "vanguard", "WEB", { power: 2000, range: 1, features: ["蛛网"] });
    const effect = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "spider-companion-mary-jane")!;
    const resolved = applyAtomicOperationsV2(game, effect.buildOperations(game, actor, source, [target])).state;
    expect(effectiveValueV2(resolved, target, "power")).toBe(2500);
    expect(effectiveValueV2(resolved, target, "range")).toBe(2);
    expect(resolved.players[actor].baseCovered).toContain(source);
  });

  it("「多元感应」结附先舍弃顶 3；己方蛛网进入虚空时可裁剪自身令其回场", () => {
    const game = state();
    const actor = game.activePlayer;
    const host = place(game, actor, "vanguard", "HOST");
    const source = place(game, actor, "hand", "SP01-070");
    const attached = applyAtomicOperationsV2(game, [{ kind: "ATTACH", cardId: source, hostCardId: host }]);
    const mill = collectTriggeredEffectsV2(attached.state, attached.events).find((item) => item.effectId === "multiverse-sense-attach-mill")!;
    const milled = applyAtomicOperationsV2(attached.state, mill.operations).state;
    expect(milled.players[actor].retreat).toHaveLength(3);
    const web = milled.players[actor].retreat[0];
    milled.cards[web].features = ["蛛网"];
    milled.cards[web].level = 3;
    const banished = applyAtomicOperationsV2(milled, [{ kind: "BANISH", cardIds: [web], sourceCardId: host }]);
    const candidate = collectTriggeredEffectsV2(banished.state, banished.events).find((item) => item.effectId === "multiverse-sense-void-return")!;
    const effect = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "multiverse-sense-void-return")!;
    const resolved = applyAtomicOperationsV2(banished.state, effect.buildOperations(banished.state, actor, source, [web, "zone:rear"], { triggerEvent: candidate.triggerEvent })).state;
    expect(resolved.players[actor].void).toContain(source);
    expect(resolved.players[actor].field.rear).toEqual([web]);
  });

  it("「毒液2099」应对结附人类并令敌方 Lv-3；宿主遭敌方减战力时按当前战力反噬", () => {
    const game = state();
    const actor = game.activePlayer;
    const enemy = (actor === 0 ? 1 : 0) as PlayerIndex;
    const source = place(game, actor, "hand", "SP01-071");
    const host = place(game, actor, "vanguard", "HUMAN", { power: 3000, features: ["人类"] });
    const target = place(game, enemy, "vanguard", "TARGET", { level: 5, power: 5000 });
    const attach = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "venom-2099-response-attach")!;
    const attached = applyAtomicOperationsV2(game, attach.buildOperations(game, actor, source, [host, target])).state;
    expect(effectiveValueV2(attached, target, "level")).toBe(2);
    const enemySource = place(attached, enemy, "base", "ENEMY-SOURCE");
    const reduced = applyAtomicOperationsV2(attached, [{ kind: "ADD_MODIFIER", modifier: { id: "enemy-down", sourceCardId: enemySource, targetCardId: host, type: "power", value: -500, duration: "turn" } }]);
    const retaliation = collectTriggeredEffectsV2(reduced.state, reduced.events).find((item) => item.effectId === "venom-2099-retaliation")!;
    const retaliated = applyAtomicOperationsV2(reduced.state, PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "venom-2099-retaliation")!.buildOperations(reduced.state, actor, source, [target])).state;
    expect(retaliation).toBeTruthy();
    expect(effectiveValueV2(retaliated, target, "power")).toBe(2500);
  });

  it("「头号黑粉」令符合条件的战区角色移动至基地后抽 1 张", () => {
    const game = state();
    const actor = game.activePlayer;
    const source = place(game, actor, "rear", "SP01-072");
    const target = place(game, actor, "vanguard", "WEB", { features: ["蛛网"] });
    const handBefore = game.players[actor].hand.length;
    const effect = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "top-hater-jameson-move")!;
    const resolved = applyAtomicOperationsV2(game, effect.buildOperations(game, actor, source, [target])).state;
    expect(resolved.players[actor].baseCards).toContain(target);
    expect(resolved.players[actor].hand).toHaveLength(handBefore + 1);
  });

  it("SP01-073～080 共 8 张完成实施登记，本段 11 个起动/触发效果进入注册表", () => {
    expect(CARD_IMPLEMENTATIONS_V2.filter((item) => /^SP01-0(?:7[3-9]|80)$/.test(item.cardNo))).toHaveLength(8);
    expect(PROMO_EFFECT_DEFINITIONS_SP01_V2.filter((item) => /^SP01-0(?:7[3-9]|80)$/.test(item.cardNo))).toHaveLength(11);
    expect(effectRegistrySnapshotV2().filter((item) => /^SP01-0(?:7[3-9]|80)$/.test(item.cardNo))).toHaveLength(11);
  });

  it("「蜘蛛宿敌」蝎子仅在敌方战区存在蛛网角色时持续失去 3000 战力", () => {
    const game = state(); const actor = game.activePlayer; const enemy = (actor === 0 ? 1 : 0) as PlayerIndex;
    const source = place(game, actor, "vanguard", "SP01-073", { power: 5000 });
    expect(effectiveValueV2(game, source, "power")).toBe(5000);
    place(game, enemy, "rear", "WEB", { features: ["蛛网"] });
    expect(effectiveValueV2(game, source, "power")).toBe(2000);
  });

  it("「终局烁灭」结附舍弃卡组顶 2 张，起动支付蛛网手牌后随机撤退敌方盖卡", () => {
    const game = state(); const actor = game.activePlayer; const enemy = (actor === 0 ? 1 : 0) as PlayerIndex;
    const host = place(game, actor, "vanguard", "HOST");
    const source = place(game, actor, "hand", "SP01-074");
    const attached = applyAtomicOperationsV2(game, [{ kind: "ATTACH", cardId: source, hostCardId: host }]);
    const mill = collectTriggeredEffectsV2(attached.state, attached.events).find((item) => item.effectId === "endgame-blip-attach")!;
    const milled = applyAtomicOperationsV2(attached.state, mill.operations).state;
    expect(milled.players[actor].retreat).toHaveLength(2);

    const actionSource = place(milled, actor, "rear", "SP01-074");
    const cost = place(milled, actor, "hand", "WEB-COST", { features: ["蛛网"] });
    const coveredA = place(milled, enemy, "covered", "COVER-A");
    const coveredB = place(milled, enemy, "covered", "COVER-B");
    const effect = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "endgame-blip-action")!;
    const resolved = applyAtomicOperationsV2(milled, effect.buildOperations(milled, actor, actionSource, [cost]), actionSource).state;
    expect(resolved.players[actor].retreat).toContain(cost);
    expect(resolved.players[enemy].retreat.filter((id) => id === coveredA || id === coveredB)).toHaveLength(1);
  });

  it("「蜘蛛宿敌」胡狼裁剪人类后，只允许同名角色从手牌或撤退区进入合法位置", () => {
    const game = state(); const actor = game.activePlayer;
    const source = place(game, actor, "rear", "SP01-075");
    const cost = place(game, actor, "hand", "HUMAN-COST", { name: "彼得·帕克", features: ["人类"] });
    const sameName = place(game, actor, "retreat", "SAME-NAME", { name: "彼得·帕克" });
    const activation = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "spider-nemesis-jackal-banish")!;
    const banished = applyAtomicOperationsV2(game, activation.buildOperations(game, actor, source, [cost]), source);
    const candidate = collectTriggeredEffectsV2(banished.state, banished.events).find((item) => item.effectId === "spider-nemesis-jackal-place")!;
    const follow = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "spider-nemesis-jackal-place")!;
    const context = { triggerEvent: banished.events.find((event) => event.type === "CARDS_BANISHED")! };
    expect(follow.validateTargets?.(banished.state, actor, source, [sameName, "zone:vanguard"], context)).toBeNull();
    const resolved = applyAtomicOperationsV2(banished.state, follow.buildOperations(banished.state, actor, source, [sameName, "zone:vanguard"], context), source).state;
    expect(candidate.optional).toBe(true);
    expect(resolved.players[actor].field.vanguard).toEqual([sameName]);
  });

  it("撤退区起动在满足条件时由己方投影开放，并能通过真实命令完成返场", () => {
    const game = state();
    const actor = game.activePlayer;
    const sourceCardId = place(game, actor, "retreat", "SP01-076");
    const effectId = "spider-nemesis-morbius-return";
    const action = { type: "ACTIVATE_EFFECT", sourceCardId, effectIds: [effectId] };
    const legal = (seat: PlayerIndex) => projectBattleViewV2(game, seat, "test").legalActions;
    expect(legal(actor)).not.toContainEqual(action);
    const human = place(game, actor, "vanguard", "TEST", { features: ["人类"] });
    expect(legal(actor)).toContainEqual(action);
    expect(legal(actor === 0 ? 1 : 0)).not.toContainEqual(action);
    const opened = executeAuthoritativeCommandV2(game, {
      actor, commandId: "retreat-action", expectedRevision: game.revision,
      command: { type: "ACTIVATE_EFFECT", sourceCardId, effectId },
    });
    if (!opened.ok) throw new Error(opened.message);
    const resolved = answer(opened.state, [human, "zone:vanguard"]).state;
    expect(resolved.players[actor].field.vanguard).toEqual([sourceCardId]);
    expect(resolved.players[actor].retreat).toContain(human);
    expect(projectBattleViewV2(resolved, actor, "test").legalActions).not.toContainEqual(action);
  });

  it("莫比亚斯以我方人类为代价返场并赋予攻击者强袭；朋克结附限制宿主只能攻击先锋", () => {
    const game = state(); const actor = game.activePlayer; const enemy = (actor === 0 ? 1 : 0) as PlayerIndex;
    const morbius = place(game, actor, "retreat", "SP01-076");
    const human = place(game, actor, "vanguard", "HUMAN", { features: ["人类"] });
    const returnEffect = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "spider-nemesis-morbius-return")!;
    const returned = applyAtomicOperationsV2(game, returnEffect.buildOperations(game, actor, morbius, [human, "zone:vanguard"]), morbius).state;
    const attacker = place(returned, enemy, "vanguard", "ATTACKER");
    const attacked = { type: "ATTACK_DECLARED" as const, actor: enemy, attackerId: attacker, target: { kind: "character" as const, cardId: morbius } };
    const assault = collectTriggeredEffectsV2(returned, [attacked]).find((item) => item.effectId === "spider-nemesis-morbius-assault")!;
    const granted = applyAtomicOperationsV2(returned, assault.operations, morbius).state;
    expect(hasKeywordV2(granted, attacker, "assault")).toBe(true);

    const punk = place(granted, enemy, "hand", "SP01-077");
    const attached = applyAtomicOperationsV2(granted, [{ kind: "ATTACH", cardId: punk, hostCardId: attacker }]).state;
    expect(promoAttackTargetRestrictionV2(attached, attacker, { kind: "breach", zone: "rear" }, (id) => effectiveValueV2(attached, id, "level"))).toContain("先锋");
    expect(promoAttackTargetRestrictionV2(attached, attacker, { kind: "breach", zone: "vanguard" }, (id) => effectiveValueV2(attached, id, "level"))).toBeNull();
  });

  it("梅姨盖放撤退区蛛网；格温阻止低 Lv 宿主成为号召素材并在被裁剪后压制敌方", () => {
    const game = state(); const actor = game.activePlayer; const enemy = (actor === 0 ? 1 : 0) as PlayerIndex;
    const may = place(game, actor, "base", "SP01-078");
    const web = place(game, actor, "retreat", "WEB", { features: ["蛛网"] });
    const mayEffect = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "mind-harbor-may")!;
    const covered = applyAtomicOperationsV2(game, mayEffect.buildOperations(game, actor, may, [web]), may).state;
    expect(covered.players[actor].baseCovered).toEqual(expect.arrayContaining([may, web]));

    const host = place(covered, actor, "vanguard", "LOW-HOST", { level: 3 });
    const gwen = place(covered, actor, "hand", "SP01-079");
    const attached = applyAtomicOperationsV2(covered, [{ kind: "ATTACH", cardId: gwen, hostCardId: host }]).state;
    expect(promoSummonPaymentForbiddenV2(attached, host, (id) => effectiveValueV2(attached, id, "level"))).toBe(true);
    const target = place(attached, enemy, "vanguard", "TARGET", { power: 3000 });
    const banished = applyAtomicOperationsV2(attached, [{ kind: "BANISH", cardIds: [gwen], sourceCardId: gwen }]);
    const pressure = collectTriggeredEffectsV2(banished.state, banished.events).find((item) => item.effectId === "spider-companion-gwen-void")!;
    const reduced = applyAtomicOperationsV2(banished.state, PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "spider-companion-gwen-void")!.buildOperations(banished.state, actor, gwen, [target]), gwen).state;
    expect(pressure.targeting?.choices).toContain(target);
    expect(effectiveValueV2(reduced, target, "power")).toBe(2000);
  });

  it("惊悚号召到战区或基地时，分别把敌方低 Lv 角色移向另一侧区域", () => {
    const fieldGame = state(); const actor = fieldGame.activePlayer; const enemy = (actor === 0 ? 1 : 0) as PlayerIndex;
    const fieldSource = place(fieldGame, actor, "vanguard", "SP01-080");
    const enemyBattle = place(fieldGame, enemy, "rear", "ENEMY-BATTLE", { level: 3 });
    const fieldEvent = { type: "CHARACTER_SUMMONED" as const, actor, cardId: fieldSource, destination: "vanguard" as const, paymentCardIds: [], summonKind: "action" as const };
    const fieldCandidate = collectTriggeredEffectsV2(fieldGame, [fieldEvent]).find((item) => item.effectId === "spider-nemesis-shocker-field")!;
    const fieldResolved = applyAtomicOperationsV2(fieldGame, PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "spider-nemesis-shocker-field")!.buildOperations(fieldGame, actor, fieldSource, [enemyBattle]), fieldSource).state;
    expect(fieldCandidate.optional).toBe(true);
    expect(fieldResolved.players[enemy].baseCards).toContain(enemyBattle);

    const baseGame = state(); const baseActor = baseGame.activePlayer; const baseEnemy = (baseActor === 0 ? 1 : 0) as PlayerIndex;
    const baseSource = place(baseGame, baseActor, "base", "SP01-080");
    const enemyBase = place(baseGame, baseEnemy, "base", "ENEMY-BASE", { level: 2 });
    const baseEvent = { type: "CHARACTER_SUMMONED" as const, actor: baseActor, cardId: baseSource, destination: "base" as const, paymentCardIds: [], summonKind: "action" as const };
    const baseCandidate = collectTriggeredEffectsV2(baseGame, [baseEvent]).find((item) => item.effectId === "spider-nemesis-shocker-base")!;
    const baseEffect = PROMO_EFFECT_DEFINITIONS_SP01_V2.find((item) => item.effectId === "spider-nemesis-shocker-base")!;
    const context = { triggerEvent: baseEvent };
    expect(baseEffect.validateTargets?.(baseGame, baseActor, baseSource, [enemyBase, "zone:rear"], context)).toBeNull();
    const baseResolved = applyAtomicOperationsV2(baseGame, baseEffect.buildOperations(baseGame, baseActor, baseSource, [enemyBase, "zone:rear"], context), baseSource).state;
    expect(baseCandidate.optional).toBe(true);
    expect(baseResolved.players[baseEnemy].field.rear).toEqual([enemyBase]);
  });
});
