import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Card } from "../../types/card";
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
  prepareEffectResolutionV2,
  prepareTriggerResolutionV2,
  projectBattleViewV2,
  projectObserverBattleViewV2,
  getEffectV2,
  registerPromoEffectsBp01V2,
  registerPromoEffectsSp01V2,
  registerStarterEffectsSd03Sd04V2,
  registerStarterEffectsV2,
  STARTER_EFFECT_DEFINITIONS_SD03_SD04_V2,
} from "../index";
import type { CreateGameInputV2, FieldZoneV2, GameStateV2, PlayerIndex } from "../index";

function definition(id: string, type: 1 | 2): Card {
  return { id, card_no: id, name: id, card_type: type, card_type_name: "测试", cost: 1, cost_name: "Lv1", attribute: 1, attribute_name: "红", attribute_color: "#d33", pp_value: null, dp_value: null, power: type === 1 ? "1000" : null, signal_color: null, signal_color_text: null, feature: null, feature_text: null, effect: "", package: "TEST", package_short: "T", rarity: 1, rarity_code: "C", rarity_cn: "普通", rarity_color: "#000", image_url: `/cards/${id}.png`, r: 1 };
}

function fixtureInput(): CreateGameInputV2 {
  const main0 = Array.from({ length: 50 }, (_, i) => `A-${i}`);
  const main1 = Array.from({ length: 50 }, (_, i) => `B-${i}`);
  const rush0 = Array.from({ length: 9 }, (_, i) => `AR-${i}`);
  const rush1 = Array.from({ length: 9 }, (_, i) => `BR-${i}`);
  return { matchId: "sd03-sd04", seed: "sd03-sd04", cardDefinitions: [...main0.map((id) => definition(id, 1)), ...main1.map((id) => definition(id, 1)), ...rush0.map((id) => definition(id, 2)), ...rush1.map((id) => definition(id, 2))], players: [{ name: "A", mainDeck: main0, rushDeck: rush0 }, { name: "B", mainDeck: main1, rushDeck: rush1 }] };
}

function state(): GameStateV2 {
  const result = createGameV2(fixtureInput());
  return { ...structuredClone(result), status: "playing", flow: { kind: "ACTION", actor: result.firstPlayer }, decision: null };
}

type Zone = "hand" | "base" | "covered" | "retreat" | FieldZoneV2;
function place(s: GameStateV2, actor: PlayerIndex, zone: Zone, cardNo: string, options: Partial<{ level: number; range: number; power: number; attribute: number; features: string[] }> = {}): string {
  const cardId = s.players[actor].deck.shift()!;
  Object.assign(s.cards[cardId], { cardNo, ...options });
  if (zone === "hand") s.players[actor].hand.push(cardId);
  else if (zone === "base") s.players[actor].baseCards.push(cardId);
  else if (zone === "covered") s.players[actor].baseCovered.push(cardId);
  else if (zone === "retreat") s.players[actor].retreat.push(cardId);
  else s.players[actor].field[zone].push(cardId);
  return cardId;
}

beforeEach(() => {
  clearEffectRegistryForTestsV2();
  registerStarterEffectsV2();
  registerStarterEffectsSd03Sd04V2();
});
afterEach(() => clearEffectRegistryForTestsV2());

