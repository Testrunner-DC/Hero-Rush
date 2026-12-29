import { createScenarioRoster } from "./scenarioRoster";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { CardDatabase } from "../../types/card";
import { inspectActivationV2 } from "../effects/activation";
import {
  applyAtomicOperationsV2, cardControllerV2, collectTriggeredEffectsV2, getEffectV2,
  projectBattleViewV2, validateStateInvariantsV2, type PlayerIndex,
} from "../index";

const { cards } = JSON.parse(readFileSync(new URL("../../../../../public/cards.json", import.meta.url), "utf8")) as CardDatabase;
const pool = ["SD03-014", "SP01-050", "SP01-053", "SP01-042", "SP01-020", "BP01-047", "SD01-002",
  "SP01-027", "SP01-068", "SP01-067", "BP01-050", "SD04-007", "SD03-006",
  "SD01-007", "SD01-006", "SP01-012", "SD04-002"];
const deck = {
  mainDeck: Array.from({ length: 50 }, (_, i) => cards.find(c => c.card_no === pool[i % pool.length])!.id),
  rushDeck: Array(9).fill("SD03-019-U"),
};

function fixture(actor: PlayerIndex) {
  const s = structuredClone(createScenarioRoster({
    matchId: "cross-controller", seed: "cross", cardDefinitions: cards,
    players: [{ name: "A", ...deck }, { name: "B", ...deck }],
  }));
  const foe = actor === 0 ? 1 : 0;
  s.activePlayer = actor;
  s.turnNumber = 3;
  s.status = "playing";
  s.flow = { kind: "ACTION", actor };
  s.decision = null;
  for (const p of s.players) p.deck.push(...p.hand.splice(0));
  function put(no: string, area: string[], owner: PlayerIndex = actor) {
    const pile = s.players[owner].deck;
    const i = pile.findIndex(id => s.cards[id].cardNo === no);
    if (i < 0) throw new Error(no);
    const [id] = pile.splice(i, 1);
    area.push(id);
    return id;
  }
  return { s, foe, own: s.players[actor], enemy: s.players[foe], put } as const;
}

