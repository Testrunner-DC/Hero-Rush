import { afterEach, describe, expect, it } from "vitest";
import type { Card } from "../../types/card";
import {
  advanceAutomaticFlowV2,
  ATOMIC_OPERATION_CATALOG_V2,
  applyAtomicOperationsV2,
  applyStateBasedActionsV2,
  assertReplayEquivalentV2,
  clearEffectRegistryForTestsV2,
  collectTriggeredEffectsV2,
  implementedEffectIdsForCardInstanceV2,
  createGameV2,
  effectiveValueV2,
  executeAuthoritativeCommandV2,
  hashStateV2,
  projectBattleViewV2,
  projectObserverBattleViewV2,
  registerEffectV2,
  registerPromoEffectsEb01V2,
  rebuildGameV2,
  validateStateInvariantsV2,
  validateAtomicOperationsV2,
} from "../index";
import { eventOf } from "../effects/selectors";
import type { AcceptedJournalEntryV2, CreateGameInputV2, GameCommandV2, GameStateV2, PlayerIndex } from "../index";

function definition(id: string, type: 1 | 2): Card {
  return {
    id, card_no: id, name: id, card_type: type, card_type_name: "测试", cost: 1, cost_name: "1",
    attribute: 1, attribute_name: "测试", attribute_color: "#000", pp_value: null, dp_value: null,
    power: type === 1 ? "1000" : null, signal_color: null, signal_color_text: null,
    feature: null, feature_text: null, effect: type === 1 ? "测试效果" : "", package: "TEST",
    package_short: "T", rarity: 1, rarity_code: "C", rarity_cn: "普通", rarity_color: "#000",
    image_url: `/cards/${id}.png`, r: 1,
  };
}

function fixtureInput(): CreateGameInputV2 {
  const main0 = Array.from({ length: 50 }, (_, index) => `A-${index}`);
  const rush0 = Array.from({ length: 9 }, (_, index) => `AR-${index}`);
  const main1 = Array.from({ length: 50 }, (_, index) => `B-${index}`);
  const rush1 = Array.from({ length: 9 }, (_, index) => `BR-${index}`);
  return {
    matchId: "m4", seed: "m4", cardDefinitions: [
      ...main0.map((id) => definition(id, 1)), ...rush0.map((id) => definition(id, 2)),
      ...main1.map((id) => definition(id, 1)), ...rush1.map((id) => definition(id, 2)),
    ],
    players: [{ name: "A", mainDeck: main0, rushDeck: rush0 }, { name: "B", mainDeck: main1, rushDeck: rush1 }],
  };
}

function submit(state: GameStateV2, actor: PlayerIndex, command: GameCommandV2) {
  return executeAuthoritativeCommandV2(state, {
    actor, commandId: `m4-${state.revision}`, expectedRevision: state.revision, command,
  });
}

function actionState(): GameStateV2 {
  let state = createGameV2(fixtureInput());
  for (let index = 0; index < 2; index += 1) {
    const actor = state.decision?.actor;
    if (actor === undefined) throw new Error("missing mulligan");
    const result = submit(state, actor, { type: "SUBMIT_MULLIGAN", cardIds: [] });
    if (!result.ok) throw new Error(result.message);
    state = result.state;
  }
  return state;
}

function expectDecisionReconnectStable(state: GameStateV2, actor: PlayerIndex): void {
  const restored = JSON.parse(JSON.stringify(state)) as GameStateV2;
  const stateHash = hashStateV2(state);
  expect(hashStateV2(restored)).toBe(stateHash);
  expect(validateStateInvariantsV2(restored)).toEqual([]);
  const other: PlayerIndex = actor === 0 ? 1 : 0;
  const actorView = projectBattleViewV2(restored, actor, stateHash);
  const otherView = projectBattleViewV2(restored, other, stateHash);
  expect(actorView.pendingDecision?.kind).toBe(state.decision?.kind);
  expect(actorView.availableActions).toEqual(state.decision?.kind === "EFFECT_TARGETS"
    && state.decision.continuation.kind === "RESUME_EFFECT_TARGETS"
    ? ["ANSWER_DECISION", "CANCEL_EFFECT_TARGETS"]
    : ["ANSWER_DECISION"]);
  expect(otherView.pendingDecision).toBeNull();
  expect(otherView.decisionCards).toEqual([]);
  expect(otherView.availableActions).toEqual([]);
  expect(actorView.players[other].hand).toEqual([]);
  expect(otherView.players[actor].hand).toEqual([]);
}

afterEach(() => clearEffectRegistryForTestsV2());

