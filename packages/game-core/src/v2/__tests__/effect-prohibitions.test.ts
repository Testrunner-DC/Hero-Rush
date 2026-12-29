import { createScenarioRoster } from "./scenarioRoster";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { CardDatabase } from "../../types/card";
import {
  applyAtomicOperationsV2, collectTriggeredEffectsV2, effectiveKeywordsV2,
  executeAuthoritativeCommandV2, getEffectV2, prepareEffectResolutionV2, projectBattleViewV2,
  type GameCommandV2, type GameEventV2, type GameStateV2, type PlayerIndex,
} from "../index";
import { inspectActivationV2 } from "../effects/activation";
import { settleCommandV2 } from "../kernel";
import { successV2 } from "../commands/commandResult";
import { createSummonInspectorV2 } from "../summonRules";

const { cards } = JSON.parse(readFileSync(new URL("../../../../../public/cards.json", import.meta.url), "utf8")) as CardDatabase;
const prints = ["BP01-050", "BP01-062", "BP01-093", "BP01-099", "SD03-006", "SD03-014", "SD04-007",
  "SP01-003", "SP01-007", "SP01-047", "SP01-050", "SP01-061", "SP01-067", "SP01-079", "SD03-001",
  "SD01-007", "SD01-006", "SP01-012", "SD04-002", "SD01-002"];
const deck = {
  mainDeck: [0, 1, 2].flatMap(() => prints.map(no => cards.find(c => c.card_no === no)!.id)).slice(0, 50),
  rushDeck: Array(9).fill("SD03-019-U"),
};

function fixture() {
  const s = structuredClone(createScenarioRoster({
    matchId: "prohibitions", seed: "priority", cardDefinitions: cards,
    players: [{ name: "A", ...deck }, { name: "B", ...deck }],
  }));
  const actor = s.activePlayer;
  const other = actor === 0 ? 1 : 0;
  s.status = "playing";
  s.flow = { kind: "ACTION", actor };
  s.decision = null;
  s.turnNumber = 2;
  for (const player of s.players) player.deck.push(...player.hand.splice(0));
  const put = (no: string, area: string[], owner: PlayerIndex = actor) => {
    const pile = s.players[owner].deck;
    const i = pile.findIndex(id => s.cards[id].cardNo === no);
    if (i < 0) throw new Error(no);
    const [id] = pile.splice(i, 1);
    area.push(id);
    return id;
  };
  return { s, actor, other, own: s.players[actor], enemy: s.players[other], put } as const;
}

function submit(s: GameStateV2, actor: PlayerIndex, command: GameCommandV2) {
  return executeAuthoritativeCommandV2(s, { actor, commandId: "test-" + s.revision, expectedRevision: s.revision, command });
}
function accept(s: GameStateV2, actor: PlayerIndex, command: GameCommandV2) {
  const result = submit(s, actor, command);
  if (!result.ok) throw new Error(result.message);
  return result;
}

const summoned = (actor: PlayerIndex, cardId: string): GameEventV2 => ({
  type: "CHARACTER_SUMMONED", actor, cardId, destination: "rear", paymentCardIds: [], summonKind: "action",
});

