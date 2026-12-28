import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import WebSocket from "ws";
import type { BattleViewV2 } from "@hero-rush/game-core";
import { PROTOCOL_VERSION_V2, SandboxCommandPayloadV2Schema, ServerMessageV2Schema, type SandboxCommandPayloadV2Message } from "@hero-rush/protocol";
import { loadCardCatalog } from "../src/catalog.js";
import { SandboxRoomV2 } from "../src/game/SandboxRoomV2.js";
import { choosePracticeCommand, type PracticeLevel } from "../src/game/practiceOpponentV2.js";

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

  it("saves short-range attackers for the front and takes a finishing breach over a winning battle", () => {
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
    view.players[1].field.rear = [{ ...front, instanceId: "enemy", effectivePower: 5000 }];
    view.legalActions = [{ type: "DECLARE_ATTACK", attackerId: ranged.instanceId, targets: [
      { kind: "character", cardId: "enemy" }, { kind: "breach", zone: "flankRight" },
    ] }];
    expect(choosePracticeCommand(view, "advanced")).toMatchObject({ target: { kind: "character" } });
    own.rushDeckCount = 1;
    expect(choosePracticeCommand(view, "advanced")).toMatchObject({ target: { kind: "breach" } });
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
