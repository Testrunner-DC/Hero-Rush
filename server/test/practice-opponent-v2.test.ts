import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import WebSocket from "ws";
import { allowedCommandTypesV2, createSandboxGameV2, executeAuthoritativeCommandV2,
  hashStateV2, projectBattleViewV2, type BattleViewV2 } from "@hero-rush/game-core";
import { PROTOCOL_VERSION_V2, SandboxCommandPayloadV2Schema, ServerMessageV2Schema, type SandboxCommandPayloadV2Message } from "@hero-rush/protocol";
import { loadCardCatalog } from "../src/catalog.js";
import { SandboxRoomV2 } from "../src/game/SandboxRoomV2.js";
import { choosePracticeRoomCommand } from "../src/game/practiceRoomOpponentV2.js";
import { baselinePracticeWeights, choosePracticeCommand, practiceDevelopmentContext, practiceDevelopmentFeatures, practiceDevelopmentOptions,
  PRACTICE_ATTACK_FEATURE_COUNT, PRACTICE_DEVELOPMENT_FEATURE_COUNT, rankPracticeAttack, rankPracticeDevelopment,
  PRACTICE_MULLIGAN_FEATURE_COUNT, practiceMulliganFeatures, practiceMulliganOptions, rankPracticeMulligan,
  PRACTICE_TEMPO_FEATURE_COUNT, rankPracticeOpening, choosePracticeDevelopmentPosition, type PracticeLevel } from "../src/game/practiceOpponentV2.js";

const catalog = await loadCardCatalog();
function start(level: PracticeLevel, series: string[], seed: string) {
  let last: any;
  const socket = () => ({ readyState: WebSocket.OPEN, send(raw: string) {
    last = ServerMessageV2Schema.parse(JSON.parse(raw));
  } }) as unknown as WebSocket;
  let ws = socket();
  const players = series.map(name => {
    const deck = JSON.parse(readFileSync(new URL("../../public/precon_" + name.toLowerCase() + ".json", import.meta.url), "utf8")).cards;
    const rush = catalog.cards.find(c => c.card_type === 2 && c.card_no.startsWith(name))!;
    return { name, deck, rushDeck: Array(9).fill(rush.id) };
  }) as [{ name: string; deck: string[]; rushDeck: string[] }, { name: string; deck: string[]; rushDeck: string[] }];
  const room = new SandboxRoomV2({ ownerUserId: "practice", ws, catalog, opponent: level, seed, players });
  room.sendCreated("start");
  let count = 0;
  return {
    players,
    get current() { return last; },
    async reconnect() {
      room.disconnect(ws);
      ws = socket();
      await room.resume(ws, "reconnect");
      return last;
    },
    async play(payload: SandboxCommandPayloadV2Message, revision = last.revision) {
      room.enqueue({ type: "SANDBOX_COMMAND_V2", protocolVersion: PROTOCOL_VERSION_V2, matchId: room.id,
        requestId: "req-" + count, commandId: "cmd-" + count++, expectedRevision: revision,
        payload: SandboxCommandPayloadV2Schema.parse(payload) });
      await room.whenIdle();
      return last;
    },
  };
}

