import { createScenarioRoster } from "./scenarioRoster";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { CardDatabase } from "../../types/card";
import {
  advanceAutomaticFlowV2, applyAtomicOperationsV2, collectTriggeredEffectsV2,
  executeAuthoritativeCommandV2, getEffectV2, prepareEffectResolutionV2, projectBattleViewV2,
  type GameStateV2, type PlayerIndex,
} from "../index";
import { inspectActivationV2 } from "../effects/activation";

const { cards } = JSON.parse(readFileSync(new URL("../../../../../public/cards.json", import.meta.url), "utf8")) as CardDatabase;
const sources = ["BP01-028", "PB01-010", "SP01-036", "SP01-042", "SP01-050", "SD03-008", "SP01-069"];
const mainDeck = [...sources.map(no => cards.find(c => c.card_no === no)!.id),
  ...[...new Set(cards.filter(c => c.card_type === 1 && c.card_no.startsWith("BP01-") && !sources.includes(c.card_no))
    .map(c => c.card_no))].slice(0, 50 - sources.length).map(no => cards.find(c => c.card_no === no)!.id)];
const deck = { mainDeck, rushDeck: Array(9).fill(cards.find(c => c.card_type === 2)!.id) };

function fixture() {
  const s: GameStateV2 = structuredClone(createScenarioRoster({
    matchId: "english-boundary", seed: "printed", cardDefinitions: cards,
    players: [{ ...deck, name: "P1" }, { ...deck, name: "P2" }],
  }));
  const actor = s.activePlayer;
  const other: PlayerIndex = actor === 0 ? 1 : 0;
  s.decision = null;
  s.status = "playing";
  s.flow = { kind: "ACTION", actor };
  for (const p of s.players) p.deck.push(...p.hand.splice(0));
  function put(seat: PlayerIndex, zone: string[], no?: string, props: Partial<GameStateV2["cards"][string]> = {}) {
    const pile = s.players[seat].deck;
    const index = pile.findIndex(id => no ? s.cards[id].cardNo === no : !sources.includes(s.cards[id].cardNo));
    if (index < 0) throw Error("Missing fixture card " + no);
    const [id] = pile.splice(index, 1);
    if (!no) Object.assign(s.cards[id], { cardNo: "NEUTRAL", printedKeywords: [], features: [], level: 2, power: 2500, attribute: 1 });
    Object.assign(s.cards[id], props);
    zone.push(id);
    return id;
  }
  return { s, actor, other, put, us: s.players[actor], them: s.players[other] } as const;
}