describe("301.1 卡牌禁止、免疫与规则动作的优先级", () => {
  it("成组撤退中一张免疫时照常撤退另一张，但不能按两张完整支付来抽牌", () => {
    const { s, actor, own, put } = fixture();
    const source = put("SD04-007", own.field.rear);
    s.cards[source].level = 4;
    const protectedCard = put("BP01-062", own.baseCards);
    const eligible = put("SD03-006", own.baseCards);
    const outcome = applyAtomicOperationsV2(s, [
      { kind: "RETREAT", cardIds: [protectedCard, eligible] },
      { kind: "DRAW", actor, count: 2, requiresPreviousSuccess: true },
    ], source);
    expect(outcome.state.players[actor].baseCards).toEqual([protectedCard]);
    expect(outcome.state.players[actor].retreat).toContain(eligible);
    expect(outcome.state.players[actor].hand).toEqual(own.hand);
    expect(outcome.trace).toMatchObject([{ succeeded: true, partial: true }, { succeeded: false }]);
    expect(outcome.events.some(event => event.type === "TURN_CARDS_DRAWN")).toBe(false);
  });

  it("BP01-050 禁移不妨碍战斗调整，已取得攻击机会后再被禁攻则不能声明", () => {
    const { s, actor, own, enemy, other, put } = fixture();
    const hawk = put("SD03-006", own.field.rear);
    const thor = put("BP01-050", enemy.field.rear, other);
    const trigger = collectTriggeredEffectsV2(s, [summoned(other, thor)]);
    const lock = prepareEffectResolutionV2(s, trigger).state;
    const locked = accept(lock, other, { type: "ANSWER_DECISION", decisionId: lock.decision!.id, cardIds: [hawk] }).state;
    expect(locked.usage.movementBlockedCardIds).toContain(hawk);
    const adjust = accept(locked, actor, { type: "END_ACTION_PHASE" }).state;
    const layout = { vanguard: hawk, rear: null, flankLeft: null, flankRight: null };
    const attack = accept(adjust, actor, { type: "SUBMIT_BATTLE_LAYOUT", layout });
    expect(attack.events.some(e => e.type === "BATTLE_BASE_MOVED" || e.type === "CARD_MOVED_BY_EFFECT")).toBe(false);
    expect(attack.state.flow.kind).toBe("BATTLE_ATTACK");
    const command = { type: "DECLARE_ATTACK", attackerId: hawk, target: { kind: "breach", zone: "vanguard" } } as const;
    const blocked = applyAtomicOperationsV2(attack.state, [{ kind: "FORBID_ATTACK", cardId: hawk }]).state;
    expect(projectBattleViewV2(blocked, actor, "test").legalActions.some(a => a.type === "DECLARE_ATTACK")).toBe(false);
    expect(submit(blocked, actor, command)).toMatchObject({ ok: false, code: "CARD_CANNOT_ATTACK" });

    const declared = accept(attack.state, actor, command).state;
    const duringResponse = applyAtomicOperationsV2(declared, [{ kind: "FORBID_ATTACK", cardId: hawk }]);
    const invalidated = settleCommandV2(declared, successV2(duringResponse.state, duringResponse.events), "GM");
    if (!invalidated.ok) throw Error(invalidated.message);
    expect(invalidated.events).toContainEqual({ type: "ATTACK_TARGET_INVALIDATED", actor, attackerId: hawk, canReselect: false });
    expect(invalidated.state.players[actor].timeline).toEqual([]);
  });

  it("BP01-062 位于非拥有者基地仍免疫 Lv4 或以下外部效果，来源有效等级超过阈值则重新可选", () => {
    const { s, actor, other, own, enemy, put } = fixture();
    const thor = put("BP01-050", own.field.rear);
    const captain = put("BP01-062", enemy.baseCards, actor);
    const ally = put("SD03-014", enemy.field.rear, other);
    const candidate = (state: GameStateV2) => collectTriggeredEffectsV2(state, [summoned(actor, thor)]).find(e => e.sourceCardId === thor)!;
    expect(candidate(s).targeting?.choices).toEqual([ally]);
    const raised = (value: number) => applyAtomicOperationsV2(s, [{ kind: "ADD_MODIFIER",
      modifier: { id: "level", sourceCardId: thor, targetCardId: thor, type: "level", value, duration: "turn" },
    }]).state;
    const four = raised(1);
    const five = raised(2);
    expect(candidate(four).targeting?.choices).toEqual([ally]);
    expect(candidate(five).targeting?.choices).toContain(captain);
    const action = { kind: "FORBID_MOVE", cardId: captain } as const;
    expect(applyAtomicOperationsV2(four, [action], thor).trace[0].succeeded).toBe(false);
    expect(applyAtomicOperationsV2(five, [action], thor).trace[0].succeeded).toBe(true);
    const refreshed = prepareEffectResolutionV2(four, [candidate(five)]).state;
    expect(refreshed.decision?.choices).toEqual([ally]);
    expect(submit(refreshed, actor, { type: "ANSWER_DECISION", decisionId: refreshed.decision!.id, cardIds: [captain] }))
      .toMatchObject({ ok: false, code: "CHOICE_NOT_AVAILABLE" });
  });

  it("BP01-099 只剩费用而无合法敌方目标时不弹出选择，存在目标时保留所有手牌费用", () => {
    const { s, other, own, enemy, put } = fixture();
    const hawk = put("BP01-099", own.field.rear);
    const captain = put("BP01-062", enemy.baseCards, other);
    for (let i = 0; i < 3; i++) put("SD03-014", own.hand);
    const candidate = () => collectTriggeredEffectsV2(s, [{
      type: "CHARACTER_PLACED", actor: other, cardId: captain, destination: "base", placementKind: "effect",
    }]).find(e => e.sourceCardId === hawk);
    expect(candidate()).toBeUndefined();
    const legal = put("SD03-014", enemy.field.rear, other);
    expect(candidate()?.targeting?.choices).toEqual([...own.hand, legal]);
  });

  it("SD04-007 不能选择免疫的基地角色，合法的战区角色仍可移动，免疫不影响自身起动", () => {
    const { s, actor, own, put } = fixture();
    const bones = put("SD04-007", own.field.rear);
    const captain = put("BP01-062", own.baseCards);
    const inspect = (state: GameStateV2) => inspectActivationV2(state, actor, bones, "hydra-commander-move");
    const selected = inspect(s);
    if (!selected.ok) throw new Error(selected.message);
    expect(selected.targeting?.choices).not.toContain(captain);
    expect(selected.targeting?.choices).toEqual([bones, "zone:base"]);
    expect(inspectActivationV2(s, actor, captain, "free-will-captain").ok).toBe(true);
    const locked = applyAtomicOperationsV2(s, [{ kind: "FORBID_MOVE", cardId: bones }]).state;
    expect(inspect(locked)).toMatchObject({ ok: false, code: "EFFECT_NOT_AVAILABLE" });
  });

  it("SD01-002 单一宿主无结附卡时把可选上限收紧至 1，仍可起动并完成结附", () => {
    const { s, actor, own, put } = fixture();
    const source = put("SD01-002", own.field.rear);
    const host = put("SD03-014", own.field.vanguard);
    const picking = accept(s, actor, { type: "ACTIVATE_EFFECT", sourceCardId: source, effectId: "remote-specialization-attach" }).state;
    expect(picking.decision).toMatchObject({ kind: "EFFECT_TARGETS", choices: [host], min: 1, max: 1 });
    const result = accept(picking, actor, { type: "ANSWER_DECISION", decisionId: picking.decision!.id, cardIds: [host] });
    expect(result.state.attachments[host]).toEqual([source]);
  });

  it("SP01-050 的 Lv1 保护适用于整组，阻止格温禁支付，仍允许规则支付", () => {
    const { s, actor, own, put } = fixture();
    const host = put("SD03-014", own.field.rear);
    const gwen = put("SP01-079", s.attachments[host] = []);
    const summon = put("SD03-006", own.hand);
    put("SD03-014", own.baseCovered);
    expect(createSummonInspectorV2(s, actor)(summon).ok).toBe(false);
    const guard = put("SP01-050", s.attachments[host]);
    const source = put("SP01-003", own.hand);
    const inspection = createSummonInspectorV2(s, actor)(summon);
    if (!inspection.ok) throw new Error(inspection.message);
    expect(inspection.candidates).toContain(host);
    const payment = accept(s, actor, { type: "SUMMON_CHARACTER", cardId: summon }).state;
    expect(payment.decision?.choices).toContain(host);
    for (const card of [host, gwen, guard]) {
      expect(applyAtomicOperationsV2(s, [{ kind: "BANISH", cardIds: [card] }], source).trace[0].succeeded).toBe(false);
    }
  });

  it("参照免疫角色的数值仍可结算，SD03-001 只改变自身战力", () => {
    const { s, actor, own, enemy, other, put } = fixture();
    const source = put("SD03-001", own.field.rear);
    const captain = put("BP01-062", enemy.baseCards, other);
    const reduced = applyAtomicOperationsV2(s, [{ kind: "ADD_MODIFIER",
      modifier: { id: "level", sourceCardId: source, targetCardId: source, type: "level", value: -2, duration: "turn" },
    }]).state;
    const event = { type: "CHARACTER_PLACED", actor, cardId: source, destination: "rear", placementKind: "effect" } as const;
    const effects = collectTriggeredEffectsV2(reduced, [event]);
    expect(effects.find(e => e.sourceCardId === source)?.targeting?.choices).toEqual([captain]);
    const picking = prepareEffectResolutionV2(reduced, effects).state;
    const resolved = accept(picking, actor, { type: "ANSWER_DECISION", decisionId: picking.decision!.id, cardIds: [captain] });
    expect(resolved.state.modifiers).toContainEqual(expect.objectContaining({
      targetCardId: source, type: "power", value: s.cards[captain].power,
    }));
  });

  it("SD01-007 免疫使后段没有目标时仍可舍弃手牌，SD04-002 仍会舍弃牌库顶两张", () => {
    const { s, actor, own, enemy, other, put } = fixture();
    const victim = put("SD03-014", enemy.field.vanguard, other);
    put("SP01-050", s.attachments[victim] = [], other);
    const cost = put("SD03-014", own.hand);
    const support = put("SD01-007", own.field.rear);
    const arrow = put("SD04-002", own.field.flankLeft);
    const reduced = applyAtomicOperationsV2(s, [support, arrow].map(id => ({
      kind: "ADD_MODIFIER" as const, modifier: {
        id: "level-" + id, sourceCardId: support, targetCardId: id, type: "level" as const,
        mode: "replace" as const, value: 1, duration: "turn" as const,
      },
    }))).state;
    const trigger = collectTriggeredEffectsV2(reduced, [summoned(actor, support)]).find(e => e.sourceCardId === support)!;
    expect(trigger.targeting?.choices).toEqual([cost]);
    expect(getEffectV2("SD01-007", trigger.effectId)!.validateTargets!(reduced, actor, support, [cost])).toBeNull();
    const arrowTrigger = collectTriggeredEffectsV2(reduced, [{
      type: "CHARACTER_PLACED", actor, cardId: arrow, destination: "flankLeft", placementKind: "effect",
    }]).find(e => e.sourceCardId === arrow)!;
    expect(arrowTrigger.targeting).toBeUndefined();
    expect(arrowTrigger.operations).toEqual([{ kind: "DISCARD_DECK_TOP", actor, count: 2 }]);
  });

  it("SP01-061 只禁止高等级支付，盖卡仍按 Lv1 支付，禁支付不阻止因效果撤退", () => {
    const { s, actor, own, put } = fixture();
    const negative = put("SP01-061", own.field.flankLeft);
    const high = put("SD01-006", own.field.vanguard);
    const covered = put("SD01-006", own.baseCovered);
    const low = put("SD03-014", own.field.rear);
    const summon = put("SD03-006", own.hand);
    const effects = collectTriggeredEffectsV2(s, [{
      type: "CHARACTER_PLACED", actor, cardId: negative, destination: "flankLeft", placementKind: "effect",
    }]);
    const blocked = prepareEffectResolutionV2(s, effects).state;
    expect(blocked.usage.minimumSummonPaymentLevelBlockedThisTurn[actor]).toBe(5);
    expect(createSummonInspectorV2(blocked, actor)(summon)).toMatchObject({ ok: true, candidates: [covered, low] });
    const both = applyAtomicOperationsV2(blocked, [{ kind: "FORBID_SUMMON_PAYMENT", cardId: low }]).state;
    expect(createSummonInspectorV2(both, actor)(summon).ok).toBe(false);
    expect(applyAtomicOperationsV2(both, [{ kind: "RETREAT", cardIds: [high, low] }]).trace[0].succeeded).toBe(true);
  });

  it("SP01-012 失去唯一可裁剪目标后仍能完成前置撤退", () => {
    const { s, actor, own, enemy, other, put } = fixture();
    const magik = put("SP01-012", own.field.rear);
    const cost = put("SD03-014", own.field.vanguard);
    const guarded = put("SD03-014", enemy.field.vanguard, other);
    put("SP01-050", s.attachments[guarded] = [], other);
    put("SD03-006", enemy.field.rear, other);
    const reduced = applyAtomicOperationsV2(s, [{ kind: "ADD_MODIFIER",
      modifier: { id: "level", sourceCardId: magik, targetCardId: magik, type: "level", value: -3, duration: "turn" },
    }]).state;
    const picking = accept(reduced, actor, { type: "ACTIVATE_EFFECT", sourceCardId: magik, effectId: "spider-ally-magik" }).state;
    expect(picking.decision).toMatchObject({ min: 1, max: 1, choices: [cost] });
    const resolved = accept(picking, actor, { type: "ANSWER_DECISION", decisionId: picking.decision!.id, cardIds: [cost] });
    expect(resolved.state.players[actor].retreat).toContain(cost);
    expect(resolved.state.players[other].field.vanguard).toContain(guarded);
  });

  it("SP01-067 失去效果覆盖先后授予的能力和结附常驻授予，【唯一】保留", () => {
    const { s, own, put } = fixture();
    const host = put("SD03-006", own.field.vanguard);
    const web = put("SP01-007", s.attachments[host] = []);
    const suppress = put("SP01-067", own.hand);
    const disabled = applyAtomicOperationsV2(s, [
      { kind: "GRANT_KEYWORD", grant: { id: "before", sourceCardId: web, targetCardId: host, keyword: "intercept", duration: "turn" } },
      { kind: "ATTACH", cardId: suppress, hostCardId: host },
      { kind: "GRANT_KEYWORD", grant: { id: "after", sourceCardId: web, targetCardId: host, keyword: "combo", duration: "turn" } },
    ]).state;
    expect(effectiveKeywordsV2(disabled, host)).toEqual(["unique"]);
    const restored = applyAtomicOperationsV2(disabled, [{ kind: "DETACH", cardId: suppress, destination: "retreat" }]).state;
    expect(effectiveKeywordsV2(restored, host)).toEqual(expect.arrayContaining(["unique", "intercept", "assault"]));
    expect(effectiveKeywordsV2(restored, host)).not.toContain("combo");
  });
});