describe("304.1 同一时点的嵌套触发", () => {
  function runChain() {
    const input = fixtureInput();
    let state = createGameV2(input);
    const journal: AcceptedJournalEntryV2[] = [];
    function accept(actor: PlayerIndex, command: GameCommandV2) {
      const envelope = { actor, commandId: `chain-${state.revision}`, expectedRevision: state.revision, command };
      const result = executeAuthoritativeCommandV2(state, envelope);
      if (!result.ok) throw new Error(result.message);
      journal.push({ ...envelope, stateHash: result.stateHash });
      state = JSON.parse(JSON.stringify(result.state));
      if (command.type !== "SUBMIT_MULLIGAN" && state.decision) {
        expectDecisionReconnectStable(state, state.decision.actor);
        const view = projectBattleViewV2(state, state.decision.actor, result.stateHash);
        expect(JSON.stringify(view.pendingDecision)).not.toMatch(/remainingEffects|afterOrder|orderedBefore/);
      }
      return result.events;
    }
    for (let i = 0; i < 2; i++) accept(state.decision!.actor, { type: "SUBMIT_MULLIGAN", cardIds: [] });
    const actor = state.activePlayer;
    const [source, base] = state.players[actor].hand;
    const cardNo = state.cards[source].cardNo;
    const top = state.players[actor].deck[1]; // 首张由基地部署抽走，下一张才由触发效果抽走。
    registerEffectV2({
      cardNo, effectId: "draw", trigger: "BASE_DEPLOYED", sourceZones: ["hand"],
      buildOperations: () => [{ kind: "DRAW", actor, count: 1 }],
    });
    registerEffectV2({
      cardNo, effectId: "later", trigger: "BASE_DEPLOYED", sourceZones: ["hand"], optional: true,
      buildOperations: () => [],
    });
    function answer(cardIds?: string[]) {
      const decision = state.decision!;
      return accept(decision.actor, { type: "ANSWER_DECISION", decisionId: decision.id, cardIds: cardIds ?? decision.choices });
    }
    return {
      get state() { return state; }, actor, source, cardNo, top, answer,
      start() { accept(actor, { type: "DEPLOY_BASE", cardId: base }); answer(); },
      checkReplay() { assertReplayEquivalentV2(state, rebuildGameV2(input, journal)); },
    };
  }

  it("抽牌引出的弃牌先于外层选发，决策可恢复且不漏触发或二次触发", () => {
    const chain = runChain();
    registerEffectV2({
      cardNo: chain.cardNo, effectId: "discard", trigger: "TURN_CARDS_DRAWN", sourceZones: ["hand"],
      eventFilter: (_s, _p, _id, ctx) => ctx?.triggerEvent?.type === "TURN_CARDS_DRAWN" && ctx.triggerEvent.sourceCardId === chain.source,
      targeting: (s, p) => ({ choices: s.players[p].hand, min: 1, max: 1, prompt: "弃一张牌" }),
      buildOperations: (_s, _p, _id, ids) => [{ kind: "DISCARD", cardIds: [...ids] }],
    });
    chain.start();
    expect(chain.state.decision?.kind).toBe("EFFECT_TARGETS");
    expect(chain.state.decision?.choices).toContain(chain.top);
    chain.answer([chain.top]);
    expect(chain.state.players[chain.actor].retreat).toContain(chain.top);
    expect(chain.state.decision).toMatchObject({ kind: "OPTIONAL_EFFECT", continuation: { effect: { effectId: "later" } } });
    chain.answer(["resolve"]);
    expect(chain.state.decision).toBeNull();
    expect(new Set(chain.state.effects.resolvedEffectIds).size).toBe(3);
    chain.checkReplay();
  });

  it("内层两方分别排序，恢复外层已排定的效果时不重排", () => {
    const chain = runChain();
    const other = chain.actor === 0 ? 1 : 0;
    for (const seat of [chain.actor, other]) {
      const source = chain.state.players[seat].hand[0];
      for (const effectId of [`a${seat}`, `b${seat}`]) registerEffectV2({
        cardNo: chain.state.cards[source].cardNo, effectId, trigger: "TURN_CARDS_DRAWN", sourceZones: ["hand"],
        eventFilter: (_s, _p, _id, ctx) => ctx?.triggerEvent?.type === "TURN_CARDS_DRAWN" && ctx.triggerEvent.sourceCardId === chain.source,
        buildOperations: () => [],
      });
    }
    chain.start();
    expect(chain.state.decision).toMatchObject({ kind: "ORDER_TRIGGERS", actor: chain.actor });
    const prompt = chain.state.decision!;
    const answer = { type: "ANSWER_DECISION", decisionId: prompt.id, cardIds: prompt.choices } as const;
    expect(submit(chain.state, other, answer)).toMatchObject({ ok: false, code: "NOT_DECISION_ACTOR" });
    expect(submit(chain.state, chain.actor, { ...answer, decisionId: "old" })).toMatchObject({ ok: false, code: "STALE_DECISION" });
    expect(submit(chain.state, chain.actor, { ...answer, cardIds: [prompt.choices[0], prompt.choices[0]] }).ok).toBe(false);
    chain.answer([...chain.state.decision!.choices].reverse());
    expect(chain.state.decision).toMatchObject({ kind: "ORDER_TRIGGERS", actor: other });
    const events = chain.answer();
    expect(events.flatMap(e => e.type === "EFFECT_PRESENTED" ? [e.effectId] : []))
      .toEqual([`b${chain.actor}`, `a${chain.actor}`, `a${other}`, `b${other}`]);
    expect(chain.state.decision?.kind).toBe("OPTIONAL_EFFECT");
    chain.answer(["skip"]);
    expect(chain.state.decision).toBeNull();
    expect(new Set(chain.state.effects.resolvedEffectIds).size).toBe(5);
    chain.checkReplay();
  });

  it("新加入手牌的卡也能响应原时点，旧手牌不会重复触发", () => {
    const chain = runChain();
    registerEffectV2({
      cardNo: chain.state.cards[chain.top].cardNo, effectId: "new-hand", trigger: "BASE_DEPLOYED",
      sourceZones: ["hand"], optional: true, buildOperations: () => [],
    });
    chain.start();
    expect(chain.state.players[chain.actor].hand).toContain(chain.top);
    expect(chain.state.effects.resolvedEffectIds).toHaveLength(1);
    expect(chain.state.decision).toMatchObject({ kind: "OPTIONAL_EFFECT", continuation: { effect: { effectId: "new-hand" } } });
    chain.answer(["resolve"]);
    expect(chain.state.decision).toMatchObject({ kind: "OPTIONAL_EFFECT", continuation: { effect: { effectId: "later" } } });
    chain.answer(["skip"]);
    expect(chain.state.decision).toBeNull();
    chain.checkReplay();
  });

  it("304.1.g.4 规则展示不触发卡效且旧回放中的真实展示仍获得同一个触发编号", () => {
    const state = actionState();
    const actor = state.activePlayer;
    const [source] = state.players[actor].hand;
    registerEffectV2({
      cardNo: state.cards[source].cardNo, effectId: "on-reveal", trigger: "CARDS_REVEALED", sourceZones: ["hand"],
      buildOperations: () => [],
    });
    const reveal = { type: "CARDS_REVEALED" as const, cards: [{ instanceId: source, definitionId: state.cards[source].definitionId }] };
    const notice = { ...reveal, presentationOnly: true as const };
    const legacy = collectTriggeredEffectsV2(state, [reveal]);
    expect(legacy).toHaveLength(1);
    expect(collectTriggeredEffectsV2(state, [notice])).toEqual([]);
    expect(collectTriggeredEffectsV2(state, [notice, reveal])).toEqual(legacy);
  });

  it.each([true, false])("循环触发拒绝整条命令，原对局与哈希不变（选发 %s）", optional => {
    const initial = actionState();
    const actor = initial.activePlayer;
    const [source, base] = initial.players[actor].hand;
    const cardNo = initial.cards[source].cardNo;
    for (const trigger of ["BASE_DEPLOYED", "CARDS_REVEALED"] as const) registerEffectV2({
      cardNo, effectId: trigger, trigger, sourceZones: ["hand"], optional: trigger === "BASE_DEPLOYED" && optional,
      buildOperations: () => [{ kind: "REVEAL", cardIds: [source] }],
    });
    const deploy = { type: "DEPLOY_BASE", cardId: base } as const;
    const start = optional ? submit(initial, actor, deploy) : null;
    if (start && !start.ok) throw new Error(start.message);
    const state = start?.state ?? initial;
    const before = hashStateV2(state);
    const result = submit(state, actor, optional
      ? { type: "ANSWER_DECISION", decisionId: state.decision!.id, cardIds: ["resolve"] }
      : deploy);
    expect(result).toMatchObject({ ok: false, code: "EFFECT_LOOP_LIMIT", stateHash: before, currentRevision: state.revision });
    expect(hashStateV2(state)).toBe(before);
  });

  it("排队时在手牌、处理前已被舍弃的来源不再弹出手牌选发", () => {
    const chain = runChain();
    registerEffectV2({
      cardNo: chain.cardNo, effectId: "leave-hand", trigger: "TURN_CARDS_DRAWN", sourceZones: ["hand"],
      eventFilter: (_s, _p, _id, ctx) => ctx.triggerEvent?.type === "TURN_CARDS_DRAWN" && ctx.triggerEvent.sourceCardId === chain.source,
      buildOperations: () => [{ kind: "DISCARD", cardIds: [chain.source] }],
    });
    chain.start();
    expect(chain.state.players[chain.actor].retreat).toContain(chain.source);
    expect(chain.state.decision).toBeNull();
    chain.checkReplay();
  });
});