describe("英文文本中的区域、选择权与控制权边界", () => {
  it.each(["base", "rear"] as const)("BP01-028 放进对方 %s 时由原持有人指定新控制者的基地角色", zone => {
    const { s, actor, other, put, us, them } = fixture();
    const source = put(actor, zone === "base" ? them.baseCards : them.field.rear, "BP01-028");
    const low = put(other, them.baseCards, undefined, { level: 3 });
    put(other, them.baseCards, undefined, { level: 4 });
    put(other, them.baseCovered);
    put(actor, us.baseCards);
    const effects = collectTriggeredEffectsV2(s, [{ type: "CHARACTER_PLACED", cardId: source, actor: other, destination: zone, placementKind: "effect" }]);
    expect(effects).toHaveLength(1);
    expect(effects[0]).toMatchObject({ controller: other, targetingActor: actor, optional: false });
    const decision = prepareEffectResolutionV2(s, effects).state;
    expect(projectBattleViewV2(decision, actor, "test").pendingDecision?.choices.slice().sort()).toEqual(
      (zone === "base" ? [source, low] : [low]).sort(),
    );
    const answer = (seat: PlayerIndex) => executeAuthoritativeCommandV2(decision, {
      actor: seat, expectedRevision: decision.revision, commandId: "retreat-" + seat,
      command: { type: "ANSWER_DECISION", decisionId: decision.decision!.id, cardIds: [low] },
    });
    expect(answer(other).ok).toBe(false);
    const accepted = answer(actor);
    if (!accepted.ok) throw Error(accepted.message);
    expect(accepted.state.players[other].retreat).toContain(low);
  });

  it("PB01-010 同名触发仍由当前控制者选择自己战区战力不高于 4500 的角色", () => {
    const { s, actor, other, put, us, them } = fixture();
    const source = put(actor, them.field.rear, "PB01-010");
    const low = put(other, them.field.flankLeft, undefined, { power: 4500 });
    put(other, them.field.flankRight, undefined, { power: 4501 });
    put(other, them.baseCards);
    put(actor, us.field.rear);
    const [effect] = collectTriggeredEffectsV2(s, [{ type: "CHARACTER_PLACED", actor: other, cardId: source, destination: "rear", placementKind: "effect" }]);
    expect(effect).toMatchObject({ controller: other, targetingActor: other, optional: false });
    expect(effect.targeting?.choices.filter(id => id !== source)).toEqual([low]);
  });

  it.each(["base", "vanguard"] as const)("SP01-050 在 %s 号召可选敌方撤退区恰好 Lv3 人类，夺取后结附", zone => {
    const { s, actor, other, put, us, them } = fixture();
    const source = put(actor, zone === "base" ? us.baseCards : us.field.vanguard, "SP01-050");
    const human = put(other, them.retreat, undefined, { level: 3, features: ["人类"] });
    for (const level of [2, 4]) put(other, them.retreat, undefined, { level, features: ["人类"] });
    put(other, them.retreat, undefined, { level: 3, features: ["机械"] });
    put(actor, us.retreat, undefined, { level: 3, features: ["人类"] });
    const [effect] = collectTriggeredEffectsV2(s, [{
      type: "CHARACTER_SUMMONED", actor, cardId: source, destination: zone, summonKind: "action", paymentCardIds: [],
    }]);
    expect(effect?.optional).toBe(true);
    expect(effect.targeting?.choices.filter(id => !id.startsWith("zone:"))).toEqual([human]);
    const def = getEffectV2("SP01-050", effect.effectId)!;
    const moved = applyAtomicOperationsV2(s, def.buildOperations(s, actor, source, [human, "zone:rear"]), source);
    expect(moved.state.players[actor].field.rear).toEqual([human]);
    expect(moved.state.cards[human].owner).toBe(other);
    expect(moved.state.attachments[human]).toContain(source);
    expect(moved.state.players[actor].baseCards).not.toContain(source);
  });

  it.each(["base", "rear", "attachment"] as const)("SP01-036 来源在 %s，裁剪自身后不得再把自身回手", zone => {
    const { s, actor, other, put, us, them } = fixture();
    const target = put(actor, us.field.flankLeft, undefined, { attribute: 2, features: ["人类"] });
    const source = put(actor, zone === "base" ? us.baseCards : zone === "rear" ? us.field.rear : (s.attachments[target] = []), "SP01-036");
    put(other, them.field.vanguard, undefined, { attribute: 2, features: ["人类"] });
    put(actor, us.baseCards, undefined, { attribute: 2, features: ["机械"] });
    const id = "spider-sense-return-yellow";
    const action = inspectActivationV2(s, actor, source, id);
    if (!action.ok) throw Error(action.message);
    expect(action.targeting?.choices).toEqual([target]);
    const def = getEffectV2("SP01-036", id)!;
    const result = applyAtomicOperationsV2(s, def.buildOperations(s, actor, source, [target]), source);
    expect(result.state.players[actor].void).toContain(source);
    expect(result.state.players[actor].hand).toEqual([target]);
  });

  it.each(["base", "rear"] as const)("SP01-042 在 %s 检查控制者的回合开始，不因效果抽牌误触发", zone => {
    const { s, actor, other, put, us } = fixture();
    const source = put(other, zone === "base" ? us.baseCards : us.field.rear, "SP01-042");
    s.flow = { kind: "TURN_START", actor };
    const bottom = us.deck.slice(-3);
    expect(collectTriggeredEffectsV2(s, [{ type: "TURN_CARDS_DRAWN", actor, count: 1, sourceCardId: source }])).toEqual([]);
    const start = advanceAutomaticFlowV2(s);
    if (!start.ok) throw Error(start.message);
    expect(start.events).not.toContainEqual(expect.objectContaining({ type: "TURN_CARDS_DRAWN" }));
    const effects = collectTriggeredEffectsV2(start.state, start.events);
    expect(effects).toMatchObject([{ controller: actor, optional: false, sourceCardId: source }]);
    expect(prepareEffectResolutionV2(start.state, effects).state.players[actor].void).toEqual(bottom);
  });

  it("SD03-008 第三次起动被拒绝，即使本回合仍有可撤退的盖卡", () => {
    const { s, put, actor, us } = fixture();
    const source = put(actor, us.field.rear, "SD03-008");
    const costs = Array.from({ length: 3 }, () => put(actor, us.baseCovered));
    const id = "freedom-inspiration";
    const effect = getEffectV2("SD03-008", id)!;
    let game = s;
    for (const cost of costs.slice(0, 2)) {
      expect(inspectActivationV2(game, actor, source, id).ok).toBe(true);
      game = applyAtomicOperationsV2(game, effect.buildOperations(game, actor, source, [cost, source]), source).state;
    }
    expect(game.players[actor].baseCovered).toEqual([costs[2]]);
    expect(inspectActivationV2(game, actor, source, id).ok).toBe(false);
  });

  it("SP01-069 前段强化被免疫拦截时，不盖伏自身", () => {
    const { s, put, actor, us } = fixture();
    // Simulate a Web role with SP01-050 attached and a level-reduced source.
    const source = put(actor, us.baseCards, "SP01-069", { level: 1 });
    const target = put(actor, us.field.rear, undefined, { features: ["蛛网"] });
    put(actor, (s.attachments[target] = []), "SP01-050");
    const effect = getEffectV2("SP01-069", "spider-companion-mary-jane")!;
    const result = applyAtomicOperationsV2(s, effect.buildOperations(s, actor, source, [target]), source);
    expect(result.trace[0].succeeded).toBe(false);
    expect(result.state.players[actor].baseCards).toContain(source);
    expect(result.state.players[actor].baseCovered).not.toContain(source);
  });
});
