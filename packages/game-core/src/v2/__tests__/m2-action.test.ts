import { describe, expect, it } from "vitest";
import type { Card } from "../../types/card";
import {
  advanceAutomaticFlowV2,
  allowedCommandTypesV2,
  createGameV2,
  executeAuthoritativeCommandV2,
  executeCommandV2,
  hashStateV2,
  projectBattleViewV2,
  projectSandboxBattleViewV2,
  validateStateInvariantsV2,
} from "../index";
import type {
  CommandEnvelopeV2,
  CreateGameInputV2,
  FlowStateV2,
  GameCommandV2,
  GameStateV2,
  PlayerIndex,
} from "../index";

function makeCard(id: string, cardType: 1 | 2): Card {
  return {
    id,
    card_no: id,
    name: id,
    card_type: cardType,
    card_type_name: cardType === 1 ? "角色卡" : "冲击卡",
    cost: 1,
    cost_name: "1",
    attribute: 1,
    attribute_name: "测试",
    attribute_color: "#000000",
    pp_value: cardType === 1 ? 1000 : null,
    dp_value: cardType === 1 ? 1000 : null,
    power: cardType === 1 ? "1000" : null,
    signal_color: null,
    signal_color_text: null,
    feature: null,
    feature_text: null,
    effect: "",
    package: "TEST",
    package_short: "T",
    rarity: 1,
    rarity_code: "C",
    rarity_cn: "普通",
    rarity_color: "#000000",
    image_url: `/cards/${id}.png`,
  };
}

function makeInput(seed = "m2-seed"): CreateGameInputV2 {
  const main0 = Array.from({ length: 50 }, (_, index) => `P0-M-${index}`);
  const rush0 = Array.from({ length: 9 }, (_, index) => `P0-R-${index}`);
  const main1 = Array.from({ length: 50 }, (_, index) => `P1-M-${index}`);
  const rush1 = Array.from({ length: 9 }, (_, index) => `P1-R-${index}`);
  return {
    matchId: "match-m2",
    seed,
    cardDataVersion: "test-cards",
    engineVersion: "test-engine",
    cardDefinitions: [
      ...main0.map((id) => makeCard(id, 1)),
      ...rush0.map((id) => makeCard(id, 2)),
      ...main1.map((id) => makeCard(id, 1)),
      ...rush1.map((id) => makeCard(id, 2)),
    ],
    players: [
      { name: "玩家 A", mainDeck: main0, rushDeck: rush0 },
      { name: "玩家 B", mainDeck: main1, rushDeck: rush1 },
    ],
  };
}

function submitMulligan(state: GameStateV2, actor: PlayerIndex): CommandEnvelopeV2 {
  return {
    actor,
    commandId: `mulligan-${state.revision}`,
    expectedRevision: state.revision,
    command: { type: "SUBMIT_MULLIGAN", cardIds: [] },
  };
}

function execute(state: GameStateV2, actor: PlayerIndex, command: GameCommandV2) {
  return executeCommandV2(state, {
    actor,
    commandId: `action-${state.revision}`,
    expectedRevision: state.revision,
    command,
  });
}

function createActionState(): GameStateV2 {
  const initial = createGameV2(makeInput());
  const first = executeCommandV2(initial, submitMulligan(initial, initial.firstPlayer));
  if (!first.ok) throw new Error(first.message);
  const secondActor: PlayerIndex = initial.firstPlayer === 0 ? 1 : 0;
  const second = executeCommandV2(first.state, submitMulligan(first.state, secondActor));
  if (!second.ok) throw new Error(second.message);
  const automatic = advanceAutomaticFlowV2(second.state);
  if (!automatic.ok) throw new Error(automatic.message);
  return automatic.state;
}

function cloneState(state: GameStateV2): GameStateV2 {
  return structuredClone(state);
}

