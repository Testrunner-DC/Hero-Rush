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
  it("uses free counter calls only at standard level and avoids a needless losing attack", () => {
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

  it("distinguishes the two levels on the same hand and targets without changing the projection", () => {
    const view: BattleViewV2 = start("standard", ["SD01", "SD02"], "demo1").current.state;
    const [first, second] = view.players[0].hand;
    first.effectivePower = 7000;
    second.effectivePower = 1000;
    view.pendingDecision = null;
    view.flow = { kind: "ACTION", actor: 0 };
    view.availableActions = ["DEPLOY_BASE", "END_ACTION_PHASE"];
    view.legalActions = [first, second].map(c => ({ type: "DEPLOY_BASE", cardId: c.instanceId }));
    const snapshot = structuredClone(view);
    expect(choosePracticeCommand(view, "easy")).toEqual(view.legalActions[0]);
    expect(choosePracticeCommand(view, "standard")).toEqual(view.legalActions[1]);
    expect(view).toEqual(snapshot);
    view.flow = { kind: "BATTLE_ATTACK", zone: "rear", actor: 0, attackerId: first.instanceId };
    view.availableActions = ["DECLARE_ATTACK"];
    view.legalActions = [{ type: "DECLARE_ATTACK", attackerId: first.instanceId, targets: [
      { kind: "character", cardId: "other" }, { kind: "breach", zone: "flankRight" },
    ] }];
    expect(choosePracticeCommand(view, "easy")).toMatchObject({ target: { kind: "character" } });
    expect(choosePracticeCommand(view, "standard")).toMatchObject({ target: { kind: "breach" } });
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

  it.each([
    ["easy", "SD01", "SD02"], ["standard", "SD03", "SD04"],
    ["standard", "SD02", "SD01"], ["easy", "SD04", "SD03"],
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
      const move = choosePracticeCommand(view, "standard");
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
    const game = start("standard", ["SD02", "SD03"], "private");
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
    expect(resumed.sandboxHistory.opponent).toEqual({ level: "standard", acting: true });
    expect(resumed.state.players[1].hand).toEqual([]);
    const manual = await game.play({ kind: "TAKE_OVER" });
    expect(manual.sandboxHistory.opponent).toBeUndefined();
    expect(manual.state.players[1].hand).toHaveLength(6);
    expect((await game.play({ kind: "OPPONENT_STEP" }, resumed.revision)).code).toBe("REVISION_MISMATCH");
    expect((await game.play({ kind: "OPPONENT_STEP" }, manual.revision)).code).toBe("NOT_OPPONENT_TURN");
  });
});