describe.each([0, 1] as const)("跨席位结附与控制权，行动玩家 %i", actor => {
  it("SP01-050 夺取后由攻击方的对手触发 SP01-053，原持有者与当前控制者各持一张", () => {
    const { s, foe, own, enemy, put } = fixture(actor);
    const source = put("SP01-050", own.baseCards);
    const human = put("SD03-014", enemy.retreat, foe);
    const friendly = put("SP01-053", own.hand);
    const opposing = put("SP01-053", enemy.hand, foe);
    const steal = getEffectV2("SP01-050", "spider-nemesis-devour-summon")!;
    const placed = applyAtomicOperationsV2(s, steal.buildOperations(s, actor, source, [human, "zone:vanguard"]), source);
    expect(placed.trace.map(step => step.succeeded)).toEqual([true, true]);
    expect(cardControllerV2(placed.state, human)).toBe(actor);
    expect(placed.state.cards[human].owner).toBe(foe);
    const riot = collectTriggeredEffectsV2(placed.state, [{
      type: "ATTACK_DECLARED", actor, attackerId: human, target: { kind: "breach", zone: "vanguard" },
    }]).filter(item => item.effectId === "spider-nemesis-riot-attach");
    expect(riot.map(item => item.sourceCardId)).toEqual([opposing]);
    expect(riot[0].controller).toBe(foe);
    expect(placed.state.players[actor].hand).toContain(friendly);
    expect(validateStateInvariantsV2(placed.state)).toEqual([]);
  });

  it("SP01-042 潜入后被 SP01-020 盖伏，盖卡留在对方基地，翻开后撤退归原主", () => {
    const { s, foe, own, put } = fixture(actor);
    const goblin = put("SP01-042", own.field.vanguard);
    const cover = put("SP01-020", own.baseCards);
    const transfer = getEffectV2("SP01-042", "spider-nemesis-green-goblin-infiltrate")!;
    const invaded = applyAtomicOperationsV2(s, transfer.buildOperations(s, actor, goblin, []), goblin).state;
    expect(invaded.players[foe].baseCards).toContain(goblin);
    const tarantula = getEffectV2("SP01-020", "spider-nemesis-tarantula-cover")!;
    expect(tarantula.targeting!(invaded, actor, cover).choices).toContain(goblin);
    const hidden = applyAtomicOperationsV2(invaded, tarantula.buildOperations(invaded, actor, cover, [goblin]), cover).state;
    expect(hidden.players[foe].baseCovered).toEqual([goblin]);
    expect(hidden.players[actor].baseCovered).toEqual([cover]);
    expect(projectBattleViewV2(hidden, actor, "test").players[foe].baseCovered).toEqual([]);
    expect(projectBattleViewV2(hidden, foe, "test").players[foe].baseCovered.map(c => c.instanceId)).toEqual([goblin]);
    const flipped = applyAtomicOperationsV2(hidden, [{ kind: "FLIP_BASE_FACE_UP", cardId: goblin }]);
    expect(flipped.events).toContainEqual({ type: "BASE_CARD_FLIPPED", actor: foe, cardId: goblin });
    const retired = applyAtomicOperationsV2(flipped.state, [{ kind: "RETREAT", cardIds: [goblin] }]).state;
    expect(retired.players[actor].retreat).toContain(goblin);
    expect(validateStateInvariantsV2(retired)).toEqual([]);
  });

  it("BP01-047 解除他人持有的装甲只检查控制者的战区并给予强化", () => {
    const { s, foe, own, enemy, put } = fixture(actor);
    const source = put("BP01-047", own.baseCards);
    const host = put("SD03-014", own.field.vanguard);
    const armor = put("SD01-002", s.attachments[host] = [], foe);
    const blocker = put("SD03-014", enemy.field.rear, foe);
    const effect = getEffectV2("BP01-047", "central-control-hulkbuster")!;
    expect(effect.targeting!(s, actor, source).choices).toContain(armor);
    const result = applyAtomicOperationsV2(s, effect.buildOperations(s, actor, source, [armor, "zone:rear"]), source);
    expect(result.trace.map(step => step.succeeded)).toEqual([true, true, true]);
    expect(result.state.players[actor].field.rear).toEqual([armor]);
    expect(result.state.players[foe].field.rear).toEqual([blocker]);
    expect(result.state.modifiers).toContainEqual(expect.objectContaining({ targetCardId: armor, value: 1000 }));
    expect(validateStateInvariantsV2(result.state)).toEqual([]);
  });

  it("宿主的控制者满基地不能解除至基地，改回手牌时仍归拥有者", () => {
    const { s, foe, own, put } = fixture(actor);
    const host = put("SD03-014", own.field.vanguard);
    const armor = put("SD01-002", s.attachments[host] = [], foe);
    own.baseCovered.push(...own.deck.splice(0, 6));
    const result = applyAtomicOperationsV2(s, [
      { kind: "DETACH", cardId: armor, destination: "base" },
      { kind: "DETACH", cardId: armor, destination: "hand" },
    ]);
    expect(result.trace.map(step => step.succeeded)).toEqual([false, true]);
    expect(result.state.players[foe].hand).toEqual([armor]);
    expect(validateStateInvariantsV2(result.state)).toEqual([]);
  });

  it("BP01-047 分别排除受保护、禁移及对方控制的装甲，保留同一区域另一合法目标", () => {
    const { s, foe, own, enemy, put } = fixture(actor);
    const source = put("BP01-047", own.baseCards);
    const protectedHost = put("SD03-014", own.field.vanguard, foe);
    const freeHost = put("SD03-014", own.field.rear);
    const enemyHost = put("SD03-014", enemy.field.rear, foe);
    const protectedCard = put("SD01-002", s.attachments[protectedHost] = [], foe);
    put("SP01-050", s.attachments[protectedHost]);
    const blocked = put("SD01-002", s.attachments[freeHost] = []);
    const movable = put("SD01-002", s.attachments[freeHost], foe);
    const enemyCard = put("SD01-002", s.attachments[enemyHost] = []);
    s.usage.movementBlockedCardIds.push(blocked);
    const inspect = () => inspectActivationV2(s, actor, source, "central-control-hulkbuster");
    const action = inspect();
    if (!action.ok) throw new Error(action.message);
    expect(action.targeting?.choices).toEqual([movable, "zone:flankLeft", "zone:flankRight"]);
    for (const id of [protectedCard, blocked, enemyCard]) expect(action.targeting?.choices).not.toContain(id);
    s.usage.movementBlockedCardIds.push(movable);
    expect(inspect()).toMatchObject({ ok: false, code: "EFFECT_NOT_AVAILABLE" });
    expect(validateStateInvariantsV2(s)).toEqual([]);
  });
});