describe("V2 M4 效果运行时骨架", () => {
  it("查看对局不构造效果操作，观战也不检查玩家私有的起动条件", () => {
    const state = actionState();
    const actor = state.activePlayer;
    const sourceCardId = state.players[actor].hand[0];
    const cardNo = state.cards[sourceCardId].cardNo;
    let checked = 0;
    let built = 0;
    registerEffectV2({
      cardNo, effectId: "ready", activation: "action", sourceZones: ["hand"],
      canActivate: (_, __, id) => { checked++; return id === sourceCardId; },
      buildOperations: () => { built++; return []; },
    });
    registerEffectV2({
      cardNo, effectId: "missing", activation: "action", sourceZones: ["hand"],
      targeting: () => ({ choices: [sourceCardId, sourceCardId, "missing"], min: 2, max: 2, prompt: "选择两张牌" }),
      buildOperations: () => { built++; return []; },
    });
    const before = hashStateV2(state);
    for (const role of ["public", "referee", "admin"] as const) {
      const observer = projectObserverBattleViewV2(state, role, before);
      expect(observer.legalActions).toEqual([]);
      expect(observer.players[actor].hand.length > 0).toBe(role !== "public");
    }
    expect(checked).toBe(0);
    const view = projectBattleViewV2(state, actor, before);
    expect(view.legalActions.filter(a => a.type === "ACTIVATE_EFFECT")).toEqual([
      { type: "ACTIVATE_EFFECT", sourceCardId, effectIds: ["ready"] },
    ]);
    expect(checked).toBeGreaterThan(0);
    expect(built).toBe(0);
    expect(hashStateV2(state)).toBe(before);
    expect(submit(state, actor, { type: "ACTIVATE_EFFECT", sourceCardId, effectId: "missing" }).ok).toBe(false);
    expect(submit(state, actor, { type: "ACTIVATE_EFFECT", sourceCardId, effectId: "ready" }).ok).toBe(true);
    expect(built).toBe(1);
  });

  it("按事件和卡号检索，复制能力保持全局顺序、座次、事件编号，重复复制不重入", () => {
    const s = actionState();
    const actor = s.activePlayer;
    const source = s.players[actor].hand[0];
    const other = s.players[1 - actor].hand[0];
    const printed = s.cards[source].cardNo;
    const copied = s.cards[other].cardNo;
    clearEffectRegistryForTestsV2();
    for (const [cardNo, effectId] of [[copied, "copy-z"], [printed, "native"], [copied, "copy-a"]]) {
      registerEffectV2({ cardNo, effectId, sourceZones: ["hand"], trigger: "END_TRIGGERS_PROCESSED", buildOperations: () => [] });
    }
    s.effectCopies = ["first", "again"].map(id => ({
      id, sourceCardId: other, targetCardId: source, copiedFromCardId: other, copiedCardNo: copied, duration: "turn" as const,
    }));
    const read = () => collectTriggeredEffectsV2(s, [
      { type: "MULLIGAN_SUBMITTED", actor, replacedCount: 0 },
      { type: "END_TRIGGERS_PROCESSED", actor },
    ]);
    const result = read();
    expect(result.map(item => [item.sourceCardId, item.effectId])).toEqual([
      [source, "copy-z"], [source, "native"], [source, "copy-a"], [other, "copy-z"], [other, "copy-a"],
    ]);
    expect(result[0].id).toBe("trigger:" + s.revision + ":1:" + s.effects.resolvedEffectIds.length);
    // Replacing a registration must invalidate both indexes, including warm lookups.
    expect(implementedEffectIdsForCardInstanceV2(s, source)).toEqual([]);
    registerEffectV2({ cardNo: copied, effectId: "copy-z", activation: "action", buildOperations: () => [] });
    expect(read().map(item => item.effectId)).toEqual(["native", "copy-a", "copy-a"]);
    expect(implementedEffectIdsForCardInstanceV2(s, source)).toEqual(["copy-z"]);
    clearEffectRegistryForTestsV2();
    expect(read()).toEqual([]);
    expect(implementedEffectIdsForCardInstanceV2(s, source)).toEqual([]);
  });

  it("明置进基地和战区共用入场限制，场上移动与盖放不新增限制", () => {
    const s = actionState();
    const actor = s.activePlayer;
    const [id, covered, moved] = s.players[actor].hand;
    s.players[actor].hand = s.players[actor].hand.filter(card => card !== moved);
    s.players[actor].field.rear.push(moved);
    const placed = applyAtomicOperationsV2(s, [
      { kind: "MOVE_TO_BASE", cardId: id, face: "up" },
      { kind: "MOVE_TO_BASE", cardId: covered, face: "down" },
      { kind: "MOVE_TO_BASE", cardId: moved, face: "up" },
      { kind: "MOVE_BATTLE_BASE", cardId: id, destination: "rear" },
    ]);
    expect(placed.state.usage.enteredThisTurn).toEqual([id]);
    expect(placed.trace.map(step => step.succeeded)).toEqual([true, true, true, true]);
    expect(placed.state.usage.movedCardIds).toEqual([]);
    expect(placed.state.players[actor].field.rear).toEqual([id]);
    expect(placed.events.filter(e => e.type === "CHARACTER_PLACED")).toEqual([
      { type: "CHARACTER_PLACED", actor, cardId: id, destination: "base", placementKind: "effect" },
    ]);
  });

  it("未指定虚空来源时，普通撤退不能把虚空区卡牌移走", () => {
    const s = actionState();
    const p = s.players[s.activePlayer];
    const id = p.hand.shift()!;
    p.void.push(id);
    const blocked = applyAtomicOperationsV2(s, [{ kind: "RETREAT", cardIds: [id] }]);
    expect(blocked.trace[0].succeeded).toBe(false);
    expect(blocked.state.players[s.activePlayer].void).toContain(id);
    const invalid = applyAtomicOperationsV2(s, [{ kind: "RETREAT", fromZone: "void", cardIds: [id, p.hand[0]] }]);
    expect(invalid.trace[0].succeeded).toBe(false);
    expect(invalid.state.players[s.activePlayer].void).toContain(id);
    expect(invalid.events).toEqual([]);
  });

  it("公开稳定的原子目录、参数校验和逐步执行轨迹", () => {
    const state = actionState();
    expect(ATOMIC_OPERATION_CATALOG_V2.map((atom) => atom.kind)).toEqual([
      "DRAW", "DISCARD", "DISCARD_DECK_TOP", "BANISH_DECK_TOP", "REVEAL_RANDOM_HAND", "RETREAT_RANDOM_BASE_COVERED", "COVER_RANDOM_HAND", "RETREAT", "BANISH", "MOVE_TO_BASE", "PLACE_FIELD", "COVER", "REVEAL", "FLIP_BASE_FACE_UP", "MOVE_TO_DECK_BOTTOM", "MOVE_TO_DECK_TOP", "MOVE_FIELD", "MOVE_BATTLE_BASE", "RETURN_TO_HAND", "MOVE_TO_HAND", "SWAP_POSITIONS", "ADD_MODIFIER", "REMOVE_MODIFIER", "GRANT_KEYWORD", "REMOVE_KEYWORD", "ATTACH", "DETACH", "MARK_EFFECT_USED", "FORBID_SUMMON_PAYMENT", "FORBID_HIGH_LEVEL_SUMMON_PAYMENT", "FORBID_MOVE", "REORDER_DECK_CARDS", "GRANT_COPIED_EFFECTS", "GRANT_ADDITIONAL_CHARACTER_ATTACK", "REDIRECT_ATTACK_TARGET", "SKIP_BATTLE_PHASE", "BANISH_RANDOM_COVERED", "GRANT_ACTIVATION", "GRANT_EXTRA_ATTACK", "AMPLIFY_POWER_LOSS", "LOSE_KEYWORD", "FORBID_ATTACK",
    ]);
    expect(validateAtomicOperationsV2(state, [{ kind: "DRAW", actor: state.activePlayer, count: 0 }])).toContain(
      "原子 1（DRAW）：抽牌数量必须是正整数",
    );
    const result = applyAtomicOperationsV2(state, [{ kind: "DRAW", actor: state.activePlayer, count: 1 }]);
    expect(result.trace).toEqual([expect.objectContaining({ index: 0, kind: "DRAW", validationIssues: [] })]);
    expect(result.trace[0].emittedEvents).toContain("TURN_CARDS_DRAWN");
  });

  it.each(["deck", "rushDeck"] as const)("%s 中的卡只能用 MOVE_TO_HAND 加入手牌，RETURN_TO_HAND 会阻断依赖操作", (zone) => {
    const state = actionState();
    const actor = state.activePlayer;
    const player = state.players[actor];
    const cardId = player[zone][0];
    const blocked = applyAtomicOperationsV2(state, [
      { kind: "RETURN_TO_HAND", cardIds: [cardId] },
      { kind: "DRAW", actor, count: 1, requiresPreviousSuccess: true },
    ]);
    expect(blocked.state.players).toEqual(state.players);
    expect(blocked.events).toEqual([]);
    expect(blocked.trace).toMatchObject([
      { index: 0, kind: "RETURN_TO_HAND", succeeded: false, validationIssues: [], emittedEvents: [] },
      { index: 1, kind: "DRAW", succeeded: false, validationIssues: [expect.stringContaining("前段未完整成功")], emittedEvents: [] },
    ]);

    const moved = applyAtomicOperationsV2(state, [
      { kind: "MOVE_TO_HAND", cardIds: [cardId], sourceCardId: player.hand[0] },
    ]);
    expect(moved.state.players[actor][zone]).toEqual(player[zone].slice(1));
    expect(moved.state.players[actor].hand).toEqual([...player.hand, cardId]);
    expect(moved.events).toEqual([{ type: "CARDS_RETURNED_TO_HAND", cardIds: [cardId], sourceCardId: player.hand[0] }]);
    expect(moved.trace).toMatchObject([
      { index: 0, kind: "MOVE_TO_HAND", succeeded: true, validationIssues: [], emittedEvents: ["CARDS_RETURNED_TO_HAND"] },
    ]);
    expect(validateStateInvariantsV2(moved.state)).toEqual([]);
  });

  it.each(["RETURN_TO_HAND", "MOVE_TO_HAND"] as const)("%s 整批校验目标，宿主及结附卡分别回到拥有者手牌且只产生一次事件", (kind) => {
    const state = structuredClone(actionState());
    const [first, second] = state.players;
    const host = first.deck.shift()!;
    const attached = second.deck.shift()!;
    first.field.vanguard = [host];
    state.attachments[host] = [attached];
    const invalid = applyAtomicOperationsV2(state, [{ kind, cardIds: [host, first.hand[0]] }]);
    expect(invalid.state.players).toEqual(state.players);
    expect(invalid.state.attachments).toEqual(state.attachments);
    expect(invalid.events).toEqual([]);
    expect(invalid.trace).toMatchObject([{ kind, succeeded: false, emittedEvents: [] }]);

    const moved = applyAtomicOperationsV2(state, [{ kind, cardIds: [host] }]);
    expect(moved.state.players[0].field.vanguard).toEqual([]);
    expect(moved.state.attachments).toEqual({});
    expect(moved.state.players[0].hand).toEqual([...first.hand, host]);
    expect(moved.state.players[1].hand).toEqual([...second.hand, attached]);
    expect(moved.events).toEqual([{ type: "CARDS_RETURNED_TO_HAND", cardIds: [host, attached] }]);
    expect(moved.trace).toMatchObject([{ kind, succeeded: true, emittedEvents: ["CARDS_RETURNED_TO_HAND"] }]);
    expect(validateStateInvariantsV2(moved.state)).toEqual([]);
  });

  it.each(["RETURN_TO_HAND", "MOVE_TO_HAND"] as const)("%s 先过滤免疫角色，仅记录实际移动的目标", (kind) => {
    const state = structuredClone(actionState());
    const [first, second] = state.players;
    const source = first.hand[0];
    const protectedId = second.deck.shift()!;
    const other = second.deck.shift()!;
    state.cards[protectedId].cardNo = "BP01-062";
    second.baseCards = [protectedId, other];
    const result = applyAtomicOperationsV2(state, [
      { kind, cardIds: [protectedId, other] },
      { kind, cardIds: [protectedId] },
    ], source);
    expect(result.state.players[1].baseCards).toEqual([protectedId]);
    expect(result.state.players[1].hand).toEqual([...second.hand, other]);
    expect(result.events).toEqual([{ type: "CARDS_RETURNED_TO_HAND", cardIds: [other] }]);
    expect(result.trace).toMatchObject([
      { kind, succeeded: true, partial: true, emittedEvents: ["CARDS_RETURNED_TO_HAND"] },
      { kind, succeeded: false, validationIssues: ["目标免疫该角色卡效果"], emittedEvents: [] },
    ]);
  });

  it("未登记效果以稳定错误码拒绝，且不改变 stateHash", () => {
    const state = actionState();
    const actor = state.activePlayer;
    const sourceCardId = state.players[actor].hand[0];
    const before = hashStateV2(state);
    const result = submit(state, actor, { type: "ACTIVATE_EFFECT", sourceCardId, effectId: "missing" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("EFFECT_NOT_IMPLEMENTED");
    expect(hashStateV2(state)).toBe(before);
  });

  it("登记效果进入序列化队列，经原子操作结算并记录已解析实例", () => {
    const state = actionState();
    const actor = state.activePlayer;
    const sourceCardId = state.players[actor].hand[0];
    const cardNo = state.cards[sourceCardId].cardNo;
    registerEffectV2({
      cardNo,
      effectId: "self-power",
      activation: "action",
      buildOperations: (_state, _actor, source) => [{
        kind: "ADD_MODIFIER",
        modifier: {
          id: `modifier:${source}`,
          sourceCardId: source,
          targetCardId: source,
          type: "power",
          value: 1500,
          duration: "turn",
        },
      }],
    });
    const result = submit(state, actor, { type: "ACTIVATE_EFFECT", sourceCardId, effectId: "self-power" });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(effectiveValueV2(result.state, sourceCardId, "power")).toBe(2500);
    expect(result.state.effects.queue).toEqual([]);
    expect(result.state.effects.resolving).toBe(false);
    expect(result.state.effects.resolvedEffectIds).toHaveLength(1);
    expect(result.events.map((event) => event.type)).toEqual(["EFFECT_QUEUED", "CARDS_REVEALED", "EFFECT_PRESENTED", "EFFECT_RESOLVED"]);
    expect(result.events[1]).toEqual({ type: "CARDS_REVEALED", presentationOnly: true, cards: [
      { instanceId: sourceCardId, definitionId: state.cards[sourceCardId].definitionId },
    ] });
    expect(result.events.find((event) => event.type === "EFFECT_PRESENTED")).toMatchObject({
      actor,
      sourceCardId,
      definitionId: state.cards[sourceCardId].definitionId,
      effectId: "self-power",
      effectLabel: "self-power",
      activation: "action",
    });
    expect(JSON.parse(JSON.stringify(result.state.effects))).toEqual(result.state.effects);
  });

  it("带目标效果只接受服务端候选，并把选择作为可恢复决策写入状态", () => {
    const state = structuredClone(actionState());
    const actor = state.activePlayer;
    const defender: PlayerIndex = actor === 0 ? 1 : 0;
    const sourceCardId = state.players[actor].hand[0];
    const targetCardId = state.players[defender].hand.shift()!;
    state.players[defender].field.vanguard = [targetCardId];
    registerEffectV2({
      cardNo: state.cards[sourceCardId].cardNo,
      effectId: "targeted-retreat",
      activation: "action",
      sourceZones: ["hand"],
      targeting: () => ({ choices: [targetCardId], min: 1, max: 1, prompt: "选择 1 名敌方角色" }),
      buildOperations: (_state, _actor, _source, targets) => [{ kind: "RETREAT", cardIds: [...targets] }],
    });
    const requested = submit(state, actor, { type: "ACTIVATE_EFFECT", sourceCardId, effectId: "targeted-retreat" });
    expect(requested.ok).toBe(true);
    if (!requested.ok || requested.state.decision?.kind !== "EFFECT_TARGETS") return;
    expect(requested.events.map(e => e.type)).toEqual(["EFFECT_TARGETS_REQUESTED"]);
    expectDecisionReconnectStable(requested.state, actor);
    expect(JSON.parse(JSON.stringify(requested.state.decision))).toEqual(requested.state.decision);
    const cancelled = submit(requested.state, actor, {
      type: "CANCEL_EFFECT_TARGETS",
      decisionId: requested.state.decision.id,
    });
    expect(cancelled.ok).toBe(true);
    if (cancelled.ok) {
      expect(cancelled.state.decision).toBeNull();
      expect(cancelled.state.players[defender].field.vanguard).toContain(targetCardId);
      expect(cancelled.events).toContainEqual(expect.objectContaining({ type: "EFFECT_TARGETS_CANCELLED", effectId: "targeted-retreat" }));
      expect(cancelled.events.map(e => e.type)).toEqual(["EFFECT_TARGETS_CANCELLED"]);
    }
    const before = hashStateV2(requested.state);
    const forged = submit(requested.state, actor, {
      type: "ANSWER_DECISION",
      decisionId: requested.state.decision.id,
      cardIds: [sourceCardId],
    });
    expect(forged.ok).toBe(false);
    expect(hashStateV2(requested.state)).toBe(before);
    const resolved = submit(requested.state, actor, {
      type: "ANSWER_DECISION",
      decisionId: requested.state.decision.id,
      cardIds: [targetCardId],
    });
    expect(resolved.ok).toBe(true);
    if (resolved.ok) {
      expect(resolved.state.players[defender].retreat).toContain(targetCardId);
      expect(resolved.events.filter(e => e.type === "CARDS_REVEALED")).toEqual([
        { type: "CARDS_REVEALED", presentationOnly: true, cards: [{ instanceId: sourceCardId, definitionId: state.cards[sourceCardId].definitionId }] },
      ]);
    }
  });

  it("每个原子操作后执行状态检查，战力降到 0 的角色立即锁定撤退", () => {
    const state = structuredClone(actionState());
    const actor = state.activePlayer;
    const defender: PlayerIndex = actor === 0 ? 1 : 0;
    const sourceCardId = state.players[actor].hand[0];
    const targetCardId = state.players[defender].hand[0];
    state.players[defender].hand = state.players[defender].hand.slice(1);
    state.players[defender].field.vanguard = [targetCardId];
    registerEffectV2({
      cardNo: state.cards[sourceCardId].cardNo,
      effectId: "zero-power",
      activation: "action",
      buildOperations: () => [{
        kind: "ADD_MODIFIER",
        modifier: {
          id: "zero-target",
          sourceCardId,
          targetCardId,
          type: "power",
          value: -1000,
          duration: "turn",
        },
      }],
    });
    const result = submit(state, actor, { type: "ACTIVATE_EFFECT", sourceCardId, effectId: "zero-power" });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state.players[defender].field.vanguard).toEqual([]);
    expect(result.state.players[defender].retreat).toContain(targetCardId);
    expect(result.events.some((event) => event.type === "STATE_BASED_RETREAT")).toBe(true);
  });

  it("END_EXPIRE 统一移除本回合修改器而保留永久修改器", () => {
    const state = structuredClone(actionState());
    const actor = state.activePlayer;
    const source = state.players[actor].hand[0];
    state.modifiers = [
      { id: "turn", sourceCardId: source, targetCardId: source, type: "power", value: 1000, duration: "turn" },
      { id: "permanent", sourceCardId: source, targetCardId: source, type: "power", value: 500, duration: "permanent" },
    ];
    state.flow = { kind: "END_EXPIRE", actor };
    const result = advanceAutomaticFlowV2(state);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state.modifiers.map((modifier) => modifier.id)).toEqual(["permanent"]);
  });

  it("303.2.a.6 先结算期限结束引起的选发，再按最新手牌弃至九张", () => {
    const s = actionState();
    const actor = s.activePlayer;
    const player = s.players[actor];
    const source = player.hand.shift()!;
    player.field.rear = [source];
    player.hand.push(...player.deck.splice(0, 10 - player.hand.length));
    const top = player.deck[0];
    s.modifiers = [{ id: "expires", sourceCardId: source, targetCardId: source, type: "power", value: 500, duration: "turn" }];
    s.flow = { kind: "TURN_RESPONSE", actor, priority: actor };
    s.turnResponse = { priorityPlayer: actor, consecutivePasses: 1, responseSummoned: [false, false] };
    registerEffectV2({
      cardNo: s.cards[source].cardNo, effectId: "expire-draw", trigger: "CARD_VALUE_CHANGED", sourceZones: ["field"], optional: true,
      eventFilter: (_s, _p, _id, ctx) => ctx.triggerEvent?.type === "CARD_VALUE_CHANGED" && ctx.triggerEvent.delta === -500,
      buildOperations: () => [
        { kind: "DRAW", actor, count: 1 },
        { kind: "ADD_MODIFIER", modifier: { id: "late", sourceCardId: source, targetCardId: source, type: "power", value: 1000, duration: "turn" } },
      ],
    });
    const result = submit(s, actor, { type: "PASS_PRIORITY" });
    if (!result.ok) throw new Error(result.message);
    expect(result.state.decision?.kind).toBe("OPTIONAL_EFFECT");
    expect(result.events.some(e => e.type === "DISCARD_TO_LIMIT_REQUESTED")).toBe(false);
    expectDecisionReconnectStable(result.state, actor);
    expect(advanceAutomaticFlowV2(result.state)).toMatchObject({ ok: false, code: "INVALID_FLOW" });
    const answer = (option: string) => submit(JSON.parse(JSON.stringify(result.state)), actor, {
      type: "ANSWER_DECISION", decisionId: result.state.decision!.id, cardIds: [option],
    });
    expect(answer("skip")).toMatchObject({ ok: true, state: { decision: { kind: "DISCARD_TO_LIMIT", min: 1 } } });
    const accepted = answer("resolve");
    if (!accepted.ok || !accepted.state.decision) throw new Error("缺少弃至上限选择");
    expect(accepted.state.decision).toMatchObject({ kind: "DISCARD_TO_LIMIT", min: 2, max: 2 });
    expect(accepted.state.decision.choices).toContain(top);
    expect(accepted.state.modifiers).toEqual([]);
    expect(accepted.events.flatMap(event => event.type === "CARD_VALUE_CHANGED" ? [event.delta] : [])).toEqual([1000, -1000]);
    const discarded = submit(accepted.state, actor, {
      type: "ANSWER_DECISION", decisionId: accepted.state.decision.id, cardIds: [top, player.hand[0]],
    });
    expect(discarded).toMatchObject({ ok: true, state: { activePlayer: 1 - actor, flow: { kind: "ACTION" }, modifiers: [] } });
    if (discarded.ok) expect(discarded.state.players[actor].hand).toHaveLength(9);
  });

  it("期限结束时战力归零及持续来源离场导致的连锁撤退，在换回合前处理完毕", () => {
    const s = actionState();
    const actor = s.activePlayer;
    const [first, second, third] = s.players[actor].hand.splice(0, 3);
    Object.assign(s.players[actor].field, { vanguard: [first], flankLeft: [second], rear: [third] });
    for (const [i, target] of [first, second, third].entries()) {
      s.modifiers.push({ id: "loss-" + i, sourceCardId: target, targetCardId: target, type: "power", value: -1000, duration: "permanent" });
      s.modifiers.push({
        id: "support-" + i, sourceCardId: i === 2 ? second : first, targetCardId: target, type: "power", value: 1000,
        duration: i === 0 ? "turn" : "while_source_present",
      });
    }
    s.flow = { kind: "TURN_RESPONSE", actor, priority: actor };
    s.turnResponse = { priorityPlayer: actor, consecutivePasses: 1, responseSummoned: [false, false] };
    const result = submit(s, actor, { type: "PASS_PRIORITY" });
    if (!result.ok) throw new Error(result.message);
    expect(result.events.flatMap(e => e.type === "STATE_BASED_RETREAT" ? [e.cardIds] : [])).toEqual([[first], [second], [third]]);
    expect(result.state.players[actor].retreat).toEqual([first, second, third]);
    expect(result.state.activePlayer).not.toBe(actor);
    expect(applyStateBasedActionsV2(result.state).events).toEqual([]);
  });

  it("同一玩家的同时触发效果进入显式排序决策，并按提交顺序结算", () => {
    const state = actionState();
    const actor = state.activePlayer;
    const sourceCardId = state.players[actor].hand[0];
    const deployCardId = state.players[actor].hand[1];
    state.players[actor].hand = state.players[actor].hand.filter((id) => id !== sourceCardId);
    state.players[actor].baseCards = [sourceCardId];
    const cardNo = state.cards[sourceCardId].cardNo;
    for (const [effectId, value] of [["first", 100], ["second", 200]] as const) {
      registerEffectV2({
        cardNo,
        effectId,
        trigger: "BASE_DEPLOYED",
        sourceZones: ["base"],
        buildOperations: (_state, _actor, source) => [{
          kind: "ADD_MODIFIER",
          modifier: {
            id: `modifier:${effectId}`,
            sourceCardId: source,
            targetCardId: source,
            type: "power",
            value,
            duration: "turn",
          },
        }],
      });
    }
    const deployed = submit(state, actor, { type: "DEPLOY_BASE", cardId: deployCardId });
    expect(deployed.ok).toBe(true);
    if (!deployed.ok) return;
    expect(deployed.state.decision?.kind).toBe("ORDER_TRIGGERS");
    if (deployed.state.decision?.kind !== "ORDER_TRIGGERS") return;
    expectDecisionReconnectStable(deployed.state, actor);
    const reversed = [...deployed.state.decision.choices].reverse();
    const ordered = submit(deployed.state, actor, {
      type: "ANSWER_DECISION",
      decisionId: deployed.state.decision.id,
      cardIds: reversed,
    });
    expect(ordered.ok).toBe(true);
    if (!ordered.ok) return;
    expect(ordered.state.effects.resolvedEffectIds.slice(-2)).toEqual(reversed);
    expect(ordered.events.some((event) => event.type === "TRIGGERS_ORDERED")).toBe(true);
  });

  it("同时触发仅能跳过指定可选实例，恢复后保留排序和必发效果", () => {
    const initial = actionState();
    const actor = initial.activePlayer;
    const player = initial.players[actor];
    const source = player.hand.shift()!;
    player.baseCards = [source];
    for (const effectId of ["one", "two", "mandatory"]) {
      registerEffectV2({
        cardNo: initial.cards[source].cardNo, effectId, trigger: "BASE_DEPLOYED",
        sourceZones: ["base"], optional: effectId !== "mandatory",
        buildOperations: () => [{ kind: "DRAW", actor, count: 1 }],
      });
    }
    const pending = submit(initial, actor, { type: "DEPLOY_BASE", cardId: player.hand[0] });
    if (!pending.ok || pending.state.decision?.kind !== "ORDER_TRIGGERS") throw new Error("缺少触发排序");
    const decision = pending.state.decision;
    const preview = projectBattleViewV2(pending.state, actor, pending.stateHash).pendingDecision;
    if (preview?.kind !== "ORDER_TRIGGERS") throw new Error("缺少排序信息");
    const [one, two, mandatory] = ["one", "two", "mandatory"].map(effectId =>
      preview.continuation.currentEffects.find(item => item.effectId === effectId)!);
    expect([one.optional,two.optional,mandatory.optional]).toEqual([true,true,undefined]);
    const order = (skippedTriggerIds: string[]) => submit(pending.state, actor, {
      type: "ANSWER_DECISION", decisionId: decision.id, cardIds: [two.id,one.id,mandatory.id], skippedTriggerIds,
    });
    for (const invalid of [[mandatory.id], [one.id,one.id], ["unknown"]]) expect(order(invalid).ok).toBe(false);
    const result = order([one.id]);
    if (!result.ok || result.state.decision?.kind !== "OPTIONAL_EFFECT") throw new Error("错误地跳过另一效果");
    expect(result.state.decision.continuation.effect.id).toBe(two.id);
    const answer = { type:"ANSWER_DECISION" as const, decisionId:result.state.decision.id, cardIds:["resolve"] };
    expect(submit(result.state,actor,{...answer,skippedTriggerIds:[one.id]}).ok).toBe(false);
    const resumed = submit(JSON.parse(JSON.stringify(result.state)), actor, answer);
    if (!resumed.ok) throw new Error(resumed.message);
    expect(resumed.state.decision).toBeNull();
    expect(resumed.state.effects.resolvedEffectIds.slice(-2)).toEqual([two.id,mandatory.id]);
    expect(resumed.events).toContainEqual({type:"OPTIONAL_EFFECT_CHOSEN",actor,effectInstanceId:one.id,resolved:false});
    const skipBoth = order([one.id,two.id]);
    if (!skipBoth.ok) throw new Error(skipBoth.message);
    expect(skipBoth.state.decision).toBeNull();
    expect(skipBoth.state.effects.resolvedEffectIds.slice(-1)).toEqual([mandatory.id]);
  });

  it("可选触发效果必须由控制者显式处理或跳过", () => {
    const initial = actionState();
    const actor = initial.activePlayer;
    const sourceCardId = initial.players[actor].hand[0];
    const deployCardId = initial.players[actor].hand[1];
    initial.players[actor].hand = initial.players[actor].hand.filter((id) => id !== sourceCardId);
    initial.players[actor].baseCards = [sourceCardId];
    registerEffectV2({
      cardNo: initial.cards[sourceCardId].cardNo,
      effectId: "optional-draw",
      trigger: "BASE_DEPLOYED",
      sourceZones: ["base"],
      optional: true,
      buildOperations: () => [{ kind: "DRAW", actor, count: 1 }],
    });
    const requested = submit(initial, actor, { type: "DEPLOY_BASE", cardId: deployCardId });
    expect(requested.ok).toBe(true);
    if (!requested.ok) return;
    expect(requested.state.decision?.kind).toBe("OPTIONAL_EFFECT");
    if (requested.state.decision?.kind !== "OPTIONAL_EFFECT") return;
    expectDecisionReconnectStable(requested.state, actor);
    const handCount = requested.state.players[actor].hand.length;
    const resolved = submit(requested.state, actor, {
      type: "ANSWER_DECISION",
      decisionId: requested.state.decision.id,
      cardIds: ["resolve"],
    });
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.state.players[actor].hand).toHaveLength(handCount + 1);
    expect(resolved.events).toContainEqual(expect.objectContaining({ type: "OPTIONAL_EFFECT_CHOSEN", resolved: true }));

    const skippedBase = actionState();
    const skippedActor = skippedBase.activePlayer;
    const skippedSource = skippedBase.players[skippedActor].hand[0];
    const skippedDeploy = skippedBase.players[skippedActor].hand[1];
    skippedBase.players[skippedActor].hand = skippedBase.players[skippedActor].hand.filter((id) => id !== skippedSource);
    skippedBase.players[skippedActor].baseCards = [skippedSource];
    const skippedRequest = submit(skippedBase, skippedActor, { type: "DEPLOY_BASE", cardId: skippedDeploy });
    expect(skippedRequest.ok).toBe(true);
    if (!skippedRequest.ok || skippedRequest.state.decision?.kind !== "OPTIONAL_EFFECT") return;
    const skippedHandCount = skippedRequest.state.players[skippedActor].hand.length;
    const skipped = submit(skippedRequest.state, skippedActor, {
      type: "ANSWER_DECISION",
      decisionId: skippedRequest.state.decision.id,
      cardIds: ["skip"],
    });
    expect(skipped.ok).toBe(true);
    if (!skipped.ok) return;
    expect(skipped.state.players[skippedActor].hand).toHaveLength(skippedHandCount);
    expect(skipped.events).toContainEqual(expect.objectContaining({ type: "OPTIONAL_EFFECT_CHOSEN", resolved: false }));
  });

  it("触发效果产生的新事件会继续收集触发，形成确定性嵌套链", () => {
    const state = structuredClone(actionState());
    const actor = state.activePlayer;
    const defender: PlayerIndex = actor === 0 ? 1 : 0;
    const deploySource = state.players[actor].hand[0];
    const nestedSource = state.players[actor].hand[1];
    const deployedCard = state.players[actor].hand[2];
    state.players[actor].hand = state.players[actor].hand.filter((id) => id !== deploySource);
    state.players[actor].baseCards = [deploySource];
    const target = state.players[defender].hand[0];
    state.players[defender].hand = state.players[defender].hand.slice(1);
    state.players[defender].field.vanguard = [target];
    registerEffectV2({
      cardNo: state.cards[deploySource].cardNo,
      effectId: "retreat-on-deploy",
      trigger: "BASE_DEPLOYED",
      sourceZones: ["base"],
      buildOperations: () => [{
        kind: "ADD_MODIFIER",
        modifier: { id: "nested-zero", sourceCardId: deploySource, targetCardId: target, type: "power", value: -1000, duration: "turn" },
      }],
    });
    registerEffectV2({
      cardNo: state.cards[nestedSource].cardNo,
      effectId: "draw-after-retreat",
      trigger: "STATE_BASED_RETREAT",
      sourceZones: ["hand"],
      buildOperations: () => [{ kind: "DRAW", actor, count: 1 }],
    });
    const result = submit(state, actor, { type: "DEPLOY_BASE", cardId: deployedCard });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.events.map((event) => event.type)).toContain("STATE_BASED_RETREAT");
    expect(result.events.map((event) => event.type)).toContain("TURN_CARDS_DRAWN");
    expect(result.state.effects.resolvedEffectIds).toHaveLength(2);
  });

  it("触发效果在实际结算时挂起目标选择，并可从该稳定点继续", () => {
    const state = structuredClone(actionState());
    const actor = state.activePlayer;
    const defender: PlayerIndex = actor === 0 ? 1 : 0;
    const source = state.players[actor].hand[0];
    const deployedCard = state.players[actor].hand[1];
    state.players[actor].hand = state.players[actor].hand.filter((id) => id !== source);
    state.players[actor].baseCards = [source];
    const target = state.players[defender].hand.shift()!;
    state.players[defender].field.rear = [target];
    registerEffectV2({
      cardNo: state.cards[source].cardNo,
      effectId: "trigger-target",
      trigger: "BASE_DEPLOYED",
      sourceZones: ["base"],
      targeting: () => ({ choices: [target], min: 1, max: 1, prompt: "选择触发目标" }),
      buildOperations: (_state, _actor, _source, targets) => [{ kind: "RETREAT", cardIds: [...targets] }],
    });
    const requested = submit(state, actor, { type: "DEPLOY_BASE", cardId: deployedCard });
    expect(requested.ok).toBe(true);
    if (!requested.ok || requested.state.decision?.kind !== "EFFECT_TARGETS") return;
    expectDecisionReconnectStable(requested.state, actor);
    expect(requested.state.decision.continuation.kind).toBe("RESUME_TRIGGER_EFFECT_TARGETS");
    expect(submit(requested.state, actor, {
      type: "CANCEL_EFFECT_TARGETS", decisionId: requested.state.decision.id,
    })).toMatchObject({ ok: false, code: "INVALID_FLOW" });
    const answered = submit(requested.state, actor, {
      type: "ANSWER_DECISION",
      decisionId: requested.state.decision.id,
      cardIds: [target],
    });
    expect(answered.ok).toBe(true);
    if (answered.ok) expect(answered.state.players[defender].retreat).toContain(target);
  });

  it("选发触发可先跳过，指定对手选牌后仍由来源控制者校验并结算", () => {
    const state = actionState();
    const actor = state.activePlayer;
    const chooser = actor === 0 ? 1 : 0;
    const source = state.players[actor].hand.shift()!;
    state.players[actor].baseCards.push(source);
    const [target] = state.players[chooser].hand;
    registerEffectV2({
      cardNo: state.cards[source].cardNo, effectId: "choose-on-behalf", trigger: "BASE_DEPLOYED",
      sourceZones: ["base"], optional: true, targetingActor: "opponent",
      targeting: () => ({ choices: [target], min: 1, max: 1, prompt: "选择手牌" }),
      validateTargets: (_s, controller) => controller === actor ? null : "效果控制者有误",
      buildOperations: (_s, controller) => [{ kind: "DRAW", actor: controller, count: 1 }],
    });
    const request = submit(state, actor, { type: "DEPLOY_BASE", cardId: state.players[actor].hand[0] });
    if (!request.ok || request.state.decision?.kind !== "OPTIONAL_EFFECT") throw new Error("缺少选发决策");
    const choose = (choice: string) => submit(request.state, actor, {
      type: "ANSWER_DECISION", decisionId: request.state.decision!.id, cardIds: [choice],
    });
    expect(choose("skip")).toMatchObject({ ok: true, state: { decision: null } });
    const accepted = choose("resolve");
    if (!accepted.ok || accepted.state.decision?.kind !== "EFFECT_TARGETS") throw new Error("缺少目标选择");
    expectDecisionReconnectStable(accepted.state, chooser);
    const answered = submit(accepted.state, chooser, {
      type: "ANSWER_DECISION", decisionId: accepted.state.decision.id, cardIds: [target],
    });
    if (!answered.ok) throw new Error(answered.message);
    expect(answered.state.players[actor].hand).toHaveLength(request.state.players[actor].hand.length + 1);
    expect(answered.state.players[chooser].hand).toEqual(state.players[chooser].hand);
    expect(answered.events).toContainEqual(expect.objectContaining({ type: "EFFECT_TARGETS_SELECTED", actor: chooser }));
  });

  it("让对方选择卡和区域时，落点提示与命令校验使用相同的效果控制者", () => {
    const state = actionState();
    const actor = state.activePlayer;
    const chooser = actor === 0 ? 1 : 0;
    const [source, base] = state.players[actor].hand;
    const target = state.players[chooser].hand[0];
    registerEffectV2({
      cardNo: state.cards[source].cardNo, effectId: "choose-zone", trigger: "BASE_DEPLOYED",
      sourceZones: ["hand"], targetingActor: "opponent",
      targeting: () => ({ choices: [target, "zone:rear", "zone:vanguard"], choiceKind: "mixed", min: 2, max: 2, prompt: "选择卡牌和战区" }),
      validateTargets: (_s, p, _source, ids, ctx) => p === actor && ctx?.triggerEvent?.type === "BASE_DEPLOYED"
        && ids.includes(target) && ids.includes("zone:rear") ? null : "不可放置",
      buildOperations: () => [],
    });
    const request = submit(state, actor, { type: "DEPLOY_BASE", cardId: base });
    if (!request.ok || !request.state.decision) throw new Error("缺少目标选择");
    const view = projectBattleViewV2(request.state, chooser, request.stateHash);
    expect(view.decisionCards).toMatchObject([{ instanceId: target, destinationChoices: ["zone:rear"] }]);
    expect(projectBattleViewV2(request.state, actor, request.stateHash).decisionCards).toEqual([]);
    const answer = (zone: string) => submit(request.state, chooser, {
      type: "ANSWER_DECISION", decisionId: request.state.decision!.id, cardIds: [target, zone],
    });
    expect(answer("zone:vanguard")).toMatchObject({ ok: false, code: "INVALID_TARGET" });
    expect(answer("zone:rear").ok).toBe(true);
  });

  it("301.40 变更、撤销和重复修正不会当作新获得的增减，后续新加成有效", () => {
    const s = actionState();
    const p = s.players[s.activePlayer];
    const target = p.hand.shift()!;
    p.field.rear.push(target);
    const change = (id: string, value: number, mode: "replace" | "delta" = "delta") => ({
      kind: "ADD_MODIFIER" as const, modifier: { id, value, mode, sourceCardId: target, targetCardId: target,
        type: "power" as const, duration: "turn" as const },
    });
    const out = applyAtomicOperationsV2(s, [
      change("old", 500), change("old", 800), change("set", 3000, "replace"), change("later", 1000),
      { kind: "REMOVE_MODIFIER", modifierId: "later" },
    ]);
    const deltas = out.events.filter(e => e.type === "CARD_VALUE_CHANGED");
    expect(deltas.map(e => e.delta)).toEqual([500, 300, 1200, 1000, -1000]);
    expect(deltas.filter(triggerEvent => eventOf({ triggerEvent }, "CARD_VALUE_CHANGED")).map(e => e.delta)).toEqual([500, 1000]);
    expect(out.state.modifiers.map(m => m.id)).toEqual(["set"]);
    expect(effectiveValueV2(out.state, target, "power")).toBe(3000);
  });

  it("数值层先应用替换值，再叠加增减值，且允许最终 R 为 0", () => {
    const state = actionState();
    const actor = state.activePlayer;
    const cardId = state.players[actor].hand[0];
    state.modifiers = [
      { id: "replace", sourceCardId: cardId, targetCardId: cardId, type: "range", value: 1, mode: "replace", duration: "turn" },
      { id: "delta", sourceCardId: cardId, targetCardId: cardId, type: "range", value: -1, mode: "delta", duration: "turn" },
    ];
    expect(effectiveValueV2(state, cardId, "range")).toBe(0);
  });

  it("宿主撤退时结附链一并进入拥有者撤退区", () => {
    const state = structuredClone(actionState());
    const actor = state.activePlayer;
    const host = state.players[actor].hand[0];
    const attached = state.players[actor].hand[1];
    state.players[actor].hand = state.players[actor].hand.slice(2);
    state.players[actor].field.vanguard = [host];
    state.players[actor].hand.push(attached);
    const attachedResult = applyAtomicOperationsV2(state, [{ kind: "ATTACH", cardId: attached, hostCardId: host }]);
    expect(attachedResult.state.attachments[host]).toEqual([attached]);
    const retreated = applyAtomicOperationsV2(attachedResult.state, [{ kind: "RETREAT", cardIds: [host] }]);
    expect(retreated.state.players[actor].retreat).toEqual(expect.arrayContaining([host, attached]));
    expect(retreated.state.attachments).toEqual({});
    expect(retreated.events).toContainEqual(expect.objectContaining({
      type: "CARDS_RETREATED",
      fromFieldCardIds: [host],
      fromFieldZones: { [host]: "vanguard" },
    }));
  });

  it("隐藏区效果候选只向决策者投影完整卡牌，卡组重排分界不会泄露给对手", () => {
    const state = structuredClone(actionState());
    const actor = state.activePlayer; const other: PlayerIndex = actor === 0 ? 1 : 0;
    const sourceCardId = state.players[actor].hand[0];
    const top = state.players[actor].deck.slice(0, 3);
    registerEffectV2({
      cardNo: state.cards[sourceCardId].cardNo,
      effectId: "hidden-deck-reorder",
      activation: "action",
      sourceZones: ["hand"],
      targeting: () => ({ choices: [...top, "split:0", "split:1", "split:2", "split:3"], min: 4, max: 4, prompt: "重排卡组顶", choiceKind: "deck_reorder" }),
      buildOperations: () => [],
    });
    const requested = submit(state, actor, { type: "ACTIVATE_EFFECT", sourceCardId, effectId: "hidden-deck-reorder" });
    expect(requested.ok).toBe(true);
    if (!requested.ok) return;
    const actorView = projectBattleViewV2(requested.state, actor, hashStateV2(requested.state));
    const otherView = projectBattleViewV2(requested.state, other, hashStateV2(requested.state));
    expect(actorView.pendingDecision?.kind).toBe("EFFECT_TARGETS");
    expect(actorView.decisionCards.map((card) => card.instanceId)).toEqual(top);
    expect(otherView.pendingDecision).toBeNull();
    expect(otherView.decisionCards).toEqual([]);
    expect(validateStateInvariantsV2(requested.state)).toEqual([]);
  });

  it("官方裁定：角色当回合进场后结附，解除结附恢复角色时仍不能战基移动", () => {
    const state = structuredClone(actionState());
    const actor = state.activePlayer;
    const host = state.players[actor].hand.shift()!;
    const cardId = state.players[actor].hand.shift()!;
    state.players[actor].field.vanguard = [host];
    state.players[actor].field.rear = [cardId];
    state.usage.enteredThisTurn = [cardId];

    const attached = applyAtomicOperationsV2(state, [{ kind: "ATTACH", cardId, hostCardId: host }]);
    expect(attached.state.usage.enteredThisTurn).toContain(cardId);
    const detached = applyAtomicOperationsV2(attached.state, [{ kind: "DETACH", cardId, destination: "base" }]);
    expect(detached.state.usage.enteredThisTurn).toContain(cardId);

    const moved = submit(detached.state, actor, { type: "MOVE_BATTLE_BASE", cardId, from: "base", destination: "flankLeft" });
    expect(moved.ok).toBe(false);
    if (!moved.ok) expect(moved.code).toBe("CARD_ENTERED_THIS_TURN");
  });

  it("官方裁定：以结附卡身份当回合进场，解除结附恢复角色时可以战基移动", () => {
    const state = structuredClone(actionState());
    const actor = state.activePlayer;
    const host = state.players[actor].hand.shift()!;
    const cardId = state.players[actor].hand.shift()!;
    state.players[actor].field.vanguard = [host];

    const attached = applyAtomicOperationsV2(state, [{ kind: "ATTACH", cardId, hostCardId: host }]);
    expect(attached.state.usage.enteredThisTurn).not.toContain(cardId);
    const detached = applyAtomicOperationsV2(attached.state, [{ kind: "DETACH", cardId, destination: "base" }]);
    const moved = submit(detached.state, actor, { type: "MOVE_BATTLE_BASE", cardId, from: "base", destination: "flankLeft" });

    expect(moved.ok).toBe(true);
    if (moved.ok) expect(moved.state.players[actor].field.flankLeft).toEqual([cardId]);
  });

  it("官方裁定：角色当回合进场后盖放会失去进场限制，翻开恢复角色时可以战基移动", () => {
    const state = structuredClone(actionState());
    const actor = state.activePlayer;
    const cardId = state.players[actor].hand.shift()!;
    state.players[actor].field.rear = [cardId];
    state.usage.enteredThisTurn = [cardId];

    const covered = applyAtomicOperationsV2(state, [{ kind: "COVER", cardId }]);
    expect(covered.state.players[actor].baseCovered).toContain(cardId);
    expect(covered.state.usage.enteredThisTurn).not.toContain(cardId);
    const denied = applyAtomicOperationsV2(covered.state, [{ kind: "MOVE_BATTLE_BASE", cardId, destination: "flankLeft" }]);
    expect(denied.events.some(e => e.type === "BATTLE_BASE_MOVED")).toBe(false);
    expect(denied.state.players[actor].baseCovered).toContain(cardId);
    expect(denied.state.players[actor].field.flankLeft).toEqual([]);
    const flipped = applyAtomicOperationsV2(covered.state, [{ kind: "FLIP_BASE_FACE_UP", cardId }]);
    expect(flipped.state.usage.enteredThisTurn).not.toContain(cardId);
    const moved = submit(flipped.state, actor, { type: "MOVE_BATTLE_BASE", cardId, from: "base", destination: "flankLeft" });

    expect(moved.ok).toBe(true);
    if (moved.ok) expect(moved.state.players[actor].field.flankLeft).toEqual([cardId]);
  });

  it("来源在场时持续的修改器会在来源离场后立即失效", () => {
    const state = structuredClone(actionState());
    const actor = state.activePlayer;
    const source = state.players[actor].hand.shift()!;
    const target = state.players[actor].hand.shift()!;
    state.players[actor].field.vanguard = [source];
    state.players[actor].field.rear = [target];
    const added = applyAtomicOperationsV2(state, [{
      kind: "ADD_MODIFIER",
      modifier: { id: "while-source", sourceCardId: source, targetCardId: target, type: "power", value: 500, duration: "while_source_present" },
    }]);
    expect(effectiveValueV2(added.state, target, "power")).toBe(1500);
    const removed = applyAtomicOperationsV2(added.state, [{ kind: "RETREAT", cardIds: [source] }]);
    expect(removed.state.modifiers.some((modifier) => modifier.id === "while-source")).toBe(false);
    expect(effectiveValueV2(removed.state, target, "power")).toBe(1000);
  });

  it("状态检查会同时锁定并撤退所有战力归零角色", () => {
    const state = structuredClone(actionState());
    const actor = state.activePlayer;
    const other: PlayerIndex = actor === 0 ? 1 : 0;
    const first = state.players[actor].hand.shift()!;
    const second = state.players[other].hand.shift()!;
    state.players[actor].field.vanguard = [first];
    state.players[other].field.vanguard = [second];
    const result = applyAtomicOperationsV2(state, [
      { kind: "ADD_MODIFIER", modifier: { id: "zero-first", sourceCardId: first, targetCardId: first, type: "power", value: -1000, duration: "turn" } },
      { kind: "ADD_MODIFIER", modifier: { id: "zero-second", sourceCardId: first, targetCardId: second, type: "power", value: -1000, duration: "turn" } },
    ]);
    expect(result.state.players[actor].retreat).toContain(first);
    expect(result.state.players[other].retreat).toContain(second);
  });

  it("包含目标选择的多阶段效果可由命令日志重放到相同状态", () => {
    const gameInput = fixtureInput();
    let state = createGameV2(gameInput);
    const journal: AcceptedJournalEntryV2[] = [];
    const accept = (actor: PlayerIndex, gameCommand: GameCommandV2) => {
      const envelope = { actor, commandId: `replay-${state.revision}`, expectedRevision: state.revision, command: gameCommand };
      const result = executeAuthoritativeCommandV2(state, envelope);
      if (!result.ok) throw new Error(result.message);
      journal.push({ ...envelope, stateHash: result.stateHash });
      state = result.state;
    };
    for (let index = 0; index < 2; index += 1) {
      const actor = state.decision?.actor;
      if (actor === undefined) throw new Error("missing mulligan");
      accept(actor, { type: "SUBMIT_MULLIGAN", cardIds: [] });
    }
    const actor = state.activePlayer;
    const [source, target] = state.players[actor].hand;
    registerEffectV2({
      cardNo: state.cards[source].cardNo,
      effectId: "replay-target",
      activation: "action",
      sourceZones: ["hand"],
      targeting: () => ({ choices: [target], min: 1, max: 1, prompt: "选择目标" }),
      buildOperations: (_state, _actor, _source, targets) => [{ kind: "RETREAT", cardIds: [...targets] }],
    });
    accept(actor, { type: "ACTIVATE_EFFECT", sourceCardId: source, effectId: "replay-target" });
    if (state.decision?.kind !== "EFFECT_TARGETS") throw new Error("missing target decision");
    accept(actor, { type: "ANSWER_DECISION", decisionId: state.decision.id, cardIds: [target] });
    const rebuilt = rebuildGameV2(gameInput, journal);
    assertReplayEquivalentV2(state, rebuilt);
    expect(rebuilt).toEqual(state);
  });
});

