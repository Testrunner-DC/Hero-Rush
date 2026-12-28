import { describe, expect, it } from "vitest";
import type { Card } from "../../types/card";
import {
  createGameV2, executeAuthoritativeCommandV2, hashStateV2, otherPlayerV2, projectBattleViewV2,
  projectObserverBattleViewV2, validateStateInvariantsV2,
  type GameCommandV2, type GameStateV2, type PlayerIndex,
} from "../index";

function submit(state: GameStateV2, actor: PlayerIndex, command: GameCommandV2) {
  const result = executeAuthoritativeCommandV2(state, {
    actor, command, expectedRevision: state.revision, commandId: `covered-${state.revision}`,
  });
  if (!result.ok) throw new Error(result.message);
  return result;
}

function triggerHackerArrow(chooser: PlayerIndex) {
  const owner = otherPlayerV2(chooser);
  const player = (name: string) => ({
    name,
    mainDeck: Array.from({ length: 50 }, (_, i) => `${name}-main-${i}`),
    rushDeck: Array.from({ length: 9 }, (_, i) => `${name}-rush-${i}`),
  });
  const players = [player("Alpha"), player("Beta")] as const;
  const cardDefinitions = players.flatMap(({ mainDeck, rushDeck }) =>
    [...mainDeck, ...rushDeck].map((id, i): Card => ({
      id, card_no: id, name: id, card_type: i < 50 ? 1 : 2, card_type_name: "测试", cost: 1, cost_name: "1",
      attribute: 4, attribute_name: "绿", attribute_color: "#080", pp_value: null, dp_value: null,
      power: i < 50 ? "1000" : null, signal_color: null, signal_color_text: null, feature: null,
      feature_text: null, effect: "", package: "TEST", package_short: "T", rarity: 1, rarity_code: "C",
      rarity_cn: "普通", rarity_color: "#000", image_url: "", r: 1,
    })));
  const state = createGameV2({ matchId: "hidden-base", seed: "hidden-base", cardDefinitions, players: [...players] });
  state.status = "playing";
  state.firstPlayer = state.activePlayer = owner;
  state.flow = { kind: "ACTION", actor: owner };
  state.decision = null;
  const enemy = state.players[owner];
  const ally = state.players[chooser];
  const hacker = ally.deck.shift()!;
  const airbag = enemy.deck.shift()!;
  state.cards[hacker].cardNo = "BP01-091";
  state.cards[airbag].cardNo = "BP01-108";
  ally.field.vanguard.push(hacker);
  enemy.field.vanguard.push(airbag);
  enemy.baseCovered.push(enemy.deck.shift()!);
  const covered = [...enemy.baseCovered, ...enemy.deck.slice(0, 2)];
  const cost = enemy.hand[0];
  state.cards[cost].features = ["复仇者联盟"];
  expect(validateStateInvariantsV2(state)).toEqual([]);

  // The two cards are actually covered by BP01-108, so the optional trigger
  // contains the original placement event as well as the target choices.
  const activation = submit(state, owner, {
    type: "ACTIVATE_EFFECT", sourceCardId: airbag, effectId: "airbag-arrow-hawkeye",
  });
  const triggered = submit(activation.state, owner, {
    type: "ANSWER_DECISION", decisionId: activation.state.decision!.id, cardIds: [cost],
  });
  expect(triggered.state.players[owner].baseCovered).toEqual(covered);
  expect(triggered.state.decision).toMatchObject({
    kind: "OPTIONAL_EFFECT", actor: chooser,
    continuation: { effect: { sourceCardId: hacker, effectId: "hacker-arrow-hawkeye" } },
  });
  const targets = submit(triggered.state, chooser, {
    type: "ANSWER_DECISION", decisionId: triggered.state.decision!.id, cardIds: ["resolve"],
  });
  expect(targets.state.decision).toMatchObject({ kind: "EFFECT_TARGETS", actor: chooser, min: 1, max: 1 });
  return { owner, covered, optional: triggered.state, targets: targets.state };
}