describe("V2 M2 行动阶段", () => {
  it("场上区分失去和区域不生效的关键词，盖放后不保留公开标识", () => {
    const state = createActionState();
    const actor = state.activePlayer;
    const player = state.players[actor];
    const [front, base, covered] = player.hand.splice(0, 3);
    player.field.vanguard.push(front);
    player.baseCards.push(base);
    player.baseCovered.push(covered);
    state.cards[front].printedKeywords = ["unique", "intercept", "combo"];
    const baseAbilities = ["counter", "intercept", "combo", "assault", "airRaid", "quickAttack", "onslaught"] as const;
    state.cards[base].printedKeywords = [...baseAbilities, "unique"];
    state.usage.suppressedCardIds = [front];
    state.usage.lossBonuses = [{ targetCardId: base, amount: 500 }, { targetCardId: base, amount: 300 }];
    state.usage.activationCredits = [base + ":test"];
    state.usage.extraAttacks = [base];
    state.usage.summonPaymentBlockedCardIds.push(base);
    const opponent = () => projectBattleViewV2(state, actor === 0 ? 1 : 0, "test").players[actor];
    const view = opponent();
    expect(view.field.vanguard[0]).toMatchObject({
      keywords: ["unique"], disabledKeywords: ["intercept", "combo"], traits: { suppressed: true },
    });
    expect(view.baseCards[0]).toMatchObject({
      inactiveKeywords: baseAbilities,
      traits: { lossBonus: 800, extraActivation: true, extraAttack: true, noPayment: true },
    });
    expect(JSON.stringify(view)).not.toContain(covered);
    state.usage.suppressedCardIds = [];
    player.baseCovered.push(...player.baseCards.splice(0));
    expect(opponent().field.vanguard[0].disabledKeywords).toBeUndefined();
    expect(JSON.stringify(opponent())).not.toContain(base);
    const own = projectBattleViewV2(state, actor, "test").players[actor];
    expect(own.baseCovered[1].traits).toBeUndefined();
    expect(own.baseCovered[1].inactiveKeywords).toBeUndefined();
  });

  it("公开数值来源不反查已盖放的卡，状态标记不会改变权威状态", () => {
    const state = createActionState();
    const actor = state.activePlayer;
    const p = state.players[actor];
    const [front, covered, support] = p.hand.splice(0,3);
    p.field.vanguard.push(front);
    p.baseCovered.push(covered);
    p.baseCards.push(support);
    state.usage.enteredThisTurn.push(front);
    state.usage.movementBlockedCardIds.push(front);
    state.modifiers.push(
      { id:"a", targetCardId:front, sourceCardId:covered, type:"power", value:500, duration:"turn" },
      { id:"b", targetCardId:front, sourceCardId:support, type:"power", value:300, duration:"permanent" });
    const hash=hashStateV2(state);
    const view=projectBattleViewV2(state,actor===0?1:0,hash);
    const role=view.players[actor].field.vanguard[0];
    expect(role.traits).toMatchObject({entered:true,noMove:true});
    expect(role.contributions).toContainEqual({mode:"delta",type:"power",duration:"turn"});
    expect(role.contributions).toContainEqual({mode:"delta",type:"power",duration:"permanent",source:support});
    expect(JSON.stringify(role)).not.toContain(covered);
    expect(hashStateV2(state)).toBe(hash);
  });

  it("逐格比较移动候选与实际命令，覆盖盖卡、禁止移动、已移动和本回合入场", () => {
    const state = createActionState();
    const actor = state.activePlayer;
    const player = state.players[actor];
    const [base, covered, front, rear] = player.hand.splice(0, 4);
    player.baseCards.push(base);
    player.baseCovered.push(covered);
    player.field.vanguard.push(front);
    player.field.rear.push(rear);
    // Independent expectations prevent projection and command validation agreeing on an illegal move.
    for (const { blocked, allowed } of [
      { blocked: [], allowed: [base, front, rear] },
      { blocked: [base, front], allowed: [] },
      { blocked: [covered, rear], allowed: [front] },
    ]) {
      state.usage.movementBlockedCardIds = blocked;
      state.usage.enteredThisTurn = blocked.length ? [base] : [];
      state.usage.movedCardIds = blocked.length ? [rear] : [];
      const hash = hashStateV2(state);
      const moves = projectBattleViewV2(state, actor, hash).legalActions.filter(a => a.type === "MOVE_BATTLE_BASE");
      for (const [cardId, from] of [[base, "base"], [covered, "base"], [front, "vanguard"], [rear, "rear"]] as const) {
        const move = moves.find(m => m.cardId === cardId && m.from === from);
        for (const destination of ["base", "vanguard", "flankLeft", "flankRight", "rear"] as const) {
          const result = execute(state, actor, { type: "MOVE_BATTLE_BASE", cardId, from, destination });
          const valid = allowed.includes(cardId) && (from === "base"
            ? destination === "flankLeft" || destination === "flankRight"
            : destination === "base");
          expect(move?.destinations.includes(destination) ?? false).toBe(valid);
          expect(result.ok).toBe(valid);
        }
      }
      expect(hashStateV2(state)).toBe(hash);
    }
  });

  it("练习房只投影操作席的动作，双手牌可见性不会传到联机玩家", () => {
    const game = createActionState();
    const opponent = game.activePlayer === 0 ? 1 : 0;
    const response = cloneState(game);
    response.turnResponse = { priorityPlayer: opponent, consecutivePasses: 0, responseSummoned: [false, false] };
    response.flow = { kind: "TURN_RESPONSE", actor: game.activePlayer, priority: opponent };
    for (const state of [createGameV2(makeInput()), game, response]) {
      const viewer = state === response ? opponent : state.activePlayer;
      const hash = hashStateV2(state);
      const practice = projectSandboxBattleViewV2(state, hash);
      const current = projectBattleViewV2(state, viewer, hash);
      expect(practice).toEqual({ ...current, players: [
        projectBattleViewV2(state, 0, hash).players[0],
        projectBattleViewV2(state, 1, hash).players[1],
      ] });
      expect(current.players[viewer === 0 ? 1 : 0].hand).toEqual([]);
    }
  });

  it("逐张对照实际命令，支付组合不重复计数且不跨盘面复用", () => {
    const state = createActionState();
    const actor = state.activePlayer;
    const player = state.players[actor];
    const cover = player.deck.shift()!;
    const material = player.deck.shift()!;
    player.baseCovered.push(cover);
    player.baseCards.push(material);
    state.cards[cover].level = 7;
    state.cards[material].level = 3;
    player.hand.forEach((id, index) => { state.cards[id].level = [4, 5, 6, 3][index % 4]; });

    function compare() {
      const before = hashStateV2(state);
      const view = projectBattleViewV2(state, actor, before);
      const summons = view.legalActions.filter(a => a.type === "SUMMON_CHARACTER");
      const deploys = view.legalActions.filter(a => a.type === "DEPLOY_BASE");
      for (const cardId of player.hand) {
        expect(deploys.some(a => a.cardId === cardId)).toBe(execute(state, actor, { type: "DEPLOY_BASE", cardId }).ok);
        const action = summons.find(a => a.cardId === cardId);
        for (const destination of ["base", "vanguard", "flankLeft", "flankRight", "rear"] as const) {
          const result = execute(state, actor, { type: "SUMMON_CHARACTER", cardId, destination });
          expect(action?.destinations.includes(destination) ?? false).toBe(result.ok);
          if (result.ok) expect(Boolean(action?.requiresPayment)).toBe(result.state.decision?.kind === "SUMMON_PAYMENT");
        }
      }
      expect(hashStateV2(state)).toBe(before);
      return summons.filter(a => a.requiresPayment).map(a => state.cards[a.cardId].level);
    }
    expect(new Set(compare())).toEqual(new Set([4]));
    state.usage.summonPaymentBlockedCardIds = [cover];
    expect(compare()).toEqual([]);
    state.usage.summonPaymentBlockedCardIds = [];
    state.cards[material].level = 5;
    expect(new Set(compare())).toEqual(new Set([5, 6]));
    player.baseCovered.push(...player.deck.splice(0, 4));
    state.usage.summonsThisTurn[actor] = 3;
    expect(compare()).toEqual([]);
  });

  it("投影精确发布可执行卡牌与落点，并与权威内核使用同一判定", () => {
    const state = createActionState();
    const actor = state.activePlayer;
    const view = projectBattleViewV2(state, actor, hashStateV2(state));
    const handIds = new Set(state.players[actor].hand);
    const deploys = view.legalActions.filter((action) => action.type === "DEPLOY_BASE");
    const summons = view.legalActions.filter((action) => action.type === "SUMMON_CHARACTER");

    expect(new Set(deploys.map((action) => action.cardId))).toEqual(handIds);
    expect(new Set(summons.map((action) => action.cardId))).toEqual(handIds);
    expect(summons.every((action) => action.destinations.length === 5)).toBe(true);
    expect(view.legalActions.some((action) => action.type === "MOVE_BATTLE_BASE")).toBe(false);

    const blocked = cloneState(state);
    blocked.usage.baseDeployedThisTurn = true;
    const blockedView = projectBattleViewV2(blocked, actor, hashStateV2(blocked));
    expect(blockedView.legalActions.some((action) => action.type === "DEPLOY_BASE")).toBe(false);
  });

  it("号召按当前等级提示支付，支付前保留全部候选位置，直接号召只提供当前空位", () => {
    const state = createActionState();
    const actor = state.activePlayer;
    const player = state.players[actor];
    const material = player.hand.pop()!;
    player.field.vanguard = [material];
    state.cards[material].level = 4;
    const [raised, lowered, unaffordable] = player.hand;
    state.cards[raised].level = 3;
    state.cards[lowered].level = 4;
    state.cards[unaffordable].level = 5;
    state.modifiers = [
      { id: "raise", sourceCardId: material, targetCardId: raised, type: "level", value: 1, duration: "turn" },
      { id: "lower", sourceCardId: material, targetCardId: lowered, type: "level", value: -1, duration: "turn" },
    ];
    const before = hashStateV2(state);
    const summons = projectBattleViewV2(state, actor, before).legalActions.filter((action) => action.type === "SUMMON_CHARACTER");
    expect(summons.find((action) => action.cardId === raised)).toStrictEqual({
      type: "SUMMON_CHARACTER", cardId: raised, requiresPayment: true,
      destinations: ["base", "vanguard", "flankLeft", "flankRight", "rear"],
    });
    expect(summons.find((action) => action.cardId === lowered)).toStrictEqual({
      type: "SUMMON_CHARACTER", cardId: lowered, destinations: ["base", "flankLeft", "flankRight", "rear"],
    });
    expect(summons.some((action) => action.cardId === unaffordable)).toBe(false);
    for (const cardId of [raised, lowered, unaffordable]) {
      const action = summons.find((item) => item.cardId === cardId);
      const result = execute(state, actor, { type: "SUMMON_CHARACTER", cardId });
      expect(result.ok).toBe(action?.requiresPayment === true);
      for (const destination of ["base", "vanguard", "flankLeft", "flankRight", "rear"] as const) {
        expect(execute(state, actor, { type: "SUMMON_CHARACTER", cardId, destination }).ok)
          .toBe(action?.destinations.includes(destination) ?? false);
      }
    }
    expect(hashStateV2(state)).toBe(before);
  });

  it("满场仍可先支付，应对号召仅向持有优先权且具备应对能力的玩家开放", () => {
    const state = createActionState();
    const actor = state.activePlayer === 0 ? 1 : 0;
    state.flow = { kind: "TURN_RESPONSE", actor: state.activePlayer, priority: actor };
    state.turnResponse = { priorityPlayer: actor, consecutivePasses: 0, responseSummoned: [false, false] };
    const player = state.players[actor];
    player.baseCovered = player.deck.splice(0, 6);
    for (const zone of Object.values(player.field)) zone.push(player.deck.pop()!);
    const [paid, direct, noCounter] = player.hand;
    state.cards[paid].level = state.cards[noCounter].level = 4;
    state.cards[paid].printedKeywords = ["counter"];
    state.cards[direct].printedKeywords = ["counter"];
    const view = projectBattleViewV2(state, actor, hashStateV2(state));
    expect(view.legalActions.filter((item) => item.type === "SUMMON_CHARACTER")).toStrictEqual([{
      type: "SUMMON_CHARACTER", cardId: paid, requiresPayment: true,
      destinations: ["base", "vanguard", "flankLeft", "flankRight", "rear"],
    }]);
    expect(projectBattleViewV2(state, state.activePlayer, hashStateV2(state)).legalActions).toEqual([]);
    const result = execute(state, actor, { type: "SUMMON_CHARACTER", cardId: paid });
    expect(result.ok && result.state.decision?.kind).toBe("SUMMON_PAYMENT");
    state.turnResponse.responseSummoned[actor] = true;
    expect(projectBattleViewV2(state, actor, hashStateV2(state)).legalActions).toEqual([]);
  });

  it.each([[1, 1], [2, 3]] as const)("第 %i 回合投影的行动号召上限与内核一致", (turnNumber, limit) => {
    const state = createActionState();
    state.turnNumber = turnNumber;
    const actor = state.activePlayer;
    const cardId = state.players[actor].hand[0];
    for (const used of [limit - 1, limit]) {
      state.usage.summonsThisTurn[actor] = used;
      const view = projectBattleViewV2(state, actor, hashStateV2(state));
      expect(view.actionUsage.summonLimit).toBe(limit);
      expect(view.legalActions.some((item) => item.type === "SUMMON_CHARACTER")).toBe(used < limit);
      expect(execute(state, actor, { type: "SUMMON_CHARACTER", cardId, destination: "rear" }).ok).toBe(used < limit);
    }
  });

  it("由服务端自动完成回合开始抽 2，并重置回合用量后进入行动阶段", () => {
    const initial = createGameV2(makeInput());
    const first = executeCommandV2(initial, submitMulligan(initial, initial.firstPlayer));
    if (!first.ok) throw new Error(first.message);
    const other: PlayerIndex = initial.firstPlayer === 0 ? 1 : 0;
    const second = executeCommandV2(first.state, submitMulligan(first.state, other));
    if (!second.ok) throw new Error(second.message);

    const result = advanceAutomaticFlowV2(second.state);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const actor = result.state.activePlayer;
    expect(result.state.flow).toEqual({ kind: "ACTION", actor });
    expect(result.state.players[actor].hand).toHaveLength(8);
    expect(result.state.players[actor].deck).toHaveLength(42);
    expect(result.state.usage).toEqual({
      summonsThisTurn: [0, 0],
      baseDeployedThisTurn: false,
      movedCardIds: [],
      movementBlockedCardIds: [],
      enteredThisTurn: [],
      interceptUsedCardIds: [],
      attackedCardIdsByPlayer: [[], []],
      attackedTargetCardIdsThisTurn: [],
      characterOnlyAdditionalAttackCardIds: [],
      summonPaymentBlockedCardIds: [],
      minimumSummonPaymentLevelBlockedThisTurn: [null, null],
      effectUseKeysThisTurn: [],
      battlePhaseSkippedThisTurn: false,
      attackBlockedCardIds: [],
    });
    expect(result.events).toEqual([{ type: "TURN_CARDS_DRAWN", actor, count: 2 }]);
  });

  it.each([1, 2])("回合开始只剩 %i 张，抽完已有卡后立刻结束", remaining => {
    const state = createActionState();
    const actor = state.activePlayer;
    state.flow = { kind: "TURN_START", actor };
    const player = state.players[actor];
    player.retreat.push(...player.deck.splice(remaining));
    const result = advanceAutomaticFlowV2(state);
    if (!result.ok) throw new Error(result.message);
    expect(result.state.players[actor].hand).toEqual([...player.hand, ...player.deck]);
    expect(result.state.status).toBe("finished");
    expect(result.events).toEqual([
      { type: "TURN_CARDS_DRAWN", actor, count: remaining },
      { type: "GAME_WON", winner: actor === 0 ? 1 : 0, reason: "deck_empty" },
    ]);
  });

  it.each([1, 2])("基地部署前牌库剩 %i 张，补牌后立即按实际余量判定胜负", (remaining) => {
    const state = createActionState();
    const actor = state.activePlayer;
    const winner = actor === 0 ? 1 : 0;
    const player = state.players[actor];
    player.retreat.push(...player.deck.splice(remaining));
    const [cardId] = player.hand;
    const [drawn] = player.deck;
    const before = hashStateV2(state);
    const envelope: CommandEnvelopeV2 = {
      actor, commandId: "last-draw", expectedRevision: state.revision, command: { type: "DEPLOY_BASE", cardId },
    };
    const result = executeAuthoritativeCommandV2(state, envelope);
    if (!result.ok) throw new Error(result.message);
    expect(hashStateV2(state)).toBe(before);
    expect(executeAuthoritativeCommandV2(JSON.parse(JSON.stringify(state)), envelope)).toEqual(result);
    expect(result.state.revision).toBe(state.revision + 1);
    expect(result.state.players[actor].baseCovered).toEqual([cardId]);
    expect(result.state.players[actor].hand).toContain(drawn);
    expect(result.state.players[actor].deck).toHaveLength(remaining - 1);
    expect(validateStateInvariantsV2(result.state)).toEqual([]);
    const deployed = { type: "BASE_DEPLOYED", actor, cardId, drawnCount: 1 };
    if (remaining === 2) {
      expect(result.events).toEqual([deployed]);
      expect(result.state.status).toBe("playing");
      expect(allowedCommandTypesV2(result.state, actor)).toContain("END_ACTION_PHASE");
      return;
    }
    expect(result.events).toEqual([deployed, { type: "GAME_WON", winner, reason: "deck_empty" }]);
    expect(result.state).toMatchObject({
      status: "finished", winner, flow: { kind: "FINISHED", actor: winner }, decision: null, battle: null, turnResponse: null,
    });
    for (const seat of [0, 1] as const) {
      const view = projectBattleViewV2(result.state, seat, result.stateHash);
      expect(view.availableActions).toEqual([]);
      expect(view.legalActions).toEqual([]);
      expect(execute(result.state, seat, { type: "END_ACTION_PHASE" })).toMatchObject({ ok: false, code: "GAME_FINISHED" });
    }
  });

  it("基地部署每回合最多一次：手牌盖放 1 张后抽 1 张", () => {
    const state = createActionState();
    const actor = state.activePlayer;
    const cardId = state.players[actor].hand[0];
    const expectedDraw = state.players[actor].deck[0];
    const result = execute(state, actor, { type: "DEPLOY_BASE", cardId });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state.players[actor].baseCovered).toEqual([cardId]);
    expect(result.state.players[actor].hand).toHaveLength(8);
    expect(result.state.players[actor].hand).toContain(expectedDraw);
    expect(result.state.players[actor].deck).toHaveLength(41);
    expect(result.state.usage.baseDeployedThisTurn).toBe(true);
    expect(result.state.usage.enteredThisTurn).not.toContain(cardId);

    const secondCard = result.state.players[actor].hand[0];
    const repeated = execute(result.state, actor, { type: "DEPLOY_BASE", cardId: secondCard });
    expect(repeated.ok).toBe(false);
    if (!repeated.ok) expect(repeated.code).toBe("LIMIT_REACHED");
  });

  it("拒绝非当前玩家和伪造来源，拒绝时原状态摘要不变", () => {
    const state = createActionState();
    const actor = state.activePlayer;
    const other: PlayerIndex = actor === 0 ? 1 : 0;
    const before = hashStateV2(state);

    const wrongActor = execute(state, other, { type: "END_ACTION_PHASE" });
    const forged = execute(state, actor, { type: "DEPLOY_BASE", cardId: "forged-card" });

    expect(wrongActor.ok).toBe(false);
    if (!wrongActor.ok) expect(wrongActor.code).toBe("WRONG_ACTOR");
    expect(forged.ok).toBe(false);
    if (!forged.ok) expect(forged.code).toBe("INVALID_SOURCE");
    expect(hashStateV2(state)).toBe(before);
  });

  it("先攻首回合行动号召最多 1 次，Lv3 以下直接进场且不产生支付选择", () => {
    const state = createActionState();
    const actor = state.activePlayer;
    const [firstCard, secondCard] = state.players[actor].hand;
    const summoned = execute(state, actor, {
      type: "SUMMON_CHARACTER",
      cardId: firstCard,
      destination: "vanguard",
    });
    expect(summoned.ok).toBe(true);
    if (!summoned.ok) return;
    expect(summoned.state.players[actor].field.vanguard).toEqual([firstCard]);
    expect(summoned.state.usage.enteredThisTurn).toContain(firstCard);

    const repeated = execute(summoned.state, actor, {
      type: "SUMMON_CHARACTER",
      cardId: secondCard,
      destination: "rear",
    });
    expect(repeated.ok).toBe(false);
    if (!repeated.ok) expect(repeated.code).toBe("LIMIT_REACHED");
  });

  it("Lv4 以上号召要求至少撤退 1 张，且场上 Lv 合计必须精确相等", () => {
    const state = cloneState(createActionState());
    const actor = state.activePlayer;
    state.turnNumber = 2;
    const [summonId, level3Id, coveredId] = state.players[actor].hand;
    state.cards[summonId].level = 4;
    state.cards[level3Id].level = 3;
    state.players[actor].hand = state.players[actor].hand.filter(
      (id) => id !== level3Id && id !== coveredId,
    );
    state.players[actor].field.vanguard = [level3Id];
    state.players[actor].baseCovered = [coveredId];

    const requested = execute(state, actor, {
      type: "SUMMON_CHARACTER",
      cardId: summonId,
      destination: "rear",
    });
    expect(requested.ok).toBe(true);
    if (!requested.ok) return;
    expect(requested.state.decision?.kind).toBe("SUMMON_PAYMENT");
    if (requested.state.decision?.kind !== "SUMMON_PAYMENT") return;
    expect(JSON.parse(JSON.stringify(requested.state.decision))).toEqual(requested.state.decision);
    const hash = hashStateV2(requested.state);
    expect(projectBattleViewV2(requested.state, actor, hash).availableActions).toEqual(["ANSWER_DECISION", "CANCEL_SUMMON_PAYMENT"]);
    const paymentCards = projectBattleViewV2(requested.state, actor, hash).decisionCards;
    expect(paymentCards.find(card => card.instanceId === coveredId)?.paymentValue).toBe(1);
    expect(paymentCards.find(card => card.instanceId === level3Id)?.paymentValue).toBe(3);
    const other: PlayerIndex = actor === 0 ? 1 : 0;
    expect(projectBattleViewV2(requested.state, other, hash).pendingDecision).toBeNull();
    expect(projectBattleViewV2(requested.state, other, hash).decisionCards).toEqual([]);
    const cancelled = execute(requested.state, actor, { type: "CANCEL_SUMMON_PAYMENT", decisionId: requested.state.decision.id });
    expect(cancelled.ok).toBe(true);
    if (cancelled.ok) {
      expect(cancelled.state.decision).toBeNull();
      expect(cancelled.state.flow.kind).toBe("ACTION");
      expect(cancelled.state.players[actor].hand).toContain(summonId);
      expect(cancelled.events).toContainEqual({ type: "SUMMON_PAYMENT_CANCELLED", actor, cardId: summonId });
    }

    const stale = execute(requested.state, actor, {
      type: "ANSWER_DECISION",
      decisionId: "stale-decision",
      cardIds: [level3Id, coveredId],
    });
    expect(stale.ok).toBe(false);
    if (!stale.ok) expect(stale.code).toBe("STALE_DECISION");
    expect(hashStateV2(requested.state)).toBe(hash);

    const mismatch = execute(requested.state, actor, {
      type: "ANSWER_DECISION",
      decisionId: requested.state.decision.id,
      cardIds: [level3Id],
    });
    expect(mismatch.ok).toBe(false);
    if (!mismatch.ok) expect(mismatch.code).toBe("COST_MISMATCH");

    const result = execute(requested.state, actor, {
      type: "ANSWER_DECISION",
      decisionId: requested.state.decision.id,
      cardIds: [level3Id, coveredId],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state.decision?.kind).toBe("SUMMON_DESTINATION");
    expect(result.state.players[actor].field.vanguard).toEqual([]);
    expect(result.state.players[actor].baseCovered).toEqual([]);
    expect(result.state.players[actor].hand).toContain(summonId);
    expect(result.state.players[actor].retreat).toEqual([level3Id, coveredId]);
    if (result.state.decision?.kind !== "SUMMON_DESTINATION") return;
    expect(result.state.decision.choices).toEqual(expect.arrayContaining(["zone:vanguard", "zone:rear"]));
    const placed = execute(result.state, actor, {
      type: "ANSWER_DECISION",
      decisionId: result.state.decision.id,
      cardIds: ["zone:rear"],
    });
    expect(placed.ok).toBe(true);
    if (!placed.ok) return;
    expect(placed.state.players[actor].field.rear).toEqual([summonId]);
    expect(placed.state.players[actor].hand).not.toContain(summonId);
    expect(validateStateInvariantsV2(placed.state)).toEqual([]);
  });

  it("战基移动每张每回合一次，战区进基地保持正面", () => {
    const state = cloneState(createActionState());
    const actor = state.activePlayer;
    const movingId = state.players[actor].hand[0];
    state.players[actor].hand = state.players[actor].hand.filter((id) => id !== movingId);
    state.players[actor].field.vanguard = [movingId];

    const toBase = execute(state, actor, {
      type: "MOVE_BATTLE_BASE",
      cardId: movingId,
      from: "vanguard",
      destination: "base",
    });
    expect(toBase.ok).toBe(true);
    if (!toBase.ok) return;
    expect(toBase.state.players[actor].baseCards).toEqual([movingId]);
    expect(toBase.state.players[actor].baseCovered).toEqual([]);

    const repeated = execute(toBase.state, actor, {
      type: "MOVE_BATTLE_BASE",
      cardId: movingId,
      from: "base",
      destination: "rear",
    });
    expect(repeated.ok).toBe(false);
    if (!repeated.ok) expect(repeated.code).toBe("CARD_ALREADY_MOVED");

  });

  it("先攻盖放 Lv6 后号召 Lv3，不能通过战基移动把盖卡直接翻进战区", () => {
    const state = createActionState();
    const actor = state.firstPlayer;
    const [iron, surfer] = state.players[actor].hand;
    Object.assign(state.cards[iron], { cardNo: "SD01-012", level: 6, power: 6000 });
    Object.assign(state.cards[surfer], { cardNo: "SD01-018", level: 3, power: 2500 });
    const deployed = execute(state, actor, { type: "DEPLOY_BASE", cardId: iron });
    if (!deployed.ok) throw Error(deployed.message);
    const called = execute(deployed.state, actor, { type: "SUMMON_CHARACTER", cardId: surfer, destination: "flankLeft" });
    if (!called.ok) throw Error(called.message);
    const hash = hashStateV2(called.state);
    const view = projectBattleViewV2(called.state, actor, hash);
    expect(view.actionUsage.summonsUsed).toBe(1);
    expect(view.players[actor].field.flankLeft[0].instanceId).toBe(surfer);
    expect(view.legalActions.filter(a => a.type === "MOVE_BATTLE_BASE")).toEqual([]);
    for (const destination of ["vanguard", "flankLeft", "flankRight", "rear"] as const) {
      expect(execute(called.state, actor, { type: "MOVE_BATTLE_BASE", cardId: iron, from: "base", destination }))
        .toMatchObject({ ok: false, code: "INVALID_SOURCE" });
    }
    expect(called.state.players[actor].baseCovered).toEqual([iron]);
    expect(hashStateV2(called.state)).toBe(hash);
    const other = projectBattleViewV2(called.state, actor === 0 ? 1 : 0, hash);
    expect(other.players[actor].baseCovered).toEqual([]);
    expect(other.players[actor].baseCoveredCount).toBe(1);
  });

  it("本回合正面进场的角色不能战基移动", () => {
    const state = cloneState(createActionState());
    const actor = state.activePlayer;
    const cardId = state.players[actor].hand[0];
    state.players[actor].hand = state.players[actor].hand.filter((id) => id !== cardId);
    state.players[actor].field.flankLeft = [cardId];
    state.usage.enteredThisTurn = [cardId];

    const result = execute(state, actor, {
      type: "MOVE_BATTLE_BASE",
      cardId,
      from: "flankLeft",
      destination: "base",
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("CARD_ENTERED_THIS_TURN");
  });

  it("盖卡不能作为移动源，不因其正面信息与唯一角色同名改变拒绝原因", () => {
    const state = cloneState(createActionState());
    const actor = state.activePlayer;
    const [visible, covered] = state.players[actor].hand.splice(0, 2);
    state.cards[visible] = { ...state.cards[visible], printedKeywords: ["unique"] };
    state.cards[covered] = { ...state.cards[covered], name: state.cards[visible].name };
    state.players[actor].field.vanguard = [visible];
    state.players[actor].baseCovered = [covered];
    const view = projectBattleViewV2(state, actor, hashStateV2(state));
    expect(view.legalActions.some(action => action.type === "MOVE_BATTLE_BASE" && action.cardId === covered)).toBe(false);
    expect(execute(state, actor, { type: "MOVE_BATTLE_BASE", cardId: covered, from: "base", destination: "rear" }))
      .toMatchObject({ ok: false, code: "INVALID_SOURCE" });
    expect(state.players[actor].baseCovered).toEqual([covered]);
  });

  it("先攻首回合结束行动时跳过战斗，之后回合进入战斗开始", () => {
    const firstTurn = createActionState();
    const actor = firstTurn.activePlayer;
    const skipped = execute(firstTurn, actor, { type: "END_ACTION_PHASE" });
    expect(skipped.ok).toBe(true);
    if (!skipped.ok) return;
    expect(skipped.state.flow).toEqual({ kind: "TURN_RESPONSE_START", actor });

    const laterTurn = cloneState(firstTurn);
    laterTurn.turnNumber = 2;
    const battle = execute(laterTurn, actor, { type: "END_ACTION_PHASE" });
    expect(battle.ok).toBe(true);
    if (battle.ok) expect(battle.state.flow).toEqual({ kind: "BATTLE_START", actor });
  });

  it("所有外部稳定状态共用一张允许命令表，非授权命令一律不改变状态摘要", () => {
    const action = createActionState();
    const actor = action.activePlayer;
    const other: PlayerIndex = actor === 0 ? 1 : 0;
    expect(allowedCommandTypesV2(action, actor)).toEqual([
      "DEPLOY_BASE", "SUMMON_CHARACTER", "MOVE_BATTLE_BASE", "ACTIVATE_EFFECT", "END_ACTION_PHASE",
    ]);
    expect(allowedCommandTypesV2(action, other)).toEqual([]);

    const flowCases = [
      [{ kind: "BATTLE_ADJUST", actor }, ["SUBMIT_BATTLE_LAYOUT"]],
      [{ kind: "BATTLE_FLANK_CHOICE", actor, choices: ["flankLeft", "flankRight"] }, ["CHOOSE_FLANK_ATTACKER"]],
      [{ kind: "BATTLE_ATTACK", actor, zone: "vanguard", attackerId: "attacker" }, ["DECLARE_ATTACK", "PASS_ATTACK_OPPORTUNITY"]],
      [{ kind: "BATTLE_TARGET", actor, attackerId: "attacker" }, ["DECLARE_ATTACK"]],
      [{ kind: "BATTLE_RESPONSE", actor, priority: other }, ["SUMMON_CHARACTER", "ACTIVATE_KEYWORD", "ACTIVATE_EFFECT", "PASS_PRIORITY"]],
      [{ kind: "TURN_RESPONSE", actor, priority: other }, ["SUMMON_CHARACTER", "ACTIVATE_EFFECT", "PASS_PRIORITY"]],
      [{ kind: "END_EXPIRE", actor }, []],
    ] as const;
    for (const [flow, expected] of flowCases) {
      const state = { ...action, flow } as GameStateV2;
      const policyActor = "priority" in flow ? flow.priority : actor;
      expect(allowedCommandTypesV2(state, policyActor)).toEqual(expected);
    }

    const automaticFlows: FlowStateV2[] = [
      { kind: "TURN_START", actor },
      { kind: "BATTLE_START", actor },
      { kind: "BATTLE_NEXT", actor },
      { kind: "TURN_RESPONSE_START", actor },
      { kind: "END_TRIGGER", actor },
      { kind: "END_EXPIRE", actor },
      { kind: "END_DISCARD", actor },
      { kind: "TURN_SWITCH", actor },
    ];
    for (const flow of automaticFlows) {
      expect(allowedCommandTypesV2({ ...action, flow }, actor)).toEqual([]);
      expect(allowedCommandTypesV2({ ...action, flow }, other)).toEqual([]);
    }

    const forbidden: GameCommandV2[] = [
      { type: "SUBMIT_MULLIGAN", cardIds: [] },
      { type: "ANSWER_DECISION", decisionId: "forged", cardIds: [] },
      { type: "SUBMIT_BATTLE_LAYOUT", layout: { vanguard: null, flankLeft: null, flankRight: null, rear: null }, flankOrder: ["flankLeft", "flankRight"] },
      { type: "CHOOSE_FLANK_ATTACKER", zone: "flankLeft" },
      { type: "DECLARE_ATTACK", attackerId: "forged", target: { kind: "breach", zone: "vanguard" } },
      { type: "PASS_ATTACK_OPPORTUNITY", attackerId: "forged" },
      { type: "PASS_PRIORITY" },
    ];
    const before = hashStateV2(action);
    for (const gameCommand of forbidden) {
      const result = execute(action, actor, gameCommand);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.code).toBe("INVALID_FLOW");
      expect(hashStateV2(action)).toBe(before);
    }
  });
});
