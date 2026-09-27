import { afterEach, describe, expect, it } from "vitest";
import type { Card } from "../../types/card";
import {
  clearEffectRegistryForTestsV2,
  createGameV2,
  executeAuthoritativeCommandV2,
  hashStateV2,
  projectBattleViewV2,
  registerEffectV2,
  STATE_HASH_CONTRACT_V2,
  STATE_SNAPSHOT_CONTRACT_V2,
  validateStateInvariantsV2,
} from "../index";
import type {
  CommandEnvelopeV2,
  CreateGameInputV2,
  GameCommandV2,
  GameStateV2,
  PlayerIndex,
} from "../index";

function definition(id: string, type: 1 | 2): Card {
  return {
    id,
    card_no: id,
    name: id,
    card_type: type,
    card_type_name: type === 1 ? "角色卡" : "冲击卡",
    cost: 1,
    cost_name: "1",
    attribute: 1,
    attribute_name: "测试",
    attribute_color: "#000",
    pp_value: null,
    dp_value: null,
    power: type === 1 ? "1000" : null,
    signal_color: null,
    signal_color_text: null,
    feature: null,
    feature_text: null,
    effect: type === 1 ? "恢复夹具效果" : "",
    package: "TEST",
    package_short: "T",
    rarity: 1,
    rarity_code: "C",
    rarity_cn: "普通",
    rarity_color: "#000",
    image_url: `/cards/${id}.png`,
    r: 1,
  };
}

function fixtureInput(): CreateGameInputV2 {
  const main0 = Array.from({ length: 50 }, (_, index) => `REC-A-${index}`);
  const rush0 = Array.from({ length: 9 }, (_, index) => `REC-AR-${index}`);
  const main1 = Array.from({ length: 50 }, (_, index) => `REC-B-${index}`);
  const rush1 = Array.from({ length: 9 }, (_, index) => `REC-BR-${index}`);
  return {
    matchId: "interaction-recovery-golden",
    seed: "interaction-recovery-golden-v1",
    cardDataVersion: "recovery-fixture-v1",
    engineVersion: "2.0.0-framework-rc1",
    cardDefinitions: [
      ...main0.map((id) => definition(id, 1)),
      ...rush0.map((id) => definition(id, 2)),
      ...main1.map((id) => definition(id, 1)),
      ...rush1.map((id) => definition(id, 2)),
    ],
    players: [
      { name: "恢复测试 A", mainDeck: main0, rushDeck: rush0 },
      { name: "恢复测试 B", mainDeck: main1, rushDeck: rush1 },
    ],
  };
}

function execute(state: GameStateV2, actor: PlayerIndex, command: GameCommandV2, commandId = `recovery-${state.revision}`) {
  return executeAuthoritativeCommandV2(state, {
    actor,
    commandId,
    expectedRevision: state.revision,
    command,
  });
}

function actionState(): GameStateV2 {
  let state = createGameV2(fixtureInput());
  for (let index = 0; index < 2; index += 1) {
    const actor = state.decision?.actor;
    if (actor === undefined) throw new Error("恢复夹具缺少调度者");
    const result = execute(state, actor, { type: "SUBMIT_MULLIGAN", cardIds: [] }, `setup-${index + 1}`);
    if (!result.ok) throw new Error(result.message);
    state = result.state;
  }
  return state;
}

function recoverAndExecute(state: GameStateV2, actor: PlayerIndex, command: GameCommandV2, commandId: string) {
  const restored = JSON.parse(JSON.stringify(state)) as GameStateV2;
  expect(hashStateV2(restored)).toBe(hashStateV2(state));
  expect(validateStateInvariantsV2(restored)).toEqual([]);
  const envelope: CommandEnvelopeV2 = {
    actor,
    commandId,
    expectedRevision: state.revision,
    command,
  };
  const live = executeAuthoritativeCommandV2(state, envelope);
  const recovered = executeAuthoritativeCommandV2(restored, envelope);
  expect(recovered).toEqual(live);
  if (!live.ok) throw new Error(`${live.code}: ${live.message}`);
  return live;
}

function checkpointSummary(state: GameStateV2, actor: PlayerIndex) {
  const other: PlayerIndex = actor === 0 ? 1 : 0;
  const stateHash = hashStateV2(state);
  const actorView = projectBattleViewV2(state, actor, stateHash);
  const otherView = projectBattleViewV2(state, other, stateHash);
  return {
    stateHashContract: STATE_HASH_CONTRACT_V2,
    snapshotContract: STATE_SNAPSHOT_CONTRACT_V2,
    stateHash,
    revision: state.revision,
    flow: state.flow,
    decision: state.decision,
    actorActions: actorView.availableActions,
    actorDecision: actorView.pendingDecision,
    otherActions: otherView.availableActions,
    otherDecision: otherView.pendingDecision,
    otherVisibleActorHand: otherView.players[actor].hand,
  };
}

function resultSummary(result: ReturnType<typeof recoverAndExecute>) {
  return {
    stateHash: result.stateHash,
    revision: result.state.revision,
    flow: result.state.flow,
    decision: result.state.decision,
    eventTypes: result.events.map((event) => event.type),
  };
}

afterEach(() => clearEffectRegistryForTestsV2());