describe("practice opponent", () => {
  it("uses free counter calls above easy level and avoids a needless losing attack", () => {
    const view: BattleViewV2 = start("standard", ["SD01", "SD02"], "demo1").current.state;
    view.pendingDecision = null;
    const card = view.players[0].hand[0];
    view.availableActions = ["PASS_PRIORITY", "SUMMON_CHARACTER"];
    view.legalActions = [{ type: "SUMMON_CHARACTER", cardId: card.instanceId, destinations: ["base", "rear"] }];
    expect(choosePracticeCommand(view, "easy")?.type).toBe("PASS_PRIORITY");
    expect(choosePracticeCommand(view, "standard")).toMatchObject({ type: "SUMMON_CHARACTER", destination: "rear" });
    view.flow = { kind: "BATTLE_ATTACK", actor: 0, zone: "rear", attackerId: "attacker" };
    view.combat = { attacker: { cardId: "attacker", power: 1500, zone: "rear", seat: 0, range: 1 },
      distance: null, priorityPlayer: null, consecutivePasses: 0, target: null };
    view.players[1].field.vanguard = [{ ...card, instanceId: "enemy", effectivePower: 3000 }];
    view.availableActions = ["PASS_ATTACK_OPPORTUNITY", "DECLARE_ATTACK"];
    view.legalActions = [{ type: "DECLARE_ATTACK", attackerId: "attacker", targets: [{ kind: "character", cardId: "enemy" }] }];
    expect(choosePracticeCommand(view, "standard")?.type).toBe("PASS_ATTACK_OPPORTUNITY");
    view.availableActions = ["DECLARE_ATTACK"];
    expect(choosePracticeCommand(view, "standard")?.type).toBe("DECLARE_ATTACK");
  });

  it("can hold an unneeded free counter while still filling a threatened breach", () => {
    const view: BattleViewV2 = start("advanced", ["SD01", "SD02"], "counter").current.state;
    const hand = view.players[0].hand[0];
    view.pendingDecision = null;
    view.availableActions = ["PASS_PRIORITY", "SUMMON_CHARACTER"];
    view.legalActions = [{ type: "SUMMON_CHARACTER", cardId: hand.instanceId, destinations: ["rear"] }];
    view.combat = { attacker: { cardId: "enemy", seat: 1, zone: "vanguard", power: 2000, range: 4 },
      target: { kind: "character", cardId: "ally", zone: "vanguard", seat: 0, power: 4000 },
      distance: 1, priorityPlayer: 0, consecutivePasses: 0 };
    const trained = { ...baselinePracticeWeights, counterDiscipline: 1 };
    expect(choosePracticeCommand(view, "advanced", trained)).toEqual({ type: "PASS_PRIORITY" });
    view.combat.target = { kind: "breach", zone: "rear", seat: 0 };
    expect(choosePracticeCommand(view, "advanced", trained)).toMatchObject({ type: "SUMMON_CHARACTER", destination: "rear" });
    view.combat.target = { kind: "breach", zone: "flankLeft", seat: 0 };
    expect(choosePracticeCommand(view, "advanced", trained)).toEqual({ type: "PASS_PRIORITY" });
  });

  it("can pay for a counter that stops the last rush award and place it in the threatened lane", () => {
    const view: BattleViewV2 = start("advanced", ["SD01", "SD02"], "paid-counter").current.state;
    const [card] = view.players[0].hand;
    const attacker = { ...card, instanceId: "public-attacker", keywords: [] as typeof card.keywords };
    view.players[1].field.vanguard = [attacker];
    view.players[1].rushDeckCount = 1;
    view.players[0].baseCoveredCount = 4;
    card.effectiveLevel = 4;
    view.pendingDecision = null;
    view.flow = { kind: "BATTLE_RESPONSE", actor: 1, priority: 0 };
    view.availableActions = ["PASS_PRIORITY", "SUMMON_CHARACTER"];
    view.legalActions = [{ type: "SUMMON_CHARACTER", cardId: card.instanceId, requiresPayment: true, destinations: ["rear", "vanguard"] }];
    view.combat = { attacker: { cardId: attacker.instanceId, seat: 1, zone: "vanguard", power: 3000, range: 1 },
      target: { kind: "breach", seat: 0, zone: "vanguard" }, distance: 1, priorityPlayer: 0, consecutivePasses: 0 };
    const weights = { ...baselinePracticeWeights, responseTactics: 1 };
    expect(choosePracticeCommand(view, "advanced", weights)).toEqual({ type: "SUMMON_CHARACTER", cardId: card.instanceId });
    expect(choosePracticeCommand(view, "advanced", baselinePracticeWeights)).toEqual({ type: "PASS_PRIORITY" });
    attacker.keywords = ["airRaid"];
    expect(choosePracticeCommand(view, "advanced", weights)).toEqual({ type: "PASS_PRIORITY" });
    attacker.keywords = [];
    view.availableActions = ["ANSWER_DECISION"];
    view.pendingDecision = { kind: "SUMMON_DESTINATION", id: "paid", actor: 0, choices: ["zone:rear", "zone:vanguard"],
      min: 1, max: 1, prompt: "选位置", continuation: { kind: "RESUME_SUMMON_DESTINATION", cardId: card.instanceId,
        paymentCardIds: [], retreatedCardIds: [], summonKind: "battle_response" } };
    expect(choosePracticeCommand(view, "advanced", weights)).toEqual({ type: "ANSWER_DECISION", decisionId: "paid", cardIds: ["zone:vanguard"] });
  });

  it("can clear a defender so the next attacker can reach its breach", () => {
    const view: BattleViewV2 = start("advanced", ["SD01", "SD02"], "followup-attack").current.state;
    const [card] = view.players[0].hand;
    const attacker = { ...card, effectivePower: 5500, effectiveRange: 2, keywords: [] };
    const ally = { ...attacker, instanceId: "public-ally", effectivePower: 1500 };
    const defender = { ...attacker, instanceId: "public-defender", effectivePower: 3500, effectiveRange: 1 };
    view.players[0].field.vanguard = [attacker];
    view.players[0].field.flankLeft = [ally];
    view.players[1].field.vanguard = [defender];
    view.pendingDecision = null;
    view.flow = { kind: "BATTLE_ATTACK", actor: 0, zone: "vanguard", attackerId: attacker.instanceId };
    view.battle = { order: ["vanguard", "flankLeft", "flankRight", "rear"], cursor: 0, attackerId: attacker.instanceId,
      target: null, priorityPlayer: null, consecutivePasses: 0, responseSummoned: [false, false], attackedCardIds: [] };
    view.combat = { attacker: { cardId: attacker.instanceId, seat: 0, zone: "vanguard", power: 5500, range: 2 },
      target: null, distance: null, priorityPlayer: null, consecutivePasses: 0 };
    view.availableActions = ["DECLARE_ATTACK", "PASS_ATTACK_OPPORTUNITY"];
    const breach = { kind: "breach", zone: "flankLeft" } as const;
    const clear = { kind: "character", cardId: defender.instanceId } as const;
    view.legalActions = [{ type: "DECLARE_ATTACK", attackerId: attacker.instanceId, targets: [clear, breach] }];
    expect(choosePracticeCommand(view, "advanced", baselinePracticeWeights)).toMatchObject({ target: breach });
    const weights = { ...baselinePracticeWeights, followupAttack: 75 };
    expect(choosePracticeCommand(view, "advanced", weights)).toMatchObject({ target: clear });
    view.players[0].rushDeckCount = 1;
    expect(choosePracticeCommand(view, "advanced", weights)).toMatchObject({ target: breach });
  });

  it("can remove a visible finishing threat before taking an available breach", () => {
    const view: BattleViewV2 = start("advanced", ["SD01", "SD02"], "remove-rush-threat").current.state;
    const [card] = view.players[0].hand;
    const attacker = { ...card, effectivePower: 6000, effectiveRange: 2, keywords: [] };
    const defender = { ...card, instanceId: "public-threat", effectivePower: 3500, effectiveRange: 2,
      keywords: ["onslaught"] as typeof card.keywords };
    view.players[0].field.vanguard = [attacker];
    view.players[0].field.flankRight = [];
    view.players[0].field.flankLeft = [];
    view.players[0].field.rear = [];
    view.players[0].rushDeckCount = 5;
    view.players[1].field.vanguard = [defender];
    view.players[1].rushDeckCount = 2;
    view.pendingDecision = null;
    view.flow = { kind: "BATTLE_ATTACK", actor: 0, zone: "vanguard", attackerId: attacker.instanceId };
    view.battle = { order: ["vanguard", "flankLeft", "flankRight", "rear"], cursor: 0, attackerId: attacker.instanceId,
      target: null, priorityPlayer: null, consecutivePasses: 0, responseSummoned: [false, false], attackedCardIds: [] };
    view.combat = { attacker: { cardId: attacker.instanceId, seat: 0, zone: "vanguard", power: 6000, range: 2 },
      target: null, distance: null, priorityPlayer: null, consecutivePasses: 0 };
    view.availableActions = ["DECLARE_ATTACK", "PASS_ATTACK_OPPORTUNITY"];
    const breach = { kind: "breach", zone: "flankRight" } as const;
    const clear = { kind: "character", cardId: defender.instanceId } as const;
    view.legalActions = [{ type: "DECLARE_ATTACK", attackerId: attacker.instanceId, targets: [clear, breach] }];
    const weights = { ...baselinePracticeWeights, followupAttack: 25 };
    expect(choosePracticeCommand(view, "advanced", weights)).toMatchObject({ target: breach });
    expect(choosePracticeCommand(view, "advanced", { ...weights, attackProtection: 50 })).toMatchObject({ target: clear });
  });

  it("uses its single opening call on a strong vanguard when taking the first turn", () => {
    const view: BattleViewV2 = start("advanced", ["SD01", "SD02"], "first-turn-setup").current.state;
    const [card] = view.players[0].hand;
    card.effectivePower = 4500;
    card.effectiveRange = 2;
    view.pendingDecision = null;
    view.turnNumber = 1;
    view.actionUsage.summonLimit = 1;
    view.availableActions = ["DEPLOY_BASE", "SUMMON_CHARACTER", "END_ACTION_PHASE"];
    view.legalActions = [{ type: "SUMMON_CHARACTER", cardId: card.instanceId, destinations: ["rear", "vanguard"] }];
    const end = { type: "END_ACTION_PHASE" } as const;
    expect(rankPracticeOpening(view, end, 100)).toEqual({ type: "SUMMON_CHARACTER", cardId: card.instanceId, destination: "vanguard" });
    view.actionUsage.summonLimit = 3;
    expect(rankPracticeOpening(view, end, 100)).toBe(end);
  });

  it("can swap weak or expensive openers while preserving a useful free attacker", () => {
    const view: BattleViewV2 = start("advanced", ["SD01", "SD02"], "opening-curve").current.state;
    const [attack, expensive, weak, unavailable] = view.players[0].hand;
    Object.assign(attack, { effectiveLevel: 3, effectivePower: 5000, effectiveRange: 2, keywords: [] });
    Object.assign(expensive, { effectiveLevel: 5, effectivePower: 7500, effectiveRange: 2, keywords: [] });
    Object.assign(weak, { effectiveLevel: 1, effectivePower: 1000, effectiveRange: 0, keywords: [] });
    Object.assign(unavailable, { effectiveLevel: 5, effectivePower: 500, effectiveRange: 0, keywords: [] });
    const decision = view.pendingDecision;
    if (decision?.kind !== "MULLIGAN") throw Error("Missing projected mulligan");
    view.firstPlayer = 0;
    decision.choices = [attack.instanceId, expensive.instanceId, weak.instanceId];
    const command = choosePracticeCommand(view, "advanced", { ...baselinePracticeWeights, openingCurve: 1 });
    expect(command?.type).toBe("SUBMIT_MULLIGAN");
    if (command?.type !== "SUBMIT_MULLIGAN") throw Error("Missing mulligan response");
    expect(command.cardIds.sort()).toEqual([expensive.instanceId, weak.instanceId].sort());
  });

  it("uses the vanguard to block a close assault while retaining a second attacker", () => {
    const view: BattleViewV2 = start("advanced", ["SD01", "SD02"], "formation-cover").current.state;
    const [front, back] = view.players[0].hand;
    front.effectivePower = 6000;
    front.effectiveRange = 1;
    front.keywords = [];
    back.effectivePower = 1500;
    back.effectiveRange = 2;
    back.keywords = [];
    view.players[0].field.rear = [front];
    view.players[0].field.flankLeft = [back];
    view.players[1].field.vanguard = [{ ...front, instanceId: "public-assault", effectivePower: 4500, keywords: ["assault"] }];
    view.players[1].rushDeckCount = 3;
    view.pendingDecision = null;
    view.flow = { kind: "BATTLE_ADJUST", actor: 0 };
    view.availableActions = ["SUBMIT_BATTLE_LAYOUT"];
    const command = choosePracticeCommand(view, "advanced", { ...baselinePracticeWeights, formationCoverage: 125 });
    expect(command?.type).toBe("SUBMIT_BATTLE_LAYOUT");
    if (command?.type !== "SUBMIT_BATTLE_LAYOUT") throw Error("Missing battle layout");
    expect(command.layout.vanguard).toBe(front.instanceId);
    expect(Object.values(command.layout).filter(Boolean).sort()).toEqual([front.instanceId, back.instanceId].sort());
  });

  it("places the stronger character before a followup attacker in the battle layout", () => {
    const view: BattleViewV2 = start("advanced", ["SD01", "SD02"], "chain-formation").current.state;
    const [strong, fast] = view.players[0].hand;
    Object.assign(strong, { effectivePower: 5500, effectiveRange: 2, keywords: [] });
    Object.assign(fast, { effectivePower: 1000, effectiveRange: 2, keywords: [] });
    view.players[0].field.rear = [strong];
    view.players[0].field.flankLeft = [fast];
    view.players[1].field.vanguard = [{ ...strong, instanceId: "opposing-vanguard", effectivePower: 4000 }];
    view.players[1].field.flankLeft = [{ ...strong, instanceId: "opposing-left", effectivePower: 9000 }];
    view.players[1].field.flankRight = [{ ...strong, instanceId: "opposing-right", effectivePower: 9000 }];
    view.pendingDecision = null;
    view.flow = { kind: "BATTLE_ADJUST", actor: 0 };
    view.availableActions = ["SUBMIT_BATTLE_LAYOUT"];
    const command = choosePracticeCommand(view, "advanced", { ...baselinePracticeWeights, formationChains: 50 });
    expect(command).toMatchObject({ type: "SUBMIT_BATTLE_LAYOUT", layout: { vanguard: strong.instanceId } });
    if (command?.type !== "SUBMIT_BATTLE_LAYOUT") throw Error("Missing battle layout");
    expect([command.layout.flankLeft, command.layout.flankRight]).toContain(fast.instanceId);
  });

  it("distinguishes levels on the same hand and targets without changing the projection", () => {
    const view: BattleViewV2 = start("standard", ["SD01", "SD02"], "demo1").current.state;
    const [first, second] = view.players[0].hand;
    first.effectivePower = 7000;
    second.effectivePower = 1000;
    second.effectiveRange = 1;
    view.pendingDecision = null;
    view.flow = { kind: "ACTION", actor: 0 };
    view.availableActions = ["DEPLOY_BASE", "END_ACTION_PHASE"];
    const third = view.players[0].hand[2];
    third.effectivePower = 2500;
    third.effectiveRange = 1;
    view.availableActions.push("SUMMON_CHARACTER");
    view.legalActions = [first, second, third].map(c => ({ type: "DEPLOY_BASE", cardId: c.instanceId }));
    view.legalActions.push({ type: "SUMMON_CHARACTER", cardId: second.instanceId, destinations: ["vanguard"] });
    const snapshot = structuredClone(view);
    expect(choosePracticeCommand(view, "easy")).toEqual(view.legalActions[0]);
    expect(choosePracticeCommand(view, "standard")).toEqual(view.legalActions[1]);
    expect(choosePracticeCommand(view, "advanced")).toEqual(view.legalActions[2]);
    expect(view).toEqual(snapshot);
    view.flow = { kind: "BATTLE_ATTACK", zone: "rear", actor: 0, attackerId: first.instanceId };
    view.availableActions = ["DECLARE_ATTACK"];
    view.legalActions = [{ type: "DECLARE_ATTACK", attackerId: first.instanceId, targets: [
      { kind: "character", cardId: "other" }, { kind: "breach", zone: "flankRight" },
    ] }];
    expect(choosePracticeCommand(view, "easy")).toMatchObject({ target: { kind: "character" } });
    expect(choosePracticeCommand(view, "standard")).toMatchObject({ target: { kind: "breach" } });
  });

  it("saves short-range attackers for the front and takes a finishing breach over an unscored removal", () => {
    const view: BattleViewV2 = start("advanced", ["SD03", "SD04"], "demo1").current.state;
    const own = view.players[0];
    const [front, ranged] = own.hand.splice(0, 2);
    front.effectiveRange = 1;
    ranged.effectiveRange = 3;
    own.field.rear = [front];
    own.field.vanguard = [ranged];
    view.pendingDecision = null;
    view.availableActions = ["SUBMIT_BATTLE_LAYOUT"];
    expect(choosePracticeCommand(view, "advanced")).toMatchObject({ layout: { vanguard: front.instanceId, flankLeft: ranged.instanceId } });
    view.availableActions = ["DECLARE_ATTACK"];
    view.combat = { attacker: { cardId: ranged.instanceId, power: 7000, zone: "vanguard", seat: 0, range: 3 },
      distance: null, priorityPlayer: null, consecutivePasses: 0, target: null };
    const enemy = { ...front, instanceId: "enemy", effectivePower: 6700 };
    view.players[1].field.rear = [enemy];
    view.legalActions = [{ type: "DECLARE_ATTACK", attackerId: ranged.instanceId, targets: [
      { kind: "character", cardId: "enemy" }, { kind: "breach", zone: "flankRight" },
    ] }];
    expect(choosePracticeCommand(view, "advanced", baselinePracticeWeights)).toMatchObject({ target: { kind: "character" } });
    expect(choosePracticeCommand(view, "advanced")).toMatchObject({ target: { kind: "breach" } });
    enemy.effectivePower = 5000;
    expect(choosePracticeCommand(view, "advanced", baselinePracticeWeights)).toMatchObject({ target: { kind: "character" } });
    expect(choosePracticeCommand(view, "advanced", { ...baselinePracticeWeights, removalPowerThreshold: 6500 }))
      .toMatchObject({ target: { kind: "breach" } });
    enemy.effectivePower = 6700;
    own.rushDeckCount = 1;
    expect(choosePracticeCommand(view, "advanced")).toMatchObject({ target: { kind: "breach" } });
  });

  it("can score an Assault win as a breach without reading any opposing hidden cards", () => {
    const view: BattleViewV2 = start("advanced", ["SD03", "SD04"], "assault").current.state;
    const own = view.players[0];
    const attacker = { ...own.hand[0], effectivePower: 6000, keywords: ["assault"] as const };
    own.field.vanguard = [{ ...attacker, keywords: [...attacker.keywords] }];
    own.rushDeckCount = 1;
    view.players[1].field.vanguard = [{ ...attacker, instanceId: "defender", effectivePower: 3000, keywords: [] }];
    Object.defineProperty(view.players[1], "hand", { get() { throw Error("read an opposing secret"); } });
    view.pendingDecision = null;
    view.availableActions = ["DECLARE_ATTACK"];
    view.combat = { attacker: { cardId: attacker.instanceId, power: 6000, zone: "vanguard", seat: 0, range: 3 },
      distance: null, priorityPlayer: null, consecutivePasses: 0, target: null };
    view.legalActions = [{ type: "DECLARE_ATTACK", attackerId: attacker.instanceId, targets: [
      { kind: "character", cardId: "defender" }, { kind: "breach", zone: "flankRight" },
    ] }];
    expect(choosePracticeCommand(view, "advanced", baselinePracticeWeights)).toMatchObject({ target: { kind: "breach" } });
    expect(choosePracticeCommand(view, "advanced")).toMatchObject({ target: { kind: "character", cardId: "defender" } });
  });

  it("can place the only attacker that reaches a public gap in the vanguard", () => {
    const view: BattleViewV2 = start("advanced", ["SD03", "SD04"], "formation").current.state;
    const [short, long, defender] = view.players[0].hand;
    short.effectiveRange = 1;
    long.effectiveRange = 3;
    view.players[0].field.vanguard = [short];
    view.players[0].field.flankLeft = [long];
    view.players[1].field.vanguard = [{ ...defender, effectivePower: 10000 }];
    view.players[1].field.flankLeft = [{ ...defender, instanceId: "left", effectivePower: 10000 }];
    view.players[1].field.flankRight = [{ ...defender, instanceId: "right", effectivePower: 10000 }];
    view.pendingDecision = null;
    view.availableActions = ["SUBMIT_BATTLE_LAYOUT"];
    expect(choosePracticeCommand(view, "advanced", { ...baselinePracticeWeights, formationTradeValue: 75 }))
      .toMatchObject({ type: "SUBMIT_BATTLE_LAYOUT", layout: { vanguard: long.instanceId, flankLeft: short.instanceId } });
  });

  it("SD01 先手盖放钢铁侠并号召银影侠后，全部难度均不能让盖卡出战", () => {
    const seed = "deploy-sd01";
    const game = start("advanced", ["SD01", "SD03"], seed);
    const [a,b] = game.players;
    const state = structuredClone(createSandboxGameV2({ seed, matchId: game.current.matchId, cardDefinitions: catalog.cards,
      players: [{ ...a, mainDeck: a.deck }, { ...b, mainDeck: b.deck }] }));
    Object.assign(state, { firstPlayer:0, activePlayer:0, turnNumber:1, status:"playing", flow:{kind:"ACTION",actor:0}, decision:null });
    const p = state.players[0];
    p.deck.push(...p.hand.splice(0));
    for (const no of ["SD01-012","SD01-018"]) {
      const index = p.deck.findIndex(id => state.cards[id].cardNo === no);
      expect(index).toBeGreaterThanOrEqual(0);
      p.hand.push(...p.deck.splice(index,1));
    }
    p.hand.push(...p.deck.splice(0,6));
    const [iron, surfer] = p.hand;
    const deploy = executeAuthoritativeCommandV2(state,{actor:0,commandId:"deploy",expectedRevision:state.revision,
      command:{type:"DEPLOY_BASE",cardId:iron}});
    if (!deploy.ok) throw Error(deploy.error.message);
    const call = executeAuthoritativeCommandV2(deploy.state,{actor:0,commandId:"call",expectedRevision:deploy.state.revision,
      command:{type:"SUMMON_CHARACTER",cardId:surfer,destination:"flankLeft"}});
    if (!call.ok) throw Error(call.error.message);
    const view = projectBattleViewV2(call.state,0,hashStateV2(call.state));
    expect(view.players[0].baseCovered[0].effectiveLevel).toBe(6);
    expect(view.players[0].field.flankLeft[0].effectiveLevel).toBe(3);
    expect(view.players[0].handCount).toBe(7);
    expect(view.players[0].deckCount).toBe(41);
    expect(view.legalActions.some(a=>a.type==="MOVE_BATTLE_BASE")).toBe(false);
    for(const level of ["easy","standard","advanced"] as const) {
      expect(choosePracticeRoomCommand(view,level)).toEqual({type:"END_ACTION_PHASE"});
    }
  });

  it("can decline a paid summon that would consume the entire attacking board", () => {
    const view: BattleViewV2 = start("advanced", ["SD01", "SD02"], "preserve-board").current.state;
    const [source, front, flank] = view.players[0].hand.splice(0, 3);
    const side = view.players[0];
    side.hand.push(source);
    source.effectiveLevel = 6;
    source.effectivePower = 8800;
    front.effectiveLevel = flank.effectiveLevel = 3;
    front.effectivePower = flank.effectivePower = 4000;
    front.effectiveRange = flank.effectiveRange = 3;
    side.field.vanguard = [front];
    side.field.flankLeft = [flank];
    view.pendingDecision = null;
    view.availableActions = ["SUMMON_CHARACTER", "END_ACTION_PHASE"];
    view.legalActions = [{ type: "SUMMON_CHARACTER", requiresPayment: true, cardId: source.instanceId, destinations: ["vanguard"] }];
    expect(choosePracticeCommand(view, "advanced", baselinePracticeWeights)).toMatchObject({ type: "SUMMON_CHARACTER" });
    expect(choosePracticeCommand(view, "advanced", { ...baselinePracticeWeights, boardInvestment: 100 }))
      .toEqual({ type: "END_ACTION_PHASE" });
  });

  it("can prefer immediate pressure to a base deployment when a legal summon reaches a breach", () => {
    const view: BattleViewV2 = start("advanced", ["SD01", "SD02"], "board-tempo").current.state;
    const [rush, reserve] = view.players[0].hand;
    rush.effectivePower = 4000;
    rush.effectiveRange = 3;
    reserve.effectivePower = 1200;
    view.pendingDecision = null;
    view.flow = { kind: "ACTION", actor: 0 };
    view.availableActions = ["SUMMON_CHARACTER", "DEPLOY_BASE", "END_ACTION_PHASE"];
    view.legalActions = [
      { type: "SUMMON_CHARACTER", cardId: rush.instanceId, destinations: ["rear", "vanguard"] },
      { type: "DEPLOY_BASE", cardId: reserve.instanceId },
    ];
    expect(choosePracticeCommand(view, "advanced", baselinePracticeWeights)).toEqual(view.legalActions[1]);
    expect(choosePracticeCommand(view, "advanced", { ...baselinePracticeWeights, boardTempo: 100 }))
      .toEqual({ type: "SUMMON_CHARACTER", cardId: rush.instanceId, destination: "vanguard" });
  });

  it("scores only the seat's projected development options without consulting the opponent's hand", () => {
    const view: BattleViewV2 = start("advanced", ["SD01", "SD02"], "model-view").current.state;
    const card = view.players[0].hand[0];
    view.pendingDecision = null;
    view.availableActions = ["SUMMON_CHARACTER", "END_ACTION_PHASE"];
    view.legalActions = [{ type: "SUMMON_CHARACTER", cardId: card.instanceId, destinations: ["base", "rear"] }];
    Object.defineProperty(view.players[1], "hand", { get() { throw Error("read an opposing secret"); } });
    Object.defineProperty(view.players[1], "baseCovered", { get() { throw Error("read an opposing secret"); } });
    const suggested = { type: "SUMMON_CHARACTER" as const, cardId: card.instanceId, destination: "rear" as const };
    expect(practiceDevelopmentOptions(view, suggested)).toEqual([suggested, { type: "END_ACTION_PHASE" }]);
    const sample = practiceDevelopmentFeatures(view, suggested);
    expect(sample).toHaveLength(PRACTICE_DEVELOPMENT_FEATURE_COUNT);
    expect(sample.every(Number.isFinite)).toBe(true);
    expect(sample[0]).toBe(1);
    expect(practiceDevelopmentFeatures(view, { type: "END_ACTION_PHASE" })[4]).toBe(1);
    card.effectiveRange = 3;
    card.effectivePower = 4000;
    const tempoContext = practiceDevelopmentContext(view);
    const tempoSample = practiceDevelopmentFeatures(view, suggested, tempoContext, false, true);
    expect(tempoSample).toHaveLength(PRACTICE_TEMPO_FEATURE_COUNT);
    expect(tempoSample[22]).toBe(0.5);
    expect(tempoSample[25]).toBe(1);
    const tempoCoefficients = Array<number>(PRACTICE_TEMPO_FEATURE_COUNT).fill(0);
    tempoCoefficients[25] = -1;
    expect(rankPracticeDevelopment(view, suggested, { coefficients: tempoCoefficients, incumbentMargin: 0.25 }))
      .toEqual({ type: "END_ACTION_PHASE" });
    const coefficients = Array<number>(PRACTICE_DEVELOPMENT_FEATURE_COUNT).fill(0);
    coefficients[4] = 1;
    expect(rankPracticeDevelopment(view, suggested, { coefficients, incumbentMargin: 0.25 })).toEqual({ type: "END_ACTION_PHASE" });
    expect(rankPracticeDevelopment(view, suggested, { coefficients, incumbentMargin: 1 })).toBe(suggested);
    const summon = Array<number>(PRACTICE_DEVELOPMENT_FEATURE_COUNT).fill(0);
    summon[0] = 1;
    const phases = { coefficients, incumbentMargin: 0.25, phaseCoefficients: [summon, summon] as const };
    view.turnNumber = 2;
    view.players[0].rushDeckCount = 5;
    view.players[1].rushDeckCount = 5;
    expect(rankPracticeDevelopment(view, suggested, phases)).toBe(suggested);
    view.turnNumber = 3;
    expect(rankPracticeDevelopment(view, suggested, phases)).toEqual({ type: "END_ACTION_PHASE" });
    view.players[1].rushDeckCount = 3;
    expect(rankPracticeDevelopment(view, suggested, phases)).toBe(suggested);
    view.availableActions = ["SUMMON_CHARACTER"];
    expect(rankPracticeDevelopment(view, suggested, { coefficients, incumbentMargin: 0 })).toBe(suggested);
  });

  it("can rank a partial mulligan using only cards legally offered to its seat", () => {
    const view: BattleViewV2 = start("advanced", ["SD01", "SD02"], "mulligan-model").current.state;
    const hand = view.players[0].hand;
    hand.forEach((card, i) => {
      card.effectiveLevel = i < 2 ? 2 : 5;
      card.effectivePower = i < 2 ? 4000 : 1200;
    });
    const offered = hand.slice(0, 5).map(card => card.instanceId);
    view.availableActions = ["SUBMIT_MULLIGAN"];
    view.pendingDecision = { id: "opening", kind: "MULLIGAN", actor: 0, choices: offered, min: 0, max: 6,
      continuation: { kind: "AFTER_MULLIGAN", nextActor: 1 } };
    Object.defineProperty(view.players[1], "hand", { get() { throw Error("read an opposing secret"); } });
    const keep = { type: "SUBMIT_MULLIGAN", cardIds: [] } as const;
    const suggested = { ...keep, cardIds: [] as string[] };
    const coefficients = Array<number>(PRACTICE_MULLIGAN_FEATURE_COUNT).fill(0);
    coefficients[3] = -1;
    const options = practiceMulliganOptions(view, suggested);
    expect(options.every(option => option.type === "SUBMIT_MULLIGAN" && option.cardIds.every(id => offered.includes(id)))).toBe(true);
    expect(practiceMulliganFeatures(view, suggested)).toHaveLength(PRACTICE_MULLIGAN_FEATURE_COUNT);
    expect(rankPracticeMulligan(view, suggested, { coefficients, incumbentMargin: 0 }))
      .toEqual({ type: "SUBMIT_MULLIGAN", cardIds: offered.slice(2) });
  });

  it("prefers a projected entry effect when its opposing target can be moved", () => {
    const view: BattleViewV2 = start("advanced", ["SD01", "SD02"], "entry-effect").current.state;
    const [plain, mover] = view.players[0].hand;
    plain.effectIds = [];
    mover.effectIds = ["giant-crash"];
    const target = { ...plain, instanceId: "public-target", moveRestriction: undefined, effectiveLevel: 3, effectivePower: 5000 };
    view.players[1].field.vanguard = [target];
    view.players[0].deckCount = 20;
    view.pendingDecision = null;
    view.availableActions = ["SUMMON_CHARACTER", "END_ACTION_PHASE"];
    view.legalActions = [plain, mover].map(card => ({
      type: "SUMMON_CHARACTER", cardId: card.instanceId, destinations: ["vanguard"],
    }));
    const suggested = { type: "SUMMON_CHARACTER" as const, cardId: plain.instanceId, destination: "vanguard" as const };
    const model = { incumbentMargin: 0.03, coefficients: Array<number>(PRACTICE_DEVELOPMENT_FEATURE_COUNT).fill(0) };
    expect(rankPracticeDevelopment(view, suggested, model)).toBe(suggested);
    expect(rankPracticeDevelopment(view, suggested, model, 2500)).toMatchObject({ cardId: mover.instanceId });
    target.effectiveLevel = 4;
    expect(rankPracticeDevelopment(view, suggested, model, 2500)).toBe(suggested);
    mover.effectIds = ["continuous-interstellar-range"];
    plain.effectiveRange = 1;
    plain.effectiveLevel = 3;
    view.legalActions = [{ type: "SUMMON_CHARACTER", cardId: mover.instanceId, destinations: ["base"] }, view.legalActions[0]];
    expect(rankPracticeDevelopment(view, suggested, model, 2500)).toEqual({
      type: "SUMMON_CHARACTER", cardId: mover.instanceId, destination: "base",
    });
    view.players[1].field.vanguard = [];
    expect(rankPracticeDevelopment(view, suggested, model, 2500)).toBe(suggested);
  });

  it("can compare a worthwhile projected activation before ending development", () => {
    const view: BattleViewV2 = start("advanced", ["SD01", "SD02"], "early-activation").current.state;
    const [source] = view.players[0].hand;
    view.players[0].field.vanguard = [source];
    view.pendingDecision = null;
    view.availableActions = ["ACTIVATE_EFFECT", "END_ACTION_PHASE"];
    view.legalActions = [{ type: "ACTIVATE_EFFECT", sourceCardId: source.instanceId, effectIds: ["machine-detonation"] }];
    const end = { type: "END_ACTION_PHASE" } as const;
    const model = { incumbentMargin: 0.03, coefficients: Array<number>(PRACTICE_DEVELOPMENT_FEATURE_COUNT).fill(0) };
    expect(rankPracticeDevelopment(view, end, model)).toBe(end);
    expect(rankPracticeDevelopment(view, end, model, 0, 0, 175)).toEqual({
      type: "ACTIVATE_EFFECT", sourceCardId: source.instanceId, effectId: "machine-detonation",
    });
    view.legalActions = [];
    expect(rankPracticeDevelopment(view, end, model, 0, 0, 175)).toBe(end);
  });

  it("uses projected range and opposing lanes to choose a reachable deployment", () => {
    const view: BattleViewV2 = start("advanced", ["SD01", "SD02"], "development-reach").current.state;
    const [card] = view.players[0].hand;
    card.keywords = [];
    card.effectiveRange = 1;
    view.pendingDecision = null;
    view.players[1].field.vanguard = [];
    view.availableActions = ["SUMMON_CHARACTER", "END_ACTION_PHASE"];
    view.legalActions = [{ type: "SUMMON_CHARACTER", cardId: card.instanceId, destinations: ["rear", "vanguard"] }];
    const suggested = { type: "SUMMON_CHARACTER" as const, cardId: card.instanceId, destination: "rear" as const };
    const model = { incumbentMargin: 0.025, coefficients: Array<number>(PRACTICE_DEVELOPMENT_FEATURE_COUNT).fill(0) };
    expect(rankPracticeDevelopment(view, suggested, model)).toBe(suggested);
    expect(rankPracticeDevelopment(view, suggested, model, 0, 75)).toMatchObject({ destination: "vanguard" });
    expect(choosePracticeDevelopmentPosition(view, suggested, 75)).toEqual({ ...suggested, destination: "vanguard" });
    const end = { type: "END_ACTION_PHASE" } as const;
    expect(choosePracticeDevelopmentPosition(view, end, 75)).toBe(end);
    card.effectiveRange = 0;
    expect(rankPracticeDevelopment(view, suggested, model, 0, 75)).toBe(suggested);
  });

  it("keeps the same development choice as the exported feature dot product", () => {
    const view: BattleViewV2 = start("advanced", ["SD01", "SD02"], "linear-development-equivalence").current.state;
    const [role, material, paid] = view.players[0].hand;
    view.pendingDecision = null;
    view.availableActions = ["DEPLOY_BASE", "SUMMON_CHARACTER", "MOVE_BATTLE_BASE", "END_ACTION_PHASE"];
    view.legalActions = [
      { type: "DEPLOY_BASE", cardId: material.instanceId },
      { type: "SUMMON_CHARACTER", cardId: role.instanceId, destinations: ["vanguard", "rear"] },
      { type: "SUMMON_CHARACTER", cardId: paid.instanceId, destinations: ["rear"], requiresPayment: true },
      { type: "MOVE_BATTLE_BASE", cardId: "base-role", from: "base", destinations: ["rear"] },
    ];
    view.players[0].baseCoveredCount = 3;
    view.players[0].baseCards = [{ ...material, instanceId: "base-role" }];
    view.players[0].field.flankLeft = [{ ...role, instanceId: "existing-ally" }];
    view.players[1].rushDeckCount = 2;
    const suggested = view.legalActions[0] as { type: "DEPLOY_BASE"; cardId: string };
    const candidates = practiceDevelopmentOptions(view, suggested);
    for (let offset = 0; offset < 22; offset++) {
      const coefficients = Array.from({ length: PRACTICE_DEVELOPMENT_FEATURE_COUNT }, (_, i) => i === 8 ? 0 : Math.sin(i * 33 + offset));
      const ranked = candidates.map((command, i) => ({ command, score: practiceDevelopmentFeatures(view, command)
        .reduce((value, feature, index) => value + feature * coefficients[index], i === 0 ? 0.035 : 0) }));
      ranked.sort((a, b) => b.score - a.score);
      expect(rankPracticeDevelopment(view, suggested, { coefficients, incumbentMargin: 0.035 })).toEqual(ranked[0].command);
    }
  });

  it("can turn down an expensive paid call while retaining the same call with cheap reserve material", () => {
    const view: BattleViewV2 = start("advanced", ["SD01", "SD02"], "paid-opportunity-loss").current.state;
    const [role, material] = view.players[0].hand;
    role.effectiveLevel = 4;
    view.pendingDecision = null;
    view.availableActions = ["SUMMON_CHARACTER", "END_ACTION_PHASE"];
    view.legalActions = [{ type: "SUMMON_CHARACTER", cardId: role.instanceId, destinations: ["rear"], requiresPayment: true }];
    const high = { ...material, instanceId: "material", effectiveLevel: 4, effectivePower: 6000, effectiveRange: 3 };
    view.players[0].field.vanguard = [high];
    const suggested = { type: "SUMMON_CHARACTER" as const, cardId: role.instanceId };
    const model = { incumbentMargin: 0.03, coefficients: Array<number>(PRACTICE_DEVELOPMENT_FEATURE_COUNT).fill(0) };
    expect(rankPracticeDevelopment(view, suggested, model)).toBe(suggested);
    expect(rankPracticeDevelopment(view, suggested, model, 0, 0, 0, 100)).toEqual({ type: "END_ACTION_PHASE" });
    view.players[0].baseCovered = Array.from({ length: 4 }, (_, i) => ({ ...material, instanceId: `base-${i}`, effectivePower: 0, effectiveRange: 0 }));
    expect(rankPracticeDevelopment(view, suggested, model, 0, 0, 0, 50)).toBe(suggested);
  });

  it("can rank a projected finishing attack above passing without adding targets", () => {
    const view: BattleViewV2 = start("advanced", ["SD01", "SD02"], "attack-model").current.state;
    const source = view.players[0].hand[0];
    view.players[0].field.vanguard = [source];
    view.players[0].rushDeckCount = 1;
    view.pendingDecision = null;
    view.availableActions = ["PASS_ATTACK_OPPORTUNITY", "DECLARE_ATTACK"];
    const target = { kind: "breach", zone: "vanguard" } as const;
    view.legalActions = [{ type: "DECLARE_ATTACK", attackerId: source.instanceId, targets: [target] }];
    Object.defineProperty(view.players[1], "hand", { get() { throw Error("read an opposing secret"); } });
    const suggested = { type: "PASS_ATTACK_OPPORTUNITY", attackerId: source.instanceId } as const;
    const coefficients = Array<number>(PRACTICE_ATTACK_FEATURE_COUNT).fill(0);
    coefficients[6] = 1;
    expect(rankPracticeAttack(view, suggested, { coefficients, incumbentMargin: 0.1 }))
      .toEqual({ type: "DECLARE_ATTACK", attackerId: source.instanceId, target });
  });

  it("pays the exact required value once per card and preserves stronger field cards", () => {
    const view: BattleViewV2 = start("standard", ["SD03", "SD04"], "demo1").current.state;
    const own = view.players[0];
    const [field, base, cover] = own.hand.splice(0, 3);
    own.field.vanguard = [field];
    own.baseCards = [base];
    own.baseCovered = [cover];
    view.decisionCards = [field, base, cover].map((card, i) => ({ ...card, paymentValue: [4, 3, 1][i] }));
    view.availableActions = ["ANSWER_DECISION"];
    view.pendingDecision = {
      kind: "SUMMON_PAYMENT", actor: 0, id: "pay", min: 1, max: 3, requiredLevel: 4, prompt: "",
      choices: view.decisionCards.map(card => card.instanceId),
      continuation: { kind: "RESUME_SUMMON_PAYMENT", cardId: own.hand[0].instanceId, summonKind: "action" },
    };
    expect(choosePracticeCommand(view, "standard")).toEqual({
      type: "ANSWER_DECISION", decisionId: "pay", cardIds: [base.instanceId, cover.instanceId],
    });
    view.pendingDecision.requiredLevel = 6;
    expect(choosePracticeCommand(view, "standard")).toBeNull();
  });

  it("can preserve a reachable attacker instead of spending it on a paid call", () => {
    const view: BattleViewV2 = start("advanced", ["SD01", "SD02"], "payment-reach").current.state;
    const own = view.players[0];
    const [source, far, near] = own.hand;
    Object.assign(far, { effectivePower: 4500, effectiveRange: 1, keywords: [] });
    Object.assign(near, { effectivePower: 3500, effectiveRange: 1, keywords: [] });
    own.field.rear = [far];
    own.field.vanguard = [near];
    view.players[1].field.vanguard = [];
    view.decisionCards = [far, near].map(card => ({ ...card, paymentValue: 4 }));
    view.availableActions = ["ANSWER_DECISION"];
    view.pendingDecision = {
      kind: "SUMMON_PAYMENT", actor: 0, id: "pay-reach", min: 1, max: 2, requiredLevel: 4, prompt: "",
      choices: [far.instanceId, near.instanceId],
      continuation: { kind: "RESUME_SUMMON_PAYMENT", cardId: source.instanceId, summonKind: "action" },
    };
    expect(choosePracticeCommand(view, "advanced", baselinePracticeWeights)).toMatchObject({ cardIds: [near.instanceId] });
    expect(choosePracticeCommand(view, "advanced", { ...baselinePracticeWeights, tacticalPayment: 80 }))
      .toMatchObject({ cardIds: [far.instanceId] });
  });

  it("can use a reachable free counter at turn end or save a weak card", () => {
    const view: BattleViewV2 = start("advanced", ["SD01", "SD02"], "turn-reaction-reach").current.state;
    const [card] = view.players[0].hand;
    Object.assign(card, { effectivePower: 4000, effectiveRange: 1, keywords: ["counter"] });
    view.pendingDecision = null;
    view.flow = { kind: "TURN_RESPONSE", actor: 1, priority: 0 };
    view.availableActions = ["SUMMON_CHARACTER", "PASS_PRIORITY"];
    view.legalActions = [{ type: "SUMMON_CHARACTER", cardId: card.instanceId, destinations: ["rear", "vanguard"] }];
    view.players[1].field.vanguard = [];
    const weights = { ...baselinePracticeWeights, turnReaction: 60 };
    expect(choosePracticeCommand(view, "advanced", weights)).toMatchObject({ type: "SUMMON_CHARACTER", destination: "vanguard" });
    Object.assign(card, { effectivePower: 800, effectiveRange: 0 });
    expect(choosePracticeCommand(view, "advanced", weights)).toEqual({ type: "PASS_PRIORITY" });
  });

  it("keeps an affordable opening, answers only its own decisions and never inspects opposing secrets", () => {
    const view: BattleViewV2 = start("advanced", ["SD03", "SD04"], "demo1").current.state;
    const hand = view.players[0].hand;
    hand.forEach((card, i) => { card.effectiveLevel = i < 2 ? 2 : 5; card.effectivePower = 1000 * i; });
    view.availableActions = ["SUBMIT_MULLIGAN"];
    view.pendingDecision = {
      id: "open", actor: 0, kind: "MULLIGAN", choices: hand.map(c => c.instanceId), min: 0, max: 6,
      continuation: { kind: "AFTER_MULLIGAN", nextActor: 1 },
    };
    for (const key of ["hand", "baseCovered"]) Object.defineProperty(view.players[1], key, {
      get() { throw Error("read an opposing secret"); },
    });
    const open = { type: "SUBMIT_MULLIGAN", cardIds: hand.slice(2, -1).map(c => c.instanceId) };
    expect(choosePracticeCommand(view, "advanced")).toEqual(open);
    view.pendingDecision.actor = 1;
    expect(choosePracticeCommand(view, "advanced")).toBeNull();
    view.availableActions = ["ANSWER_DECISION"];
    const effect = { id: "e", sourceCardId: hand[0].instanceId, effectId: "fire-support" };
    view.pendingDecision = { id: "optional", kind: "OPTIONAL_EFFECT", actor: 0, choices: ["resolve", "skip"],
      min: 1, max: 1, prompt: "", continuation: { kind: "RESUME_OPTIONAL_EFFECT", effect } };
    expect(choosePracticeCommand(view, "advanced")).toMatchObject({ cardIds: ["skip"] });
    const foe = { ...hand[0], instanceId: "foe", effectivePower: 6000 };
    view.players[1].field.rear = [foe];
    expect(choosePracticeCommand(view, "advanced")).toMatchObject({ cardIds: ["resolve"] });
    expect(choosePracticeCommand(view, "easy")).toMatchObject({ cardIds: ["skip"] });
    view.decisionCards = [hand[2], hand[1], foe];
    view.pendingDecision = { id: "pick", kind: "EFFECT_TARGETS", actor: 0, choices: view.decisionCards.map(c => c.instanceId),
      min: 1, max: 2, prompt: "", continuation: { kind: "RESUME_TRIGGER_EFFECT_TARGETS", effect } };
    expect(choosePracticeCommand(view, "advanced")).toMatchObject({ cardIds: [hand[1].instanceId, "foe"] });
  });

  it.each(["easy", "standard", "advanced"] as const)("selects distinct payment groups and one zone at %s", level => {
    const view: BattleViewV2 = start(level, ["SD02", "SD01"], "demo1").current.state;
    view.availableActions = ["ANSWER_DECISION"];
    view.decisionCards = view.players[0].hand.slice(0, 4).map((card, i) =>
      ({ ...card, instanceId: String(i), costGroup: [0, 0, 1, 2][i] }));
    view.pendingDecision = { id: "pick", kind: "EFFECT_TARGETS", actor: 0,
      choices: ["0", "1", "2", "3", "zone:base"], min: 4, max: 4, prompt: "", choiceKind: "mixed",
      continuation: { kind: "RESUME_EFFECT_TARGETS", effectId: "death-rebirth-ultron", sourceCardId: "source", activationFlow: "action" } };
    const command = choosePracticeCommand(view, level);
    if (command?.type !== "ANSWER_DECISION") throw Error("expected payment");
    expect(command.cardIds).toHaveLength(4);
    expect(command.cardIds).toEqual(expect.arrayContaining(["2", "3", "zone:base"]));
    expect(command.cardIds.filter(id => id === "0" || id === "1")).toHaveLength(1);
  });

  it("uses exact placement hints, honors host replacement costs and orders a revealed deck", () => {
    const view: BattleViewV2 = start("advanced", ["SD02", "SD01"], "demo1").current.state;
    const [one, two] = view.players[0].hand;
    one.effectivePower = 500;
    two.effectivePower = 3000;
    const x = one.instanceId, y = two.instanceId;
    view.availableActions = ["ANSWER_DECISION"];
    const pick = (effectId: string, choices: string[], min: number, max: number, reorder = false) => {
      view.pendingDecision = { id: "pick", kind: "EFFECT_TARGETS", actor: 0, choices, min, max, prompt: "",
        choiceKind: reorder ? "deck_reorder" : "mixed",
        continuation: { kind: "RESUME_EFFECT_TARGETS", effectId, sourceCardId: "source", activationFlow: "action" } };
      return choosePracticeCommand(view, "advanced");
    };
    view.decisionCards = [{ ...one, placementOptions: [[x, y, "zone:rear"]] }, two];
    expect(pick("suppression-device-hulk", [y, x, "zone:rear"], 2, 3)).toMatchObject({ cardIds: [x, y, "zone:rear"] });
    view.decisionCards = [{ ...one, destinationChoices: ["zone:rear"] }, two];
    expect(pick("place", [x, y, "zone:rear"], 1, 3)).toMatchObject({ cardIds: [x, y, "zone:rear"] });
    for (const level of ["easy", "standard", "advanced"] as const) {
      expect(choosePracticeCommand(view, level)).toMatchObject({ cardIds: level === "advanced" ? [x, y, "zone:rear"] : [x] });
    }
    view.decisionCards = [{ ...one, placementOptions: [[x, "zone:rear"]] }];
    expect(pick("reveal", [x, "zone:rear"], 1, 2)).toMatchObject({ cardIds: [x, "zone:rear"] });
    view.decisionCards = [{ ...one, partnerChoices: [y] }, two];
    expect(pick("pair", [y, x], 2, 2)).toMatchObject({ cardIds: [x, y] });
    view.decisionCards = [one, two];
    expect(pick("reorder", [x, y, "split:0", "split:1", "split:2"], 3, 3, true))
      .toMatchObject({ cardIds: [y, x, "split:1"] });
    view.players[0].field.vanguard = [two];
    view.attachments[y] = [x];
    expect(pick("remote-specialization-attach", [x, y], 1, 2)).toMatchObject({ cardIds: [y, x] });
    expect(pick("opaque", ["hidden:base:1"], 1, 1)).toMatchObject({ cardIds: ["hidden:base:1"] });
  });

  it("can weaken a reachable defender when it changes the outcome of an attack", () => {
    const view: BattleViewV2 = start("advanced", ["SD01", "SD02"], "power-reduction").current.state;
    const [card] = view.players[0].hand;
    const source = { ...card, instanceId: "source", effectivePower: 2000, effectiveRange: 1 };
    const reachable = { ...card, instanceId: "reachable", effectivePower: 2400 };
    const distant = { ...card, instanceId: "distant", effectivePower: 6000 };
    view.players[0].field.vanguard = [source];
    view.players[1].field.vanguard = [reachable];
    view.players[1].field.rear = [distant];
    view.availableActions = ["ANSWER_DECISION"];
    view.decisionCards = [distant, reachable];
    view.pendingDecision = { id: "pick", kind: "EFFECT_TARGETS", actor: 0,
      choices: [distant.instanceId, reachable.instanceId], min: 1, max: 1, prompt: "",
      continuation: { kind: "RESUME_EFFECT_TARGETS", effectId: "psychokinesis-spike", sourceCardId: source.instanceId, activationFlow: "action" } };
    expect(choosePracticeCommand(view, "advanced", baselinePracticeWeights)).toMatchObject({ cardIds: [distant.instanceId] });
    expect(choosePracticeCommand(view, "advanced", { ...baselinePracticeWeights, materialTargets: 100 }))
      .toMatchObject({ cardIds: [reachable.instanceId] });
  });

  it("pays Vulture's three-card discard before the separate machine selection", () => {
    const view: BattleViewV2 = start("advanced", ["SD02", "SD01"], "vulture").current.state;
    const side = view.players[0];
    const [mostValuable, ...remaining] = side.hand.splice(0, 4);
    mostValuable.effectivePower = 10000;
    const discarded = side.hand.pop()!;
    side.retreat = [discarded];
    side.hand = [mostValuable, ...remaining];
    view.decisionCards = [...side.hand, discarded];
    view.availableActions = ["ANSWER_DECISION"];
    view.pendingDecision = { id: "discard", kind: "EFFECT_TARGETS", actor: 0,
      choices: side.hand.map(card => card.instanceId), min: 3, max: 3, prompt: "",
      continuation: { kind: "RESUME_TRIGGER_EFFECT_TARGETS", effect: {
        id: "vulture", effectId: "spider-nemesis-vulture-move", sourceCardId: "vulture",
      } },
    };
    for (const level of ["standard", "advanced"] as const) {
      const answer = choosePracticeCommand(view, level);
      expect(answer).toMatchObject({ type: "ANSWER_DECISION", decisionId: "discard", cardIds: expect.arrayContaining(remaining.map(card => card.instanceId)) });
      if (answer?.type === "ANSWER_DECISION") expect(answer.cardIds).toHaveLength(3);
    }

    view.pendingDecision = { ...view.pendingDecision, id: "machine", choices: [discarded.instanceId], min: 1, max: 1,
      continuation: { kind: "RESUME_TRIGGER_EFFECT_TARGETS", effect: {
        id: "machine", effectId: "spider-nemesis-vulture-attach", sourceCardId: "vulture",
      } },
    };
    expect(choosePracticeCommand(view, "advanced")).toEqual({ type: "ANSWER_DECISION", decisionId: "machine", cardIds: [discarded.instanceId] });
  });

  it("prioritizes a threatened lane, uses a legal response and avoids known repeated activations", () => {
    const view: BattleViewV2 = start("advanced", ["SD03", "SD04"], "demo1").current.state;
    const sourceCardId = view.players[0].hand[0].instanceId;
    view.pendingDecision = null;
    view.availableActions = ["PASS_PRIORITY", "SUMMON_CHARACTER", "ACTIVATE_EFFECT"];
    view.combat = { attacker: { cardId: "enemy", power: 3500, zone: "vanguard", seat: 1, range: 3 },
      target: { kind: "breach", zone: "rear", seat: 0 }, distance: 3, priorityPlayer: 0, consecutivePasses: 0 };
    view.legalActions = [{ type: "ACTIVATE_EFFECT", sourceCardId, effectIds: ["flash-arrow"] },
      { type: "SUMMON_CHARACTER", cardId: sourceCardId, destinations: ["vanguard", "rear"] }];
    expect(choosePracticeCommand(view, "advanced")).toMatchObject({ type: "SUMMON_CHARACTER", destination: "rear" });
    view.legalActions.pop();
    expect(choosePracticeCommand(view, "advanced")).toEqual({ type: "ACTIVATE_EFFECT", sourceCardId, effectId: "flash-arrow" });
    view.availableActions = ["END_ACTION_PHASE", "ACTIVATE_EFFECT"];
    view.legalActions = [{ type: "ACTIVATE_EFFECT", sourceCardId, effectIds: ["unknown-unbounded-effect"] }];
    expect(choosePracticeCommand(view, "advanced")).toEqual({ type: "END_ACTION_PHASE" });
  });

  it.each([
    ["easy", "SD01", "SD02"], ["standard", "SD03", "SD04"],
    ["standard", "SD02", "SD01"], ["easy", "SD04", "SD03"],
    ["advanced", "SD01", "SD03"], ["advanced", "SD04", "SD02"],
  ] as const)("finishes %s %s vs %s using only the two player views", async (level, a, b) => {
    const game = start(level, [a, b], "practice-" + a);
    let played = 0;
    while (game.current.state.status !== "finished" && played++ < 600) {
      const view: BattleViewV2 = game.current.state;
      const other = game.current.sandboxHistory.opponent.acting;
      expect(view.viewer).toBe(0);
      expect(view.players[1].hand).toEqual([]);
      expect(view.players[1].baseCovered).toEqual([]);
      if (other) expect(view.pendingDecision).toBeNull();
      const move = choosePracticeCommand(view, level === "advanced" ? "advanced" : "standard");
      expect(Boolean(move)).toBe(!other);
      const reply = await game.play(move ? { kind: "GAME", actor: 0, command: move } : { kind: "OPPONENT_STEP" });
      expect(reply.type, reply.code + " " + JSON.stringify(move) + " " + view.flow.kind).toBe("COMMAND_ACCEPTED_V2");
      expect(reply.invariantIssues).toEqual([]);
      for (const event of reply.events) {
        if (event.type === "BASE_DEPLOYED" && event.actor === 1) expect(event).not.toHaveProperty("cardId");
      }
    }
    expect(game.current.state.status).toBe("finished");
    expect(game.current.sandboxHistory.opponent.acting).toBe(false);
  }, 20000);

  it("uses the accepted policy through the advanced room command entry point", async () => {
    const seed = "practice-runtime-policy";
    const game = start("advanced", ["SD01", "SD03"], seed);
    let state = createSandboxGameV2({ seed, matchId: game.current.matchId, cardDefinitions: catalog.cards,
      players: [{ ...game.players[0], mainDeck: game.players[0].deck }, { ...game.players[1], mainDeck: game.players[1].deck }] });
    expect(hashStateV2(state)).toBe(game.current.stateHash);
    let differsFromPrevious = false;
    for (let step = 0; step < 80 && !differsFromPrevious; step++) {
      const actor = allowedCommandTypesV2(state, 0).length ? 0 : 1;
      const view = projectBattleViewV2(state, actor, game.current.stateHash);
      const command = actor === 1 ? choosePracticeRoomCommand(view, "advanced") : choosePracticeCommand(view, "standard");
      if (!command) throw Error(`Missing practice command at step ${step}`);
      if (actor === 1) {
        differsFromPrevious = JSON.stringify(command) !== JSON.stringify(choosePracticeCommand(view, "advanced"));
      }
      const expected = executeAuthoritativeCommandV2(state, { actor, command, expectedRevision: state.revision, commandId: `cmd-${step}` });
      if (!expected.ok) throw Error(expected.message);
      const reply = await game.play(actor === 1 ? { kind: "OPPONENT_STEP" } : { kind: "GAME", actor, command });
      expect(reply.type).toBe("COMMAND_ACCEPTED_V2");
      expect(reply.stateHash).toBe(expected.stateHash);
      expect(reply.state.players[1].hand).toEqual([]);
      state = expected.state;
    }
    expect(differsFromPrevious).toBe(true);
  });

  it("keeps both hands private until a deliberate takeover and invalidates outstanding steps", async () => {
    const game = start("advanced", ["SD02", "SD03"], "private");
    const initial = game.current;
    expect(SandboxCommandPayloadV2Schema.safeParse({ kind: "OPPONENT_STEP", actor: 0 }).success).toBe(false);
    for (const payload of [{ kind: "GAME", actor: 1, command: { type: "SUBMIT_MULLIGAN", cardIds: [] } },
      { kind: "FINISH_MULLIGAN" }, { kind: "ATOMIC", operations: [{ kind: "DRAW", actor: 0, count: 1 }] }] as const) {
      expect((await game.play(SandboxCommandPayloadV2Schema.parse(payload), initial.revision)).code).toBe("MANUAL_ONLY");
    }
    if (!initial.sandboxHistory.opponent.acting) {
      expect((await game.play({ kind: "OPPONENT_STEP" }, initial.revision)).code).toBe("NOT_OPPONENT_TURN");
      await game.play({ kind: "GAME", actor: 0, command: { type: "SUBMIT_MULLIGAN", cardIds: [] } }, initial.revision);
    } else await game.reconnect();
    const before = game.current;
    const after = await game.play({ kind: "OPPONENT_STEP" });
    expect(after.type).toBe("COMMAND_ACCEPTED_V2");
    const undo = await game.play({ kind: "HISTORY", direction: "undo" });
    expect(undo.state.players).toEqual(before.state.players);
    const resumed = await game.reconnect();
    expect(resumed.sandboxHistory.opponent).toEqual({ level: "advanced", acting: true });
    expect(resumed.state.players[1].hand).toEqual([]);
    const manual = await game.play({ kind: "TAKE_OVER" });
    expect(manual.sandboxHistory.opponent).toBeUndefined();
    expect(manual.state.players[1].hand).toHaveLength(6);
    expect((await game.play({ kind: "OPPONENT_STEP" }, resumed.revision)).code).toBe("REVISION_MISMATCH");
    expect((await game.play({ kind: "OPPONENT_STEP" }, manual.revision)).code).toBe("NOT_OPPONENT_TURN");
  });
});