describe("V2 可选放置的私有落点提示", () => {
  function requestPlacement(kind: "placement" | "hand-only" | "variable" | "different-hands" | "zone-only") {
    const state = actionState();
    const actor = state.activePlayer;
    const player = state.players[actor];
    const source = player.hand.shift()!;
    const rear = player.hand.shift()!;
    player.field.vanguard.push(source);
    player.field.rear.push(rear);
    const [first, second] = player.hand;
    const costs = kind === "hand-only" ? [first, second] : [source, rear];
    const choices = [...new Set([...costs, first, second]), "zone:vanguard", "zone:rear", "zone:flankLeft"];
    let checks = 0;
    registerEffectV2({
      cardNo: state.cards[source].cardNo, effectId: "optional-placement", activation: "action", sourceZones: ["field"],
      destinationHint: kind === "placement" || kind === "variable" ? "cost-hand-zone" : undefined,
      targeting: () => ({ choices, min: 1, max: kind === "variable" ? 2 : 3, prompt: "选择目标", choiceKind: "mixed" }),
      validateTargets: (_state, _actor, _source, selected) => {
        checks++;
        const cost = selected.find(id => costs.includes(id));
        if (selected.length === 1) {
          if (kind === "zone-only") return selected[0].startsWith("zone:") ? null : "选择战区";
          return cost ? null : "费用不符";
        }
        if (!cost || selected.length !== 3 || !selected.some(id => player.hand.includes(id))) return "缺少目标";
        if (kind === "different-hands" && selected.includes(second)) return "该手牌不能放置";
        return selected.includes("zone:flankLeft") || selected.includes(cost === rear ? "zone:rear" : "zone:vanguard") ? null : "战区不符";
      },
      buildOperations: () => [],
    });
    const result = submit(state, actor, { type: "ACTIVATE_EFFECT", sourceCardId: source, effectId: "optional-placement" });
    if (!result.ok) throw new Error(result.message);
    if (result.state.decision?.kind !== "EFFECT_TARGETS") throw new Error("missing placement decision");
    checks = 0;
    return { pending: result.state, actor, source, rear, first, second, checks: () => checks };
  }

  it("只向决策者投影可单选费用各自的空位与腾空位，手牌及状态不写入提示", () => {
    const { pending, actor, source, rear, first, second, checks } = requestPlacement("placement");
    const hash = hashStateV2(pending);
    expect(projectBattleViewV2(pending, actor === 0 ? 1 : 0, hash).decisionCards).toEqual([]);
    expect(checks()).toBe(0);
    const view = projectBattleViewV2(pending, actor, hash);
    expect(checks()).toBe(4 + 2 * 3); // Four singles and two costs by three zones, independent of the number of hand cards.
    expect(view.decisionCards.map(card => [card.instanceId, card.destinationChoices])).toEqual([
      [source, ["zone:vanguard", "zone:flankLeft"]], [rear, ["zone:rear", "zone:flankLeft"]],
      [first, undefined], [second, undefined],
    ]);
    expectDecisionReconnectStable(pending, actor);
    expect(hashStateV2(pending)).toBe(hash);
    const answer = (cardIds: string[]) => submit(pending, actor, { type: "ANSWER_DECISION", decisionId: pending.decision!.id, cardIds });
    expect(answer([rear]).ok).toBe(true);
    expect(answer([first, rear, "zone:rear"]).ok).toBe(true);
    expect(answer([source, second, "zone:rear"]).ok).toBe(false);
    expect(answer([source, first]).ok).toBe(false);
  });

  it.each(["hand-only", "variable", "different-hands", "zone-only"] as const)("不对其他可变选择或依赖不同手牌的落点附加错误提示 %s", kind => {
    const { pending, actor, checks } = requestPlacement(kind);
    const view = projectBattleViewV2(pending, actor, hashStateV2(pending));
    expect(view.decisionCards.every(card => !("destinationChoices" in card))).toBe(true);
    expect(checks()).toBe(0);
  });

  it("心灵共鸣满场时仅战区费用有腾空落点，明置基地费用仍能单独支付", () => {
    registerPromoEffectsEb01V2();
    const state = actionState();
    const actor = state.activePlayer;
    const player = state.players[actor];
    const source = player.hand.shift()!;
    const base = player.hand.shift()!;
    const hand = player.hand[0];
    state.cards[source].cardNo = "EB01-007";
    for (const id of [source, base, hand]) Object.assign(state.cards[id], { level: 3, features: ["复仇者联盟"] });
    player.field.rear.push(source);
    player.baseCards.push(base);
    for (const zone of ["vanguard", "flankLeft", "flankRight"] as const) player.field[zone].push(player.deck.shift()!);
    const result = submit(state, actor, { type: "ACTIVATE_EFFECT", sourceCardId: source, effectId: "mind-resonance" });
    if (!result.ok) throw new Error(result.message);
    const view = projectBattleViewV2(result.state, actor, result.stateHash);
    const destinations = (id: string) => view.decisionCards.find(card => card.instanceId === id)?.destinationChoices;
    expect(destinations(source)).toEqual(["zone:rear"]);
    expect(destinations(base)).toEqual([]);
    expect(destinations(hand)).toBeUndefined();
    const answer = (cardIds: string[]) => submit(result.state, actor, { type: "ANSWER_DECISION", decisionId: result.state.decision!.id, cardIds });
    expect(answer([base]).ok).toBe(true);
    expect(answer([hand, base, "zone:rear"]).ok).toBe(false);
    expect(answer([hand, source, "zone:rear"]).ok).toBe(true);
  });
});