describe("P1 交互恢复黄金夹具", () => {
  it("目标选择检查点可分别恢复后取消或完成", () => {
    const state = structuredClone(actionState());
    const actor = state.activePlayer;
    const defender: PlayerIndex = actor === 0 ? 1 : 0;
    const sourceCardId = state.players[actor].hand[0];
    const targetCardId = state.players[defender].hand.shift();
    if (!targetCardId) throw new Error("恢复夹具缺少目标");
    state.players[defender].field.vanguard = [targetCardId];
    registerEffectV2({
      cardNo: state.cards[sourceCardId].cardNo,
      effectId: "recovery-targeted-retreat",
      label: "恢复夹具·目标撤退",
      activation: "action",
      sourceZones: ["hand"],
      ruleRefs: ["304.2"],
      targeting: () => ({ choices: [targetCardId], min: 1, max: 1, prompt: "选择 1 名敌方角色" }),
      buildOperations: (_state, _actor, _source, targets) => [{ kind: "RETREAT", cardIds: [...targets] }],
    });
    const requested = execute(state, actor, { type: "ACTIVATE_EFFECT", sourceCardId, effectId: "recovery-targeted-retreat" });
    if (!requested.ok || requested.state.decision?.kind !== "EFFECT_TARGETS") throw new Error("未建立目标选择检查点");
    const decisionId = requested.state.decision.id;
    const cancelled = recoverAndExecute(requested.state, actor, { type: "CANCEL_EFFECT_TARGETS", decisionId }, "target-cancel");
    const resolved = recoverAndExecute(requested.state, actor, { type: "ANSWER_DECISION", decisionId, cardIds: [targetCardId] }, "target-resolve");
    expect({
      checkpoint: checkpointSummary(requested.state, actor),
      cancelled: resultSummary(cancelled),
      resolved: resultSummary(resolved),
      targetRetreated: resolved.state.players[defender].retreat.includes(targetCardId),
    }).toMatchSnapshot();
  });

  it("可选效果检查点可分别恢复后执行或跳过", () => {
    const state = actionState();
    const actor = state.activePlayer;
    const sourceCardId = state.players[actor].hand[0];
    const deployCardId = state.players[actor].hand[1];
    state.players[actor].hand = state.players[actor].hand.filter((id) => id !== sourceCardId);
    state.players[actor].baseCards = [sourceCardId];
    registerEffectV2({
      cardNo: state.cards[sourceCardId].cardNo,
      effectId: "recovery-optional-draw",
      label: "恢复夹具·可选抽牌",
      trigger: "BASE_DEPLOYED",
      sourceZones: ["base"],
      optional: true,
      ruleRefs: ["304.1"],
      buildOperations: () => [{ kind: "DRAW", actor, count: 1 }],
    });
    const requested = execute(state, actor, { type: "DEPLOY_BASE", cardId: deployCardId });
    if (!requested.ok || requested.state.decision?.kind !== "OPTIONAL_EFFECT") throw new Error("未建立可选效果检查点");
    const decisionId = requested.state.decision.id;
    const resolved = recoverAndExecute(requested.state, actor, { type: "ANSWER_DECISION", decisionId, cardIds: ["resolve"] }, "optional-resolve");
    const skipped = recoverAndExecute(requested.state, actor, { type: "ANSWER_DECISION", decisionId, cardIds: ["skip"] }, "optional-skip");
    expect({
      checkpoint: checkpointSummary(requested.state, actor),
      resolved: resultSummary(resolved),
      skipped: resultSummary(skipped),
      handDelta: resolved.state.players[actor].hand.length - skipped.state.players[actor].hand.length,
    }).toMatchSnapshot();
  });

  it("同时触发排序检查点恢复后保持提交顺序", () => {
    const state = actionState();
    const actor = state.activePlayer;
    const sourceCardId = state.players[actor].hand[0];
    const deployCardId = state.players[actor].hand[1];
    state.players[actor].hand = state.players[actor].hand.filter((id) => id !== sourceCardId);
    state.players[actor].baseCards = [sourceCardId];
    for (const [effectId, value] of [["recovery-first", 100], ["recovery-second", 200]] as const) {
      registerEffectV2({
        cardNo: state.cards[sourceCardId].cardNo,
        effectId,
        label: effectId,
        trigger: "BASE_DEPLOYED",
        sourceZones: ["base"],
        ruleRefs: ["304.1"],
        buildOperations: (_state, _actor, source) => [{
          kind: "ADD_MODIFIER",
          modifier: { id: effectId, sourceCardId: source, targetCardId: source, type: "power", value, duration: "turn" },
        }],
      });
    }
    const requested = execute(state, actor, { type: "DEPLOY_BASE", cardId: deployCardId });
    if (!requested.ok || requested.state.decision?.kind !== "ORDER_TRIGGERS") throw new Error("未建立同时触发排序检查点");
    const order = [...requested.state.decision.choices].reverse();
    const ordered = recoverAndExecute(requested.state, actor, {
      type: "ANSWER_DECISION",
      decisionId: requested.state.decision.id,
      cardIds: order,
    }, "trigger-order");
    expect({
      checkpoint: checkpointSummary(requested.state, actor),
      submittedOrder: order,
      result: resultSummary(ordered),
      resolvedTail: ordered.state.effects.resolvedEffectIds.slice(-2),
    }).toMatchSnapshot();
  });

  it("回合应对检查点跨两次恢复后确定结束并切换回合", () => {
    const state = structuredClone(actionState());
    const actor = state.activePlayer;
    const responder: PlayerIndex = actor === 0 ? 1 : 0;
    state.flow = { kind: "TURN_RESPONSE", actor, priority: responder };
    state.turnResponse = { priorityPlayer: responder, consecutivePasses: 0, responseSummoned: [false, false] };
    const first = recoverAndExecute(state, responder, { type: "PASS_PRIORITY" }, "response-pass-1");
    const second = recoverAndExecute(first.state, actor, { type: "PASS_PRIORITY" }, "response-pass-2");
    expect({
      checkpoint: checkpointSummary(state, responder),
      first: resultSummary(first),
      second: resultSummary(second),
      nextActor: second.state.activePlayer,
      nextTurn: second.state.turnNumber,
    }).toMatchSnapshot();
  });
});
