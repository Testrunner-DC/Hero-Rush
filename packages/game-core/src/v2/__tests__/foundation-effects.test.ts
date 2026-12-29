import { describe, expect, it } from "vitest";
import {
  applyAtomicOperationsV2, collectTriggeredEffectsV2, effectiveKeywordsV2, effectiveValueV2, executeAuthoritativeCommandV2,
  prepareTriggerResolutionV2, projectBattleViewV2, type GameStateV2,
} from "../index";
import { fixture } from "./expansionFixture";

describe("1.04 数值与效果取得的独立时点", () => {
  it("301.39 免疫按当前来源等级逐次检查，角色自己的效果不被拦截", () => {
    const { state, own, foe, put, putPrinted } = fixture();
    const target = putPrinted(own.baseCards, "BP01-062");
    const source = put(foe.field.vanguard, "opponent", foe);
    const lock = { kind: "FORBID_MOVE", cardId: target } as const;
    expect(applyAtomicOperationsV2(state, [lock], target).trace[0].succeeded).toBe(true);
    const result = applyAtomicOperationsV2(state, [
      lock,
      { kind: "ADD_MODIFIER", modifier: { id: "raise", type: "level", sourceCardId: source,
        targetCardId: source, value: 1, duration: "turn" } },
      lock,
    ], source);
    expect(result.trace.map(item => item.succeeded)).toEqual([false, true, true]);
    expect(result.state.usage.movementBlockedCardIds).toEqual([target]);
  });

  it("304.1.g.4 选择跳过或仅确认发动都不会展示手牌，真正结算时只展示一次", () => {
    const { state, actor, own, foe, put, putPrinted } = fixture();
    const target = put(own.field.vanguard);
    const loki = putPrinted(own.hand, "BP01-063");
    const enemy = put(foe.field.rear, "enemy", foe);
    state.cards[enemy].power = 3000;
    const loss = applyAtomicOperationsV2(state, [{ kind: "ADD_MODIFIER", modifier: {
      id: "loss", type: "power", value: -500, sourceCardId: enemy, targetCardId: target, duration: "turn",
    } }]);
    const pending = prepareTriggerResolutionV2(loss.state, collectTriggeredEffectsV2(loss.state, loss.events));
    const reply = (s: GameStateV2, id: string) => {
      const result = executeAuthoritativeCommandV2(JSON.parse(JSON.stringify(s)), {
        actor, commandId: "answer-" + s.revision, expectedRevision: s.revision,
        command: { type: "ANSWER_DECISION", decisionId: s.decision!.id, cardIds: [id] },
      });
      if (!result.ok) throw Error(result.message);
      return result;
    };
    expect(pending.state.decision?.kind).toBe("OPTIONAL_EFFECT");
    expect(projectBattleViewV2(pending.state, actor === 0 ? 1 : 0, "test").pendingDecision).toBeNull();
    const declined = reply(pending.state, "skip");
    expect(declined.state.players[actor].hand).toEqual([loki]);
    const yes = reply(pending.state, "resolve");
    expect(yes.state.decision?.kind).toBe("EFFECT_TARGETS");
    expect([...pending.events, ...declined.events, ...yes.events].map(e => e.type)).not.toContain("CARDS_REVEALED");
    const result = reply(yes.state, enemy);
    expect(result.events.filter(e => e.type === "CARDS_REVEALED")).toMatchObject([
      { presentationOnly: true, cards: [{ instanceId: loki }] },
    ]);
    expect(result.state.players[actor].void).toEqual([loki]);
    expect(result.state.players[actor === 0 ? 1 : 0].void).toEqual([enemy]);
  });

  it("301.40.b 反毒液离开后重新获得后卫射程常驻，协同作战能响应", () => {
    const { state, own, putPrinted } = fixture();
    const target = putPrinted(own.field.rear, "SD03-004");
    const watcher = putPrinted(own.field.vanguard, "SD01-003");
    const blocker = putPrinted(state.attachments[target] = [], "SP01-067");
    const result = applyAtomicOperationsV2(state, [{ kind: "DETACH", cardId: blocker, destination: "retreat" }]);
    expect(effectiveValueV2(result.state, target, "range")).toBe(state.cards[target].range + 2);
    expect(collectTriggeredEffectsV2(result.state, result.events).map(e => e.sourceCardId)).toContain(watcher);
  });
  it("301.40.c 盖卡数从一变二只改变既有加成，之后新获得加成仍触发战争机器", () => {
    const { state, own, put, putPrinted } = fixture();
    const host = putPrinted(own.field.vanguard, "SD02-001");
    const watcher = putPrinted(own.field.rear, "SD01-003");
    put(own.baseCovered);
    const second = put(own.baseCards);
    const before = effectiveValueV2(state, host, "power");
    const changed = applyAtomicOperationsV2(state, [{ kind: "COVER", cardId: second }]);
    expect(effectiveValueV2(changed.state, host, "power")).toBe(before + 1000);
    expect(collectTriggeredEffectsV2(changed.state, changed.events).map(e => e.sourceCardId)).not.toContain(watcher);
    const fresh = applyAtomicOperationsV2(changed.state, [{ kind: "ADD_MODIFIER", modifier: {
      id: "fresh", type: "power", value: 500, sourceCardId: watcher, targetCardId: host, duration: "turn",
    } }]);
    expect(collectTriggeredEffectsV2(fresh.state, fresh.events).map(e => e.sourceCardId)).toContain(watcher);
  });

  it("301.40.b 后卫黑豹离开，敌方先锋不再受减值，恢复战力不等于新获得战力加成", () => {
    const { state, own, foe, put, putPrinted } = fixture();
    const target = put(own.field.vanguard);
    const watcher = putPrinted(own.field.rear, "SD01-003");
    const panther = putPrinted(foe.field.rear, "SD02-003", foe);
    expect(effectiveValueV2(state, target, "power")).toBe(4500);
    const after = applyAtomicOperationsV2(state, [{ kind: "RETREAT", cardIds: [panther] }]);
    expect(effectiveValueV2(after.state, target, "power")).toBe(5000);
    expect(collectTriggeredEffectsV2(after.state, after.events).map(e => e.sourceCardId)).not.toContain(watcher);
  });

  it("301.40.b 撤去结附的常驻加成不应触发手牌中洛基的减力裁剪", () => {
    const { state, own, foe, put, putPrinted } = fixture();
    const target = put(own.field.vanguard);
    const watcher = putPrinted(own.hand, "BP01-063");
    const armor = putPrinted(state.attachments[target] = [], "SD01-002");
    const opponent = put(foe.field.rear, "enemy", foe);
    state.cards[opponent].power = 3000;
    const after = applyAtomicOperationsV2(state, [{ kind: "DETACH", cardId: armor, destination: "retreat" }]);
    expect(effectiveValueV2(after.state, target, "power")).toBe(5000);
    expect(collectTriggeredEffectsV2(after.state, after.events).map(e => e.sourceCardId)).not.toContain(watcher);
  });

  it("301.33.a 失去效果期间禁止新获得能力，不能用失败的授予支付『如此做后』", () => {
    const { state, actor, own, put, putPrinted } = fixture();
    const target = putPrinted(own.field.vanguard, "SD03-006");
    const blocker = putPrinted(state.attachments[target] = [], "SP01-067");
    const source = put(own.field.rear);
    const outcome = applyAtomicOperationsV2(state, [
      { kind: "GRANT_KEYWORD", grant: { id: "blocked", sourceCardId: source, targetCardId: target, keyword: "combo", duration: "turn" } },
      { kind: "DRAW", actor, count: 1, requiresPreviousSuccess: true },
      { kind: "DETACH", cardId: blocker, destination: "retreat" },
    ]);
    expect(outcome.trace.map(step => step.succeeded)).toEqual([false, false, true]);
    expect(outcome.events.map(e => e.type)).not.toContain("KEYWORD_GRANTED");
    expect(outcome.state.players[actor].hand).toEqual([]);
    expect(effectiveKeywordsV2(outcome.state, target)).toEqual(["unique"]);
  });

  it("301.33.a 被反毒液压制的角色不能新获得复制效果", () => {
    const { state, own, put, putPrinted } = fixture();
    const target = put(own.field.vanguard);
    putPrinted(state.attachments[target] = [], "SP01-067");
    const source = put(own.field.rear);
    const original = putPrinted(own.retreat, "SD01-003");
    const result = applyAtomicOperationsV2(state, [{ kind: "GRANT_COPIED_EFFECTS", grant: {
      id: "copy", sourceCardId: source, targetCardId: target, copiedFromCardId: original,
      copiedCardNo: "SD01-003", duration: "turn",
    } }]);
    expect(result.trace[0].succeeded).toBe(false);
    expect(result.events.map(e => e.type)).not.toContain("CARD_EFFECTS_COPIED");
    expect(result.state.effectCopies).toEqual([]);
  });

  it("301.32.a.3 本回合失去拦截后不能再次获得拦截，其他关键词仍可授予", () => {
    const { state, own, put } = fixture();
    const target = put(own.field.vanguard);
    const source = put(own.field.rear);
    state.cards[target].printedKeywords = ["intercept"];
    const result = applyAtomicOperationsV2(state, [
      { kind: "LOSE_KEYWORD", cardId: target, keyword: "intercept" },
      { kind: "GRANT_KEYWORD", grant: { id: "again", sourceCardId: source, targetCardId: target, keyword: "intercept", duration: "turn" } },
      { kind: "GRANT_KEYWORD", grant: { id: "other", sourceCardId: source, targetCardId: target, keyword: "combo", duration: "turn" } },
    ]);
    expect(result.trace.map(step => step.succeeded)).toEqual([true, false, true]);
    expect(effectiveKeywordsV2(result.state, target)).toEqual(["combo"]);
  });
});