describe("SD03/SD04 规则 1.04 卡效", () => {
  it("折翼风压是必发效果，选定目标后标记已确认，仍保留公开展示和战基移动", () => {
    const s=state(), actor=s.activePlayer, enemy=actor===0?1:0;
    const source=place(s,actor,"rear","SD03-002");
    const target=place(s,enemy,"flankLeft","TARGET",{level:4});
    const triggers=collectTriggeredEffectsV2(s,[{type:"CHARACTER_PLACED",actor,cardId:source,destination:"rear",placementKind:"summon"}]);
    const pending=prepareTriggerResolutionV2(s,triggers).state;
    if(pending.decision?.kind!=="EFFECT_TARGETS")throw Error("缺少猎鹰目标选择");
    const answer=executeAuthoritativeCommandV2(pending,{
      actor,commandId:"wing",expectedRevision:pending.revision,
      command:{type:"ANSWER_DECISION",decisionId:pending.decision.id,cardIds:[target]},
    });
    if(!answer.ok)throw Error(answer.message);
    expect(answer.events.filter(e=>e.type==="EFFECT_PRESENTED")).toMatchObject([
      {actor,sourceCardId:source,effectId:"wing-pressure",activation:"trigger",confirmed:true},
    ]);
    expect(answer.state.players[enemy].baseCards).toContain(target);
  });
  it("杀身成仁从手牌确认后保留展示来源，实际裁剪并撤退敌方攻击者", () => {
    const s = state();
    const actor = s.activePlayer;
    const defender = actor === 0 ? 1 : 0;
    const attackerId = place(s,actor,"vanguard","ATTACKER",{level:3});
    const source = place(s,defender,"hand","SD03-015");
    const triggers = collectTriggeredEffectsV2(s,[{type:"ATTACK_DECLARED",actor,attackerId,target:{kind:"breach",zone:"vanguard"}}]);
    const pending = prepareTriggerResolutionV2(s,triggers).state;
    if (pending.decision?.kind !== "OPTIONAL_EFFECT") throw new Error("缺少杀身成仁选择");
    const answer = executeAuthoritativeCommandV2(pending,{
      actor:defender,commandId:"sacrifice",expectedRevision:pending.revision,
      command:{type:"ANSWER_DECISION",decisionId:pending.decision.id,cardIds:["resolve"]},
    });
    if (!answer.ok) throw new Error(answer.message);
    expect(answer.events.filter(e=>e.type==="EFFECT_PRESENTED")).toMatchObject([
      {actor:defender,sourceCardId:source,effectId:"noble-sacrifice",activation:"trigger",confirmed:true},
    ]);
    expect(answer.state.players[defender].void).toContain(source);
    expect(answer.state.players[actor].retreat).toContain(attackerId);
  });

  it("36 张角色逐卡建立完整记录，28 个非纯持续效果进入注册表", () => {
    const records = CARD_IMPLEMENTATIONS_V2.filter((item) => /^SD0[34]-/.test(item.cardNo));
    expect(records).toHaveLength(36);
    expect(new Set(records.map((item) => item.cardNo)).size).toBe(36);
    expect(records.every((item) => item.ruleRefs.length > 0 && item.effectIds.length > 0 && item.tests.includes("starter-effects-sd03-sd04.test.ts"))).toBe(true);
    expect(STARTER_EFFECT_DEFINITIONS_SD03_SD04_V2).toHaveLength(28);
    expect(effectRegistrySnapshotV2().filter((item) => /^SD0[34]-/.test(item.cardNo))).toHaveLength(28);
  });

  it("SD03/SD04 无额外费用的能力单独声明，连续事件不重复支付", () => {
    const rows = effectRegistrySnapshotV2().filter(item => /^SD0[34]-/.test(item.cardNo));
    const noCost = rows.filter(row => row.semanticContract.cost === "none");
    expect(noCost).toHaveLength(17);
    expect(rows.filter(row => row.semanticContract.cost.startsWith("resolution-first:"))).toHaveLength(11);
    for (const row of rows) {
      expect(row.semanticContract.sources).toMatchObject({
        cost: "declared", target: "declared", resolution: "declared", duration: "declared",
      });
    }
    expect(noCost.every(row => row.semanticContract.sources.cost === "declared")).toBe(true);
    expect(noCost.map(row => row.effectId)).toEqual(expect.arrayContaining(["emergency-call", "void-exile-move", "strategic-retreat-captain"]));
    for (const name of ["void-exile-banish", "flash-arrow", "freedom-inspiration", "quantum-gate"]) {
      expect(rows.find(row => row.effectId === name)?.semanticContract.cost).not.toBe("none");
    }
  });

  it.each(["base", "rear"] as const)("SD03-007 裁剪来源后逐张盖放，达到容量立即停止，来源 %s", zone => {
    const s = state();
    const actor = s.activePlayer;
    const source = place(s, actor, zone, "SD03-007");
    for (let i = 0; i < 3; i++) place(s, actor, "covered", "BASE-" + i);
    const available = () => collectTriggeredEffectsV2(s, [{
      type: "BATTLE_BASE_MOVED", actor, cardId: source, from: zone === "base" ? "rear" : "base", destination: zone,
    }]);
    const effects = available();
    expect(effects.map(e => e.effectId)).toEqual(["quantum-siphon"]);
    const top = s.players[actor].deck.slice(0, 3);
    const applied = applyAtomicOperationsV2(s, effects[0].operations, source);
    expect(applied.state.players[actor].void).toContain(source);
    expect(applied.state.players[actor].baseCovered.slice(-3)).toEqual(top);
    expect(applied.trace.map(step => step.succeeded)).toEqual([true, true, true, true]);
    const invalid = applyAtomicOperationsV2(s, [
      { kind: "BANISH", cardIds: ["stale"] }, ...effects[0].operations.slice(1),
    ]);
    expect(invalid.trace.map(step => step.succeeded)).toEqual([false, false, false, false]);
    expect(invalid.state.players[actor].deck).toEqual(s.players[actor].deck);
    place(s, actor, "covered", "ONE-TOO-MANY");
    const remaining = s.players[actor].deck.slice(0, 3);
    const partial = applyAtomicOperationsV2(s, available()[0].operations, source);
    expect(partial.state.players[actor].void).toContain(source);
    expect(partial.state.players[actor].baseCovered.slice(-2)).toEqual(remaining.slice(0, 2));
    expect(partial.state.players[actor].deck[0]).toBe(remaining[2]);
  });

  it("SD04-003 排队后敌方唯一目标离场，即使己方有两张同级角色也不挂起无解的二选决策", () => {
    const s = state();
    const actor = s.activePlayer;
    const source = place(s, actor, "retreat", "SD04-003");
    place(s, actor, "rear", "ALLY-A");
    place(s, actor, "vanguard", "ALLY-B");
    const enemy = place(s, actor === 0 ? 1 : 0, "rear", "ENEMY");
    const pending = collectTriggeredEffectsV2(s, [{ type: "CARDS_RETREATED", reason: "battle", cardIds: [source] }]);
    expect(pending).toHaveLength(1);
    const waiting = prepareEffectResolutionV2(s, pending).state;
    expect(waiting.decision).toMatchObject({ kind: "EFFECT_TARGETS", min: 2 });
    const choices = projectBattleViewV2(waiting, actor, "test").decisionCards;
    expect(choices).toHaveLength(3);
    expect(choices.filter(c => c.instanceId !== enemy).map(c => c.partnerChoices)).toEqual([[enemy], [enemy]]);
    expect(projectBattleViewV2(waiting, actor === 0 ? 1 : 0, "test").decisionCards).toEqual([]);
    const changed = applyAtomicOperationsV2(s, [{ kind: "RETREAT", cardIds: [enemy] }]).state;
    const resolved = prepareEffectResolutionV2(changed, JSON.parse(JSON.stringify(pending)));
    expect(resolved.state.decision).toBeNull();
    expect(resolved.events).toEqual([]);
    expect(resolved.state.players[actor].retreat).toContain(source);
  });

  it("SD04-002 敌方无目标仍弃顶二，不向玩家发出空选择", () => {
    const s = state();
    const actor = s.activePlayer;
    const id = place(s, actor, "rear", "SD04-002");
    const top = s.players[actor].deck.slice(0, 2);
    const effects = collectTriggeredEffectsV2(s, [{ type: "CHARACTER_PLACED", actor, cardId: id, destination: "rear", placementKind: "effect" }]);
    expect(effects.map(e => e.effectId)).toEqual(["cluster-arrow"]);
    const result = prepareEffectResolutionV2(s, effects);
    expect(result.state.decision).toBeNull();
    expect(result.state.players[actor].retreat).toEqual(top);
    expect(result.state.modifiers).toEqual([]);
  });

  it.each([1, 2])("SD04-002 仅余 %i 张时强制弃至牌库耗尽，敌方有角色也不再选择目标", remaining => {
    const s = state();
    const actor = s.activePlayer;
    const enemy = actor === 0 ? 1 : 0;
    const source = place(s, actor, "rear", "SD04-002");
    place(s, enemy, "vanguard", "TARGET", { power: 5000 });
    const player = s.players[actor];
    player.hand.push(...player.deck.splice(remaining));
    const effects = collectTriggeredEffectsV2(s, [{ type: "CHARACTER_PLACED", actor, cardId: source, destination: "rear", placementKind: "effect" }]);
    expect(effects).toMatchObject([{ effectId: "cluster-arrow", optional: false, operations: [{ kind: "DISCARD_DECK_TOP", actor, count: 2 }] }]);
    const result = prepareEffectResolutionV2(s, effects);
    expect(result.state.players[actor].retreat).toEqual(player.deck);
    expect(result.state.players[actor].deck).toEqual([]);
    expect(result.state).toMatchObject({ status: "finished", winner: enemy, decision: null, modifiers: [] });
    expect(result.events).toContainEqual({ type: "GAME_WON", reason: "deck_empty", winner: enemy });
  });

  it("SD04-002 剩 3 张时正常选择目标，弃顶二后按两张等级之和降低战力", () => {
    const s = state();
    const actor = s.activePlayer;
    const enemy = actor === 0 ? 1 : 0;
    const source = place(s, actor, "rear", "SD04-002");
    const target = place(s, enemy, "vanguard", "TARGET", { power: 5000 });
    const player = s.players[actor];
    player.hand.push(...player.deck.splice(3));
    s.cards[player.deck[1]].level = 2;
    const effects = collectTriggeredEffectsV2(s, [{ type: "CHARACTER_PLACED", actor, cardId: source, destination: "rear", placementKind: "effect" }]);
    const pending = prepareEffectResolutionV2(s, effects).state;
    expect(pending.decision).toMatchObject({ kind: "EFFECT_TARGETS", actor, choices: [target] });
    const result = executeAuthoritativeCommandV2(pending, {
      actor, commandId: "cluster-arrow", expectedRevision: pending.revision,
      command: { type: "ANSWER_DECISION", decisionId: pending.decision!.id, cardIds: [target] },
    });
    if (!result.ok) throw new Error(result.message);
    expect(result.state.players[actor].retreat).toEqual(player.deck.slice(0, 2));
    expect(result.state.players[actor].deck).toEqual(player.deck.slice(2));
    expect(effectiveValueV2(result.state, target, "power")).toBe(2000);
  });

  it("SD04-009 战区已满时仍可放置基地，放置成功后才给对手盖牌", () => {
    const s = state();
    const actor = s.activePlayer;
    const other = actor === 0 ? 1 : 0;
    const source = place(s, actor, "retreat", "SD04-009");
    for (const zone of ["vanguard", "rear", "flankLeft", "flankRight"] as const) place(s, actor, zone, zone);
    const trigger = () => collectTriggeredEffectsV2(s, [{ type: "CARDS_DISCARDED", cardIds: [source] }]);
    const effects = trigger();
    expect(effects[0].targeting?.choices).toEqual(["zone:base"]);
    const def = STARTER_EFFECT_DEFINITIONS_SD03_SD04_V2.find(item => item.cardNo === "SD04-009")!;
    const ops = def.buildOperations(s, actor, source, ["zone:base"]);
    const applied = applyAtomicOperationsV2(s, ops, source);
    expect(applied.state.players[actor].baseCards).toEqual([source]);
    expect(applied.state.usage.enteredThisTurn).toContain(source);
    expect(applied.state.players[other].baseCovered).toEqual([s.players[other].deck[0]]);
    for (let i = 0; i < 6; i++) place(s, actor, "covered", "COVER-" + i);
    expect(trigger()).toEqual([]);
    const failed = applyAtomicOperationsV2(s, ops, source);
    expect(failed.trace.map(step => step.succeeded)).toEqual([false, false]);
    expect(failed.state.players[other].baseCovered).toEqual([]);
  });

  it("战基移动以控制者的场地为准，禁移时目标和执行同时拒绝", () => {
    const s = state();
    const actor = s.activePlayer;
    const other = actor === 0 ? 1 : 0;
    const borrowed = place(s, other, "hand", "BORROWED");
    const caster = place(s, actor, "rear", "SD04-007");
    const placed = applyAtomicOperationsV2(s, [{ kind: "PLACE_FIELD", cardId: borrowed, controller: actor, destination: "vanguard" }]).state;
    const def = STARTER_EFFECT_DEFINITIONS_SD03_SD04_V2.find(item => item.cardNo === "SD04-007")!;
    expect(placed.usage.enteredThisTurn).toContain(borrowed);
    placed.usage.movementBlockedCardIds = [borrowed];
    expect(def.targeting!(placed, actor, caster).choices).not.toContain(borrowed);
    const move = () => applyAtomicOperationsV2(placed, [{ kind: "MOVE_BATTLE_BASE", cardId: borrowed, destination: "base" }]);
    expect(move().trace[0].succeeded).toBe(false);
    placed.usage.movementBlockedCardIds = [];
    expect(def.targeting!(placed, actor, caster).choices).toContain(borrowed);
    const moved = move();
    expect(moved.state.players[actor].baseCards).toEqual([borrowed]);
    expect(moved.state.players[actor].field.vanguard).toEqual([]);
    expect(moved.state.players[other].baseCards).toEqual([]);
    expect(moved.state.cards[borrowed].owner).toBe(other);
    expect(moved.events).toContainEqual({ type: "BATTLE_BASE_MOVED", actor, cardId: borrowed, from: "vanguard", destination: "base" });
  });

  it.each(["SD03-016", "BP01-081"])("301.41.d 先结附恶作剧之神再结附 %s 时后者覆盖 R，撤退后恢复", (cardNo) => {
    const s = state();
    const actor = s.activePlayer;
    const host = place(s, actor, "vanguard", "HOST", { range: 5, power: 2000 });
    const loki = place(s, actor, "hand", "SD04-001");
    const ant = place(s, actor, "hand", cardNo);
    const both = applyAtomicOperationsV2(s, [
      { kind: "ATTACH", cardId: loki, hostCardId: host },
      { kind: "ATTACH", cardId: ant, hostCardId: host },
    ]).state;
    expect(both.attachments[host]).toEqual([loki, ant]);
    expect(effectiveValueV2(both, host, "range")).toBe(1);
    expect(effectiveValueV2(both, host, "power")).toBe(3000);
    const one = applyAtomicOperationsV2(both, [{ kind: "RETREAT", cardIds: [ant] }]).state;
    expect(effectiveValueV2(one, host, "range")).toBe(0);
    const none = applyAtomicOperationsV2(one, [{ kind: "RETREAT", cardIds: [loki] }]).state;
    expect(effectiveValueV2(none, host, "range")).toBe(5);
  });

  it("SD03/SD04 常驻替换和增减按实时场面重算", () => {
    const s = state();
    const actor = s.activePlayer;
    const enemy = (actor === 0 ? 1 : 0) as PlayerIndex;
    const rear = place(s, actor, "rear", "SD03-004", { level: 3, range: 1 });
    expect(effectiveValueV2(s, rear, "range")).toBe(3);
    s.players[actor].field.rear = [];
    s.players[actor].baseCards.push(rear);
    expect(effectiveValueV2(s, rear, "level")).toBe(4);

    const host = place(s, actor, "vanguard", "HOST", { range: 5, power: 2000 });
    const entangle = place(s, actor, "hand", "SD03-016");
    s.players[actor].hand = s.players[actor].hand.filter((id) => id !== entangle);
    s.attachments[host] = [entangle];
    expect(effectiveValueV2(s, host, "range")).toBe(1);
    const loki = place(s, actor, "hand", "SD04-001");
    s.players[actor].hand = s.players[actor].hand.filter((id) => id !== loki);
    s.attachments[host].push(loki);
    expect(effectiveValueV2(s, host, "range")).toBe(0);
    expect(effectiveValueV2(s, host, "power")).toBe(3000);

    const enemyRear = place(s, enemy, "rear", "ENEMY", { level: 4 });
    place(s, actor, "base", "SD04-016");
    expect(effectiveValueV2(s, enemyRear, "level")).toBe(2);
  });

  it("高等级号召支付统一读取素材有效等级，基地的「壁影寒光」按 Lv4 支付", () => {
    const s = state();
    const actor = s.activePlayer;
    const panther = place(s, actor, "base", "SD03-004", { level: 3 });
    const summon = place(s, actor, "hand", "LV4-SUMMON", { level: 4 });
    expect(effectiveValueV2(s, panther, "level")).toBe(4);
    const requested = executeCommandV2(s, { actor, commandId: "summon-effective-payment", expectedRevision: s.revision, command: { type: "SUMMON_CHARACTER", cardId: summon, destination: "rear" } });
    expect(requested.ok).toBe(true);
    if (!requested.ok || requested.state.decision?.kind !== "SUMMON_PAYMENT") return;
    expect(requested.state.decision.choices).toContain(panther);
    const paid = executeCommandV2(requested.state, { actor, commandId: "pay-effective-level", expectedRevision: requested.state.revision, command: { type: "ANSWER_DECISION", decisionId: requested.state.decision.id, cardIds: [panther] } });
    expect(paid.ok).toBe(true);
    if (!paid.ok || paid.state.decision?.kind !== "SUMMON_DESTINATION") return;
    expect(paid.state.players[actor].baseCards).not.toContain(panther);
    expect(paid.state.decision.choices).toContain("zone:rear");
    const placed = executeCommandV2(paid.state, { actor, commandId: "place-effective-level", expectedRevision: paid.state.revision, command: { type: "ANSWER_DECISION", decisionId: paid.state.decision.id, cardIds: ["zone:rear"] } });
    expect(placed.ok).toBe(true);
    if (placed.ok) expect(placed.state.players[actor].field.rear).toContain(summon);
  });

  it.each([1, 2])("SD03-003 对 %i 张合格手牌使用同一放置流程，并在放置成功后撤退来源", count => {
    const s = state();
    const actor = s.activePlayer;
    const other = actor === 0 ? 1 : 0;
    const source = place(s, actor, "base", "SD03-003");
    const invalid = place(s, actor, "hand", "UNRELATED");
    const valid = Array.from({ length: count }, (_, i) => place(s, actor, "hand", "ALLY-" + i, { features: ["复仇者联盟"] }));
    const selected = valid[count - 1];
    place(s, actor, "vanguard", "OCCUPIED");
    const triggers = collectTriggeredEffectsV2(s, [{ type: "BATTLE_BASE_MOVED", actor, cardId: source, from: "rear", destination: "base" }]);
    const answer = (current: GameStateV2, cardIds: string[]) => executeAuthoritativeCommandV2(current, {
      actor, commandId: "call-" + current.revision, expectedRevision: current.revision,
      command: { type: "ANSWER_DECISION", decisionId: current.decision!.id, cardIds },
    });
    const optional = prepareEffectResolutionV2(s, triggers).state;
    expect(optional.decision?.kind).toBe("OPTIONAL_EFFECT");
    const pending = answer(optional, ["resolve"]);
    if (!pending.ok) throw new Error("未能进入紧急号召的选择步骤");
    const recovered = JSON.parse(JSON.stringify(pending.state)) as GameStateV2;
    const decision = recovered.decision;
    if (decision?.kind !== "EFFECT_TARGETS") throw new Error("缺少放置选择");
    expect(decision.choiceKind).toBe(count === 1 ? "field_location" : "mixed");
    expect(decision.choices).not.toContain(invalid);
    expect(decision.choices).not.toContain("zone:vanguard");
    expect(projectBattleViewV2(recovered, other, "test").decisionCards).toEqual([]);
    expect(answer(recovered, [invalid, "zone:rear"]).ok).toBe(false);
    const choice = count === 1 ? ["zone:rear"] : [selected, "zone:rear"];
    const result = answer(recovered, choice);
    expect(result).toEqual(answer(pending.state, choice));
    if (!result.ok) throw new Error("合法放置被拒绝");
    expect(result.state.players[actor].field.rear).toEqual([selected]);
    expect(result.state.players[actor].hand).toContain(invalid);
    expect(result.state.players[actor].retreat).toContain(source);
  });

  it("放置前重新校验候选，手牌失效时不执行后续撤退", () => {
    const s = state();
    const actor = s.activePlayer;
    const source = place(s, actor, "base", "SD03-003");
    const ally = place(s, actor, "hand", "ALLY", { features: ["复仇者联盟"] });
    const def = STARTER_EFFECT_DEFINITIONS_SD03_SD04_V2.find(item => item.effectId === "emergency-call")!;
    expect(def.targeting!(s, actor, source).choices).toContain("zone:rear");
    s.players[actor].hand = s.players[actor].hand.filter(id => id !== ally);
    s.players[actor].retreat.push(ally);
    expect(def.targeting!(s, actor, source).choices).toEqual([]);
    expect(def.validateTargets!(s, actor, source, ["zone:rear"])).not.toBeNull();
    expect(def.buildOperations(s, actor, source, ["zone:rear"])).toEqual([]);
  });

  it("304.1.g 手中「天降正义」仅在选定位置后展示一次，跳过、询问、失去来源均不亮牌", () => {
    const s = state();
    const actor = s.activePlayer;
    const enemy = actor === 0 ? 1 : 0;
    const source = place(s, actor, "hand", "SD03-010");
    const entered = place(s, enemy, "rear", "ENEMY", { level: 6 });
    const candidates = collectTriggeredEffectsV2(s, [
      { type: "CHARACTER_PLACED", actor: enemy, cardId: entered, destination: "rear", placementKind: "effect" },
    ]);
    const ask = prepareEffectResolutionV2(s, candidates);
    expect(ask.events.map(e => e.type)).toEqual(["OPTIONAL_EFFECT_REQUESTED"]);
    const answer = (current: GameStateV2, choice: string) => {
      const result = executeAuthoritativeCommandV2(current, {
        actor, commandId: "hand-" + current.revision, expectedRevision: current.revision,
        command: { type: "ANSWER_DECISION", decisionId: current.decision!.id, cardIds: [choice] },
      });
      if (!result.ok) throw new Error(result.message);
      return result;
    };
    expect(answer(ask.state, "skip").events.map(e => e.type)).toEqual(["OPTIONAL_EFFECT_CHOSEN"]);
    const target = answer(ask.state, "resolve");
    expect(target.events.map(e => e.type)).toEqual(["OPTIONAL_EFFECT_CHOSEN", "EFFECT_TARGETS_REQUESTED"]);
    for (const current of [ask.state, target.state]) {
      for (const view of [projectBattleViewV2(current, enemy, "test"), projectObserverBattleViewV2(current, "public", "test")]) {
        expect(view.pendingDecision).toBeNull();
        expect(JSON.stringify(view)).not.toContain(source);
      }
    }
    const resolved = answer(structuredClone(target.state), "zone:rear");
    expect(resolved.events.filter(e => e.type === "CARDS_REVEALED")).toEqual([
      { type: "CARDS_REVEALED", presentationOnly: true, cards: [{ instanceId: source, definitionId: s.cards[source].definitionId }] },
    ]);
    expect(resolved.events.slice(1, 4).map(e => e.type)).toEqual([
      "CARDS_REVEALED", "EFFECT_PRESENTED", "CARD_PLACED_FIELD_BY_EFFECT",
    ]);
    expect(resolved.state.players[actor].field.rear).toEqual([source]);
    const gone = applyAtomicOperationsV2(s, [{ kind: "DISCARD", cardIds: [source] }]).state;
    expect(prepareEffectResolutionV2(gone, candidates).events).toEqual([]);
  });

  it("304.2.d 应对起动先展示「恶作剧之神」后结附，规则展示不会帮其他展示效果续接", () => {
    const s = state();
    const actor = s.activePlayer;
    const source = place(s, actor, "hand", "SD04-001");
    const host = place(s, actor, "vanguard", "HOST", { features: ["人类"] });
    place(s, actor, "retreat", "SD01-009");
    place(s, actor, "retreat", "MATCHING-LEVEL");
    const ask = executeAuthoritativeCommandV2(s, { actor, commandId: "response", expectedRevision: s.revision,
      command: { type: "ACTIVATE_EFFECT", sourceCardId: source, effectId: "mischief-attach" } });
    if (!ask.ok) throw new Error(ask.message);
    expect(ask.events.map(e => e.type)).toEqual(["EFFECT_TARGETS_REQUESTED"]);
    const result = executeAuthoritativeCommandV2(ask.state, { actor, commandId: "attach", expectedRevision: ask.state.revision,
      command: { type: "ANSWER_DECISION", decisionId: ask.state.decision!.id, cardIds: [host] } });
    if (!result.ok) throw new Error(result.message);
    expect(result.events.slice(2, 5)).toMatchObject([
      { type: "CARDS_REVEALED", cards: [{ instanceId: source, definitionId: s.cards[source].definitionId }] },
      { type: "EFFECT_PRESENTED", activation: "response" },
      { type: "CARD_ATTACHED", cardId: source, hostCardId: host },
    ]);
    expect(result.events[2]).not.toHaveProperty("sourceCardId");
    expect(result.state.decision).toBeNull();
  });

  it("「天降正义」确认发动后只选择战区，点击位置立即入场", () => {
    const s = state();
    const actor = s.activePlayer;
    const source = place(s, actor, "hand", "SD03-010", { level: 6 });
    const effect = STARTER_EFFECT_DEFINITIONS_SD03_SD04_V2.find((item) => item.effectId === "justice-from-above")!;
    const targeting = effect.targeting!(s, actor, source);
    expect(targeting.choiceKind).toBe("field_location");
    expect(targeting.min).toBe(1);
    expect(targeting.choices).not.toContain(source);
    expect(targeting.choices).toContain("zone:rear");
    expect(effect.validateTargets?.(s, actor, source, ["zone:rear"])).toBeNull();
    const placed = applyAtomicOperationsV2(s, effect.buildOperations(s, actor, source, ["zone:rear"]));
    expect(placed.state.players[actor].field.rear).toContain(source);
    expect(placed.state.players[actor].hand).not.toContain(source);
  });

  it("共用原子支持回手、效果战基移动和场上/撤退区替换", () => {
    let s = state();
    const actor = s.activePlayer;
    const baseRole = place(s, actor, "base", "MOVER");
    const moved = applyAtomicOperationsV2(s, [{ kind: "MOVE_BATTLE_BASE", cardId: baseRole, destination: "rear" }]);
    expect(moved.trace[0].succeeded).toBe(true);
    expect(moved.state.players[actor].field.rear).toEqual([baseRole]);
    expect(moved.state.usage.enteredThisTurn).not.toContain(baseRole);
    expect(moved.state.usage.movedCardIds).not.toContain(baseRole);

    s = moved.state;
    const host = place(s, actor, "vanguard", "HOST");
    const attached = place(s, actor, "hand", "ATTACHED");
    s.players[actor].hand = s.players[actor].hand.filter((id) => id !== attached);
    s.attachments[host] = [attached];
    const returned = applyAtomicOperationsV2(s, [{ kind: "RETURN_TO_HAND", cardIds: [host] }]);
    expect(returned.state.players[actor].hand).toEqual(expect.arrayContaining([host, attached]));

    s = returned.state;
    const incoming = place(s, actor, "retreat", "SD04-014");
    const outgoing = place(s, actor, "flankLeft", "LV6", { level: 6 });
    const swapped = applyAtomicOperationsV2(s, [{ kind: "SWAP_POSITIONS", cardIds: [incoming, outgoing] }]);
    expect(swapped.state.players[actor].field.flankLeft).toEqual([incoming]);
    expect(swapped.state.players[actor].retreat).toContain(outgoing);
    expect(swapped.state.usage.enteredThisTurn).toContain(incoming);
  });

  it("SD03-008 精确允许每回合两次并分别记录", () => {
    let s = state();
    const actor = s.activePlayer;
    const source = place(s, actor, "vanguard", "SD03-008");
    const target = place(s, actor, "rear", "TARGET", { power: 1000 });
    const firstBase = place(s, actor, "covered", "BASE-1");
    const secondBase = place(s, actor, "covered", "BASE-2");
    const effect = STARTER_EFFECT_DEFINITIONS_SD03_SD04_V2.find((item) => item.effectId === "freedom-inspiration")!;
    s = applyAtomicOperationsV2(s, effect.buildOperations(s, actor, source, [firstBase, target])).state;
    expect(effect.canActivate?.(s, actor, source)).toBe(true);
    s = applyAtomicOperationsV2(s, effect.buildOperations(s, actor, source, [secondBase, target])).state;
    expect(effect.canActivate?.(s, actor, source)).toBe(false);
    expect(effectiveValueV2(s, target, "power")).toBe(2000);
  });

  it("应对·起动在自己的行动阶段与应对时机共用同一效果入口", () => {
    const s = state();
    const actor = s.activePlayer;
    const source = place(s, actor, "hand", "SD04-001");
    place(s, actor, "vanguard", "HUMAN", { features: ["人类"] });
    const result = executeCommandV2(s, {
      actor,
      commandId: "response-in-action",
      expectedRevision: s.revision,
      command: { type: "ACTIVATE_EFFECT", sourceCardId: source, effectId: "mischief-attach" },
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.state.decision?.kind).toBe("EFFECT_TARGETS");
  });

  it("SD03-017「闪光箭」在攻击宣告后的战斗应对窗口可起动并完整处理代价与目标", () => {
    const s = state();
    const attacker = s.activePlayer;
    const responder = (attacker === 0 ? 1 : 0) as PlayerIndex;
    const attackingCard = place(s, attacker, "vanguard", "ATTACKER", { power: 3500 });
    const flashArrow = place(s, responder, "rear", "SD03-017", { power: 500 });
    const avenger = place(s, responder, "hand", "AVENGER", { features: ["人类", "复仇者联盟"] });
    s.flow = { kind: "BATTLE_RESPONSE", actor: attacker, priority: responder };
    s.battle = {
      order: ["flankLeft", "vanguard", "flankRight", "rear"],
      cursor: 1,
      attackerId: attackingCard,
      target: { kind: "breach", zone: "vanguard" },
      attackedCardIds: [attackingCard],
      priorityPlayer: responder,
      consecutivePasses: 0,
      responseSummoned: [false, false],
    };

    const responderView = projectBattleViewV2(s, responder, "flash-arrow-response");
    expect(responderView.legalActions).toContainEqual({
      type: "ACTIVATE_EFFECT",
      sourceCardId: flashArrow,
      effectIds: ["flash-arrow"],
    });

    const activated = executeCommandV2(s, {
      actor: responder,
      commandId: "flash-arrow-activate",
      expectedRevision: s.revision,
      command: { type: "ACTIVATE_EFFECT", sourceCardId: flashArrow, effectId: "flash-arrow" },
    });
    expect(activated.ok).toBe(true);
    if (!activated.ok || activated.state.decision?.kind !== "EFFECT_TARGETS") return;
    expect(activated.state.decision.choices).toEqual(expect.arrayContaining([avenger, attackingCard]));

    const resolved = executeCommandV2(activated.state, {
      actor: responder,
      commandId: "flash-arrow-targets",
      expectedRevision: activated.state.revision,
      command: { type: "ANSWER_DECISION", decisionId: activated.state.decision.id, cardIds: [avenger, attackingCard] },
    });
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.state.players[responder].retreat).toContain(avenger);
    expect(effectiveValueV2(resolved.state, attackingCard, "power")).toBe(2500);
    expect(resolved.state.flow).toEqual({ kind: "BATTLE_RESPONSE", actor: attacker, priority: attacker });
  });

  it("SD04-018 先抽牌，再从包含新抽卡的完整手牌中发起舍弃选择", () => {
    const s = state();
    const actor = s.activePlayer;
    const source = place(s, actor, "vanguard", "SD04-018");
    const oldHand = [...s.players[actor].hand];
    const top = s.players[actor].deck[0];
    const candidates = collectTriggeredEffectsV2(s, [{ type: "BATTLE_BASE_MOVED", actor, cardId: source, from: "base", destination: "vanguard" }]);
    const drawn = prepareEffectResolutionV2(s, candidates);
    expect(drawn.state.players[actor].hand).toContain(top);
    expect(drawn.state.decision).toMatchObject({
      kind: "EFFECT_TARGETS", choices: [...oldHand, top], continuation: { effect: { effectId: "run-and-search-discard" } },
    });
  });

  it.each([
    { spaces: 0, remaining: 3, placed: 0 },
    { spaces: 1, remaining: 3, placed: 1 },
    { spaces: 2, remaining: 1, placed: 1 },
    { spaces: 2, remaining: 2, placed: 2 },
  ])("SD04-008 强制盖放按剩余 $remaining 张和 $spaces 个空位结算", ({ spaces, remaining, placed }) => {
    const s = state();
    const actor = s.activePlayer;
    const source = place(s, actor, "retreat", "SD04-008");
    place(s, actor, "base", "BASE");
    for (let i = 0; i < 5 - spaces; i++) place(s, actor, "covered", "COVER-" + i);
    const player = s.players[actor];
    player.hand.push(...player.deck.splice(remaining));
    const triggers = collectTriggeredEffectsV2(s, [{ type: "CARDS_DISCARDED", cardIds: [source] }]);
    expect(triggers).toHaveLength(placed ? 1 : 0);
    const result = prepareEffectResolutionV2(s, triggers);
    expect(result.state.players[actor].baseCovered).toEqual([...player.baseCovered, ...player.deck.slice(0, placed)]);
    expect(result.state.players[actor].deck).toEqual(player.deck.slice(placed));
    expect(result.state.decision).toBeNull();
    expect(result.state.status).toBe(placed === remaining ? "finished" : "playing");
    expect(collectTriggeredEffectsV2(s, [{ type: "CARDS_DISCARDED_TO_LIMIT", actor, cardIds: [source] }])).toEqual([]);
  });

  it("两张 SD04-008 同时被舍弃时，后一个效果从更新后的牌库顶盖放", () => {
    const s = state();
    const actor = s.activePlayer;
    const ids = [place(s, actor, "hand", "SD04-008"), place(s, actor, "hand", "SD04-008")];
    const top = s.players[actor].deck.slice(0, 4);
    const discarded = applyAtomicOperationsV2(s, [{ kind: "DISCARD", cardIds: ids }]);
    const candidates = collectTriggeredEffectsV2(discarded.state, discarded.events);
    const pending = prepareTriggerResolutionV2(discarded.state, candidates).state;
    if (pending.decision?.kind !== "ORDER_TRIGGERS") throw new Error("缺少排序决策");
    const ordered = executeAuthoritativeCommandV2(JSON.parse(JSON.stringify(pending)), {
      actor, commandId: "order", expectedRevision: pending.revision,
      command: { type: "ANSWER_DECISION", decisionId: pending.decision.id, cardIds: [...pending.decision.choices].reverse() },
    });
    if (!ordered.ok) throw new Error(ordered.message);
    expect(ordered.state.players[actor].baseCovered).toEqual(top);
    expect(ordered.state.players[actor].deck).toEqual(s.players[actor].deck.slice(4));
    expect(ordered.state.players[actor].retreat).toEqual(ids);
  });

  it("SD04-018 移动抽空牌库直接终局，不弹出弃牌或继续敌方移动触发", () => {
    registerPromoEffectsSp01V2();
    const s = state();
    const actor = s.activePlayer;
    const source = place(s, actor, "base", "SD04-018");
    place(s, actor === 0 ? 1 : 0, "rear", "SP01-054");
    s.players[actor].hand.push(...s.players[actor].deck.splice(1));
    const result = executeAuthoritativeCommandV2(s, {
      actor, commandId: "move-last", expectedRevision: s.revision,
      command: { type: "MOVE_BATTLE_BASE", cardId: source, from: "base", destination: "vanguard" },
    });
    if (!result.ok) throw new Error(result.message);
    expect(result.state.status).toBe("finished");
    expect(result.state.decision).toBeNull();
    expect(result.events.flatMap(e => e.type === "EFFECT_PRESENTED" ? [e.effectId] : [])).toEqual(["run-and-search-draw"]);
  });

  it("SD04-018 移动后先完成抽弃与 SD04-008 的盖放，再由敌方 SP01-054 降力及裁剪", () => {
    registerPromoEffectsSp01V2();
    const s = state();
    const actor = s.activePlayer;
    const other = actor === 0 ? 1 : 0;
    const source = place(s, actor, "base", "SD04-018", { power: 1000 });
    place(s, other, "rear", "SP01-054");
    const [draw, ...covers] = s.players[actor].deck.slice(0, 3);
    s.cards[draw].cardNo = "SD04-008";
    const moved = executeAuthoritativeCommandV2(s, {
      actor, commandId: "move", expectedRevision: s.revision,
      command: { type: "MOVE_BATTLE_BASE", cardId: source, from: "base", destination: "vanguard" },
    });
    if (!moved.ok || moved.state.decision?.kind !== "EFFECT_TARGETS") throw new Error("移动后未等待舍弃");
    expect(moved.state.players[actor].field.vanguard).toEqual([source]);
    expect(moved.state.decision.choices).toContain(draw);
    expect(projectBattleViewV2(moved.state, other, moved.stateHash).pendingDecision).toBeNull();
    const result = executeAuthoritativeCommandV2(JSON.parse(JSON.stringify(moved.state)), {
      actor, commandId: "discard", expectedRevision: moved.state.revision,
      command: { type: "ANSWER_DECISION", decisionId: moved.state.decision.id, cardIds: [draw] },
    });
    if (!result.ok) throw new Error(result.message);
    expect(result.events.flatMap(e => e.type === "EFFECT_PRESENTED" ? [e.effectId] : [])).toEqual([
      "run-and-search-discard", "strategic-retreat-zemo", "spider-nemesis-lash-move", "spider-nemesis-lash-banish",
    ]);
    expect(result.state.players[actor].baseCovered).toEqual(covers);
    expect(result.state.players[actor].void).toContain(source);
    expect(result.state.players[actor].retreat).toContain(draw);
    expect(result.state.decision).toBeNull();
  });

  it.each([
    ["SD03-018", "void-exile-move"], ["BP01-085", "void-exile-witch-move"],
    ["SD04-007", "hydra-commander-move"], ["SD04-015", "quantum-gate"], ["BP01-111", "quantum-gate-move"],
  ])("%s 基地满时只允许正面基地角色移往空战区", (cardNo, effectId) => {
    registerPromoEffectsBp01V2();
    const s = state();
    const actor = s.activePlayer;
    const source = place(s, actor, "retreat", cardNo);
    const hawk = place(s, actor, "flankLeft", "SD03-006");
    const ally = place(s, actor, "base", "ALLY");
    for (let i = 0; i < 5; i++) place(s, actor, "covered", "COVERED");
    const effect = getEffectV2(cardNo, effectId)!;
    expect(effect.destinationHint).toBe("battle-base");
    const { choices } = effect.targeting!(s, actor, source);
    expect(choices.filter(id => !id.startsWith("zone:"))).toEqual([ally]);
    expect(choices).not.toContain("zone:base");
    expect(choices).not.toContain("zone:flankLeft");
    expect(effect.validateTargets!(s, actor, source, [hawk, "zone:base"])).not.toBeNull();
    expect(effect.validateTargets!(s, actor, source, [ally, "zone:rear"])).toBeNull();
  });

  it.each([false, true])("先后互换基础与交叉骨效果移动，分别计次，基础先行=%s", firstAction => {
    let game = state();
    const actor = game.activePlayer;
    const hawk = place(game, actor, "base", "SD03-006");
    const bones = place(game, actor, "rear", "SD04-007");
    const ordinary = () => {
      const inBase = game.players[actor].baseCards.includes(hawk);
      return executeAuthoritativeCommandV2(game, { actor, commandId: "ordinary-" + game.revision, expectedRevision: game.revision,
        command: { type: "MOVE_BATTLE_BASE", cardId: hawk, from: inBase ? "base" : "flankLeft", destination: inBase ? "flankLeft" : "base" } });
    };
    const activate = () => executeAuthoritativeCommandV2(game, { actor, commandId: "effect-" + game.revision, expectedRevision: game.revision,
      command: { type: "ACTIVATE_EFFECT", sourceCardId: bones, effectId: "hydra-commander-move" } });
    const action = () => {
      const result = ordinary();
      if (!result.ok) throw Error(result.message);
      game = result.state;
    };
    if (firstAction) action();
    const pending = activate();
    if (!pending.ok || !pending.state.decision) throw Error("missing choice");
    const result = executeAuthoritativeCommandV2(pending.state, {
      actor, commandId: "answer", expectedRevision: pending.state.revision,
      command: { type: "ANSWER_DECISION", decisionId: pending.state.decision.id, cardIds: [hawk, firstAction ? "zone:base" : "zone:flankLeft"] },
    });
    if (!result.ok) throw Error(result.message);
    expect(result.events.filter(e => e.type === "BATTLE_BASE_MOVED")).toHaveLength(1);
    game = result.state;
    expect(game.usage.movedCardIds).toEqual(firstAction ? [hawk] : []);
    if (!firstAction) action();
    expect(game.players[actor].baseCards).toContain(hawk);
    expect(ordinary()).toMatchObject({ ok: false, code: "CARD_ALREADY_MOVED" });
    expect(activate().ok).toBe(false);
  });

  it("火力掩护在满基地换位仍触发两次移动，显式禁移时不能部分换位", () => {
    const s = state();
    const a = s.activePlayer;
    const source = place(s, a, "base", "SD03-009");
    for (let i = 0; i < 5; i++) place(s, a, "covered", "COVER");
    const winner = place(s, a, "rear", "SD03-006");
    const event = { type: "CHARACTER_BATTLE_RESOLVED" as const, attackerId: winner, targetId: "loser", winnerCardId: winner, defeatedCardIds: ["loser"], tied: false };
    const trigger = collectTriggeredEffectsV2(s, [event]).find(t => t.sourceCardId === source)!;
    const swapped = applyAtomicOperationsV2(s, trigger.operations);
    expect(swapped.events.filter(e => e.type === "BATTLE_BASE_MOVED")).toHaveLength(2);
    expect(swapped.state.players[a].baseCards).toEqual([winner]);
    expect(swapped.state.players[a].field.rear).toEqual([source]);
    expect(swapped.state.usage.enteredThisTurn).toEqual([]);
    s.usage.movementBlockedCardIds.push(winner);
    expect(collectTriggeredEffectsV2(s, [event])).toEqual([]);
    const denied = applyAtomicOperationsV2(s, trigger.operations);
    expect(denied.state.players[a]).toEqual(s.players[a]);
    expect(denied.trace.map(step => step.succeeded)).toEqual([false, false]);
  });

  it.each([
    ["SD03-018", "movedCardIds"],
    ["SD03-018", "enteredThisTurn"],
    ["LP01-054", "enteredThisTurn"],
    ["LP01-054", "movedCardIds"],
    ["BP01-085", "movedCardIds"],
    ["BP01-085", "enteredThisTurn"],
  ] as const)("%s 满战区的鹰眼攻击过仍可由效果移动，普通行动限制 %s 保持不变", (cardNo, restriction) => {
    registerPromoEffectsBp01V2();
    const s = state();
    const actor = s.activePlayer;
    const other = actor === 0 ? 1 : 0;
    const witch = place(s, actor, "base", cardNo);
    const cost = place(s, actor, "retreat", "COST");
    const hawk = place(s, actor, "flankLeft", "SD03-006");
    const ally = place(s, actor, "flankRight", "SD03-014");
    place(s, actor, "rear", "REAR");
    place(s, actor, "vanguard", "FRONT");
    for (let i = 0; i < 3; i++) place(s, actor, "base", "BASE-" + i);
    s.usage[restriction].push(hawk);
    s.usage.attackedCardIdsByPlayer[actor].push(hawk);
    const effects = collectTriggeredEffectsV2(s, [{ type: "END_TRIGGERS_PROCESSED", actor }]);
    let game = prepareEffectResolutionV2(s, effects).state;
    function answer(ids: string[]) {
      const result = executeAuthoritativeCommandV2(game, { actor, commandId: "move-" + game.revision,
        expectedRevision: game.revision, command: { type: "ANSWER_DECISION", decisionId: game.decision!.id, cardIds: ids } });
      if (!result.ok) throw Error(JSON.stringify(result));
      game = result.state;
    }
    answer(["resolve"]);
    answer([cost]);
    const view = projectBattleViewV2(game, actor, "test");
    expect(view.pendingDecision?.choices).toContain(hawk);
    expect(view.decisionCards.find(c => c.instanceId === hawk)?.destinationChoices).toEqual(["zone:base"]);
    expect(view.players[actor].field.flankLeft[0].moveRestriction).toBeUndefined();
    expect(view.players[actor].baseCards.find(c => c.instanceId === witch)?.moveRestriction).toBe("BATTLE_FULL");
    {
      const restricted = structuredClone(game);
      restricted.usage.movementBlockedCardIds.push(hawk);
      const afterCost = getEffectV2(cardNo, cardNo !== "BP01-085" ? "void-exile-move" : "void-exile-witch-move")!;
      const choices = afterCost.targeting!(restricted, actor, witch).choices;
      expect(choices).not.toContain(hawk);
      expect(choices).toContain(ally);
      expect(choices.filter(id => id === "zone:base")).toHaveLength(1);
      expect(afterCost.validateTargets!(restricted, actor, witch, [hawk, "zone:base"])).not.toBeNull();
      if (restricted.decision?.kind !== "EFFECT_TARGETS") throw Error("expected move");
      restricted.decision.choices = choices;
      expect(projectBattleViewV2(restricted, actor, "test").players[actor].field.flankLeft[0].moveRestriction).toBe("CARD_MOVE_FORBIDDEN");
      expect(projectBattleViewV2(restricted, other, "test").players[actor].field.flankLeft[0].moveRestriction).toBeUndefined();
      expect(projectObserverBattleViewV2(restricted, "public", "test").players[actor].field.flankLeft[0].moveRestriction).toBeUndefined();
    }
    answer([hawk, "zone:base"]);
    expect(game.players[actor].baseCards).toContain(hawk);
    expect(game.usage.movedCardIds).toEqual(restriction === "movedCardIds" ? [hawk] : []);
    expect(game.usage.enteredThisTurn).toEqual(restriction === "enteredThisTurn" ? [hawk] : []);
  });

  it.each([
    ["BP01-013", "wakanda-forever-cover", 5000],
    ["BP01-016", "higher-dimensional-shock", 3000],
    ["SP01-041", "spider-nemesis-octopus-victory", 3000],
    ["SP01-072", "top-hater-jameson-move", 3000],
  ] as const)("%s 移入基地的筛选、发动和结算共用禁移与容量检查", (cardNo, effectId, power) => {
    registerPromoEffectsBp01V2();
    registerPromoEffectsSp01V2();
    const s = state();
    const actor = s.activePlayer;
    const controller = cardNo === "SP01-072" ? actor : actor === 0 ? 1 : 0;
    const source = place(s, actor, "rear", cardNo);
    const target = place(s, controller, "flankLeft", "TARGET", { level: 2, features: ["人类", "蛛网"], power });
    const effect = getEffectV2(cardNo, effectId)!;
    const enabled = () => effect.condition?.(s, actor, source) ?? effect.canActivate?.(s, actor, source);
    expect(enabled()).toBe(true);
    expect(effect.targeting!(s, actor, source).choices).toContain(target);
    s.usage.enteredThisTurn.push(target);
    expect(enabled()).toBe(true);
    expect(effect.targeting!(s, actor, source).choices).toContain(target);
    s.usage.enteredThisTurn.pop();
    s.usage.movedCardIds.push(target);
    expect(enabled()).toBe(true);
    expect(effect.targeting!(s, actor, source).choices).toContain(target);
    s.usage.movementBlockedCardIds.push(target);
    expect(enabled()).toBe(false);
    expect(effect.targeting!(s, actor, source).choices).not.toContain(target);
    s.usage.movementBlockedCardIds.pop();
    for (let i = 0; i < 6; i++) place(s, controller, i < 3 ? "covered" : "base", "BASE");
    expect(enabled()).toBe(false);
    expect(effect.targeting!(s, actor, source).choices).toEqual([]);
  });

  it("SP01-068 宿主被禁止移动时不能触发后续盖伏", () => {
    registerPromoEffectsSp01V2();
    const s = state();
    const actor = s.activePlayer;
    const source = place(s, actor, "hand", "SP01-068");
    const host = place(s, actor, "rear", "HOST");
    const effect = getEffectV2("SP01-068", "responsibility-inheritance-attach")!;
    const enabled = () => effect.condition!(s, actor, source, { triggerEvent: { type: "CARD_ATTACHED", cardId: source, hostCardId: host } });
    expect(enabled()).toBe(true);
    s.usage.movementBlockedCardIds.push(host);
    expect(enabled()).toBe(false);
  });

  it("SD03-018 先从撤退区裁剪角色，再单独选择场上角色进行战基移动", () => {
    const s = state();
    const actor = s.activePlayer;
    const witch = place(s, actor, "vanguard", "SD03-018");
    const retreatRole = place(s, actor, "retreat", "RETREAT-ROLE");
    const mover = place(s, actor, "base", "MOVER");
    const opponent: PlayerIndex = actor === 0 ? 1 : 0;
    expect(collectTriggeredEffectsV2(s, [{ type: "END_TRIGGERS_PROCESSED", actor: opponent }]).map((item) => item.effectId)).toContain("void-exile-banish");
    const candidates = collectTriggeredEffectsV2(s, [{ type: "END_TRIGGERS_PROCESSED", actor }]);
    expect(candidates.map((item) => item.effectId)).toEqual(["void-exile-banish"]);
    let current = prepareEffectResolutionV2(s, candidates).state;
    expect(current.decision?.kind).toBe("OPTIONAL_EFFECT");
    if (current.decision?.kind !== "OPTIONAL_EFFECT") return;

    let result = executeAuthoritativeCommandV2(current, { actor, commandId: "void-exile-resolve", expectedRevision: current.revision, command: { type: "ANSWER_DECISION", decisionId: current.decision.id, cardIds: ["resolve"] } });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    current = result.state;
    expect(current.decision?.kind).toBe("EFFECT_TARGETS");
    if (current.decision?.kind !== "EFFECT_TARGETS") return;
    expect(current.decision.choices).toEqual([retreatRole]);
    expect(current.decision.prompt).toContain("打开撤退区");

    result = executeAuthoritativeCommandV2(current, { actor, commandId: "void-exile-banish", expectedRevision: current.revision, command: { type: "ANSWER_DECISION", decisionId: current.decision.id, cardIds: [retreatRole] } });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    current = result.state;
    expect(current.players[actor].void).toContain(retreatRole);
    expect(current.decision?.kind).toBe("EFFECT_TARGETS");
    if (current.decision?.kind !== "EFFECT_TARGETS") return;
    expect(current.decision.choices).toContain(witch);
    expect(current.decision.choices).toContain(mover);
    expect(current.decision.choices).toContain("zone:base");
    expect(current.decision.choices).toContain("zone:rear");
    expect(current.decision.choices).not.toContain(retreatRole);
    const hints = projectBattleViewV2(current, actor, "test").decisionCards;
    expect(hints.find(card => card.instanceId === witch)?.destinationChoices).toEqual(["zone:base"]);
    expect(hints.find(card => card.instanceId === mover)?.destinationChoices).toEqual(["zone:flankLeft", "zone:flankRight", "zone:rear"]);
    expect(projectBattleViewV2(current, opponent, "test").decisionCards).toEqual([]);

    result = executeAuthoritativeCommandV2(current, { actor, commandId: "void-exile-move", expectedRevision: current.revision, command: { type: "ANSWER_DECISION", decisionId: current.decision.id, cardIds: [mover, "zone:rear"] } });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state.players[actor].field.rear).toContain(mover);
    expect(result.state.decision).toBeNull();
  });
});