describe.each([0, 1] as const)("BP01-091 黑客箭由玩家 %i 选弃牌，服务端随机撤退敌方盖卡", chooser => {
  it("可选触发和选牌两步均隐藏敌方盖卡的实例、卡面和触发事件中的身份", () => {
    const { owner, covered, optional, targets } = triggerHackerArrow(chooser);
    for (const state of [optional, targets]) {
      const hash = hashStateV2(state);
      const view = projectBattleViewV2(state, chooser, hash);
      const publicView = projectObserverBattleViewV2(state, "public", hash);
      expect(view.pendingDecision?.kind).toBe(state.decision!.kind);
      expect(view.players[owner].baseCoveredCount).toBe(3);
      expect(view.players[owner].baseCovered).toEqual([]);
      for (const projection of [view, publicView]) {
        const serialized = JSON.stringify(projection);
        for (const id of covered) {
          expect(serialized).not.toContain(id);
          expect(serialized).not.toContain(JSON.stringify(state.cards[id].definitionId));
        }
      }
      const ownView = projectBattleViewV2(state, owner, hash);
      expect(ownView.pendingDecision).toBeNull();
      expect(ownView.players[owner].baseCovered.map(card => card.instanceId)).toEqual(covered);
      expect(hashStateV2(state)).toBe(hash);
    }
    const view = projectBattleViewV2(targets, chooser, hashStateV2(targets));
    const hand = targets.players[chooser].hand;
    expect(view.decisionCards.map(card => card.instanceId)).toEqual(hand);
    expect(view.pendingDecision?.choices).toEqual(hand);
  });

  it("随机无放回，原始存档重放得到相同结果，未抽中的盖卡保持隐藏", () => {
    const { owner, covered, targets } = triggerHackerArrow(chooser);
    const cost = targets.players[chooser].hand[0];
    const command: GameCommandV2 = { type: "ANSWER_DECISION", decisionId: targets.decision!.id, cardIds: [cost] };
    const resolve = () => submit(structuredClone(targets), chooser, command);
    const result = resolve();
    expect(result).toEqual(resolve());
    expect(result.state.randomState).not.toEqual(targets.randomState);
    const remaining = result.state.players[owner].baseCovered;
    expect(remaining).toHaveLength(1);
    const retired = result.state.players[owner].retreat.filter(id => covered.includes(id));
    expect(retired).toHaveLength(2);
    expect(new Set([...retired, ...remaining])).toEqual(new Set(covered));
    expect(result.events).toContainEqual(expect.objectContaining({ type: "CARDS_RETREATED", cardIds: retired }));
    expect(JSON.stringify(projectBattleViewV2(result.state, chooser, "test"))).not.toContain(remaining[0]);
    expect(result.state.players[chooser].retreat).toEqual([cost]);
    expect(result.state.decision).toBeNull();
    expect(validateStateInvariantsV2(result.state)).toEqual([]);
  });

  it("拒绝代答、盖卡位置代号、实体与混合提交，原决策仍可继续", () => {
    const { owner, covered, targets } = triggerHackerArrow(chooser);
    const stateHash = hashStateV2(targets);
    const decisionId = targets.decision!.id;
    const cost = targets.players[chooser].hand[0];
    const answer = (actor: PlayerIndex, cardIds: string[]) => executeAuthoritativeCommandV2(targets, {
      actor, expectedRevision: targets.revision, commandId: "invalid-payload",
      command: { type: "ANSWER_DECISION", decisionId, cardIds },
    });
    expect(answer(owner, [cost])).toMatchObject({ ok: false, code: "NOT_DECISION_ACTOR" });
    for (const id of [...covered, "hidden:base:0", "hidden:base:1", "hidden:base:99", "unknown"]) {
      expect(answer(chooser, [id])).toMatchObject({ ok: false, code: "CHOICE_NOT_AVAILABLE", stateHash });
      expect(answer(chooser, [cost, id])).toMatchObject({ ok: false, code: "INVALID_CHOICE_COUNT", stateHash });
      expect(hashStateV2(targets)).toBe(stateHash);
    }
    expect(answer(chooser, [cost]).ok).toBe(true);
  });
});
