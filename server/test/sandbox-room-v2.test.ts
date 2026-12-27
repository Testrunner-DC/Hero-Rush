import { describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import { projectSandboxBattleViewV2, type Card, type CardDatabase, type PlayerIndex } from "@hero-rush/game-core";
import { PROTOCOL_VERSION_V2, SandboxCommandPayloadV2Schema, ServerMessageV2Schema, type ClientMessageV2 } from "@hero-rush/protocol";
import { SandboxRoomV2 } from "../src/game/SandboxRoomV2.js";

vi.mock("@hero-rush/game-core", async importOriginal => {
  const core = await importOriginal<typeof import("@hero-rush/game-core")>();
  return { ...core, projectSandboxBattleViewV2: vi.fn(core.projectSandboxBattleViewV2) };
});

type SandboxCommand = Extract<ClientMessageV2, { type: "SANDBOX_COMMAND_V2" }>;
type Message = Record<string, any> & { type: string };

class FakeSocket {
  readyState = WebSocket.OPEN;
  readonly messages: Message[] = [];

  send(payload: string): void {
    const raw = JSON.parse(payload);
    const parsed = ServerMessageV2Schema.parse(raw);
    this.messages.push(parsed as Message);
  }

  take(type: string): Message {
    const index = this.messages.findIndex((message) => message.type === type);
    if (index < 0) throw new Error(`未收到 ${type}`);
    return this.messages.splice(index, 1)[0];
  }
}

function makeCard(id: string, cardType: 1 | 2): Card {
  return {
    id,
    card_no: id,
    name: id,
    card_type: cardType,
    card_type_name: cardType === 1 ? "角色卡" : "冲击卡",
    cost: cardType === 1 ? 1 : 0,
    cost_name: cardType === 1 ? "1" : "",
    attribute: 1,
    attribute_name: "测试",
    attribute_color: "#000000",
    pp_value: cardType === 1 ? 1000 : null,
    dp_value: cardType === 1 ? 1000 : null,
    power: cardType === 1 ? "1000" : null,
    signal_color: null,
    signal_color_text: null,
    feature: null,
    feature_text: null,
    effect: "",
    package: "TEST",
    package_short: "T",
    rarity: 1,
    rarity_code: "C",
    rarity_cn: "普通",
    rarity_color: "#000000",
    image_url: `/cards/${id}.png`,
  };
}

function fixture(withUniquePair = false, seed = "sandbox-layout-regression") {
  const mainDecks = [0, 1].map((seat) => Array.from({ length: 50 }, (_, index) => `P${seat}-M-${index}`)) as [string[], string[]];
  const rushDecks = [0, 1].map((seat) => Array.from({ length: 9 }, (_, index) => `P${seat}-R-${index}`)) as [string[], string[]];
  const cards = [
    ...mainDecks.flatMap((deck) => deck.map((id) => makeCard(id, 1))),
    ...rushDecks.flatMap((deck) => deck.map((id) => makeCard(id, 2))),
  ];
  if (withUniquePair) {
    cards[0].abilityKinds = "UNIQUE";
    mainDecks[0][1] = mainDecks[0][0];
  }
  const catalog: CardDatabase = {
    total_cards: cards.length,
    total_variants: cards.length,
    packages: ["TEST"],
    attributes: {},
    rarities: {},
    cards,
    card_groups: Object.fromEntries(cards.map((card) => [card.card_no, [card.id]])),
  };
  const socket = new FakeSocket();
  const room = new SandboxRoomV2({
    ownerUserId: "sandbox-owner",
    ws: socket as unknown as WebSocket,
    catalog,
    seed,
    players: [
      { name: "玩家一", deck: mainDecks[0], rushDeck: rushDecks[0] },
      { name: "玩家二", deck: mainDecks[1], rushDeck: rushDecks[1] },
    ],
  });
  return { room, socket };
}

function command(room: SandboxRoomV2, revision: number, id: string, payload: SandboxCommand["payload"]): SandboxCommand {
  return {
    type: "SANDBOX_COMMAND_V2", protocolVersion: PROTOCOL_VERSION_V2,
    matchId: room.id, requestId: `request-${id}`, commandId: id, expectedRevision: revision, payload,
  };
}

async function readySandbox(withUniquePair = false) {
  const { room, socket } = fixture(withUniquePair);
  room.enqueue(command(room, 0, "finish", { kind: "FINISH_MULLIGAN" }));
  await room.whenIdle();
  return { room, socket, initial: socket.take("COMMAND_ACCEPTED_V2") };
}

describe("V2 练习房间事务", () => {
  it("同一种子可重试相同开局和后续抽牌，旧局的命令无法作用到新局", async () => {
    const open = (seed: string) => {
      const { room, socket } = fixture(false, seed);
      room.sendCreated("start");
      return { room, socket, start: socket.take("SANDBOX_CREATED_V2") };
    };
    const a = open("repeat");
    const b = open("repeat");
    expect(a.start.matchId).not.toBe(b.start.matchId);
    expect(a.start.practiceSeed).toBe("repeat");
    expect(a.start.state.players).toEqual(b.start.state.players);
    expect(a.start.state.pendingDecision).toEqual(b.start.state.pendingDecision);
    expect(a.start.state.players).not.toEqual(open("reshuffle").start.state.players);
    b.room.enqueue(command(a.room, 0, "stale", { kind: "FINISH_MULLIGAN" }));
    await b.room.whenIdle();
    expect(b.socket.take("COMMAND_REJECTED_V2").code).toBe("MATCH_MISMATCH");
    const draw = async ({ room, socket }: ReturnType<typeof open>) => {
      room.enqueue(command(room, 0, "keep", { kind: "FINISH_MULLIGAN" }));
      await room.whenIdle();
      const kept = socket.take("COMMAND_ACCEPTED_V2");
      room.enqueue(command(room, kept.revision, "draw", { kind: "ATOMIC", operations: [{ kind: "DRAW", actor: 0, count: 3 }] }));
      await room.whenIdle();
      return socket.take("COMMAND_ACCEPTED_V2").state.players;
    };
    expect(await draw(a)).toEqual(await draw(b));
  });

  it("存点跨过撤销上限和重连，读档可撤销，重复旧请求不会覆盖存点", async () => {
    const { room, socket, initial } = await readySandbox();
    const save = command(room, initial.revision, "pin", { kind: "HISTORY", direction: "save" });
    room.enqueue(save);
    await room.whenIdle();
    const pinned = socket.take("COMMAND_ACCEPTED_V2");
    expect(pinned.stateHash).toBe(initial.stateHash);
    expect(pinned.sandboxHistory).toMatchObject({ undo: 1, redo: 0, checkpointTurn: initial.state.turnNumber });
    let current = initial;
    for (let i = 0; i < 17; i++) {
      room.enqueue(command(room, current.revision, "draw-" + i, { kind: "ATOMIC", operations: [{ kind: "DRAW", actor: 0, count: 1 }] }));
      await room.whenIdle();
      current = socket.take("COMMAND_ACCEPTED_V2");
    }
    room.enqueue(save);
    room.disconnect(socket as unknown as WebSocket);
    const next = new FakeSocket();
    await room.resume(next as unknown as WebSocket, "resume");
    const resumed = next.take("SANDBOX_CREATED_V2");
    expect(resumed.practiceSeed).toBe("sandbox-layout-regression");
    expect(resumed.sandboxHistory.checkpointTurn).toBe(initial.state.turnNumber);
    room.enqueue(command(room, current.revision, "restore", { kind: "HISTORY", direction: "restore" }));
    await room.whenIdle();
    const restored = next.take("SANDBOX_CREATED_V2");
    expect(restored.state.players).toEqual(initial.state.players);
    expect(restored.journal.map((entry: Message) => entry.commandId)).toEqual(["finish"]);
    expect(restored.sandboxHistory.undo).toBe(16);
    expect(restored.revision).toBe(current.revision + 1);
    room.enqueue(command(room, restored.revision, "undo", { kind: "HISTORY", direction: "undo" }));
    await room.whenIdle();
    const back = next.take("SANDBOX_CREATED_V2");
    expect(back.state.players).toEqual(current.state.players);
    room.enqueue(command(room, back.revision, "replace", { kind: "HISTORY", direction: "save" }));
    room.enqueue(command(room, back.revision, "redo", { kind: "HISTORY", direction: "redo" }));
    await room.whenIdle();
    expect(next.take("COMMAND_ACCEPTED_V2").sandboxHistory.redo).toBe(1);
    const redone = next.take("SANDBOX_CREATED_V2");
    expect(redone.state.players).toEqual(initial.state.players);
    room.enqueue(command(room, redone.revision, "retry", { kind: "HISTORY", direction: "restore" }));
    await room.whenIdle();
    expect(next.take("SANDBOX_CREATED_V2").state.players).toEqual(current.state.players);
  });

  it("旧请求默认使用 A，客户端无法在三格之外新建存点", () => {
    const payload = { kind: "HISTORY", direction: "save" };
    expect(SandboxCommandPayloadV2Schema.safeParse(payload).success).toBe(true);
    for (const slot of [-1, 3, 1.5, "1", null]) {
      expect(SandboxCommandPayloadV2Schema.safeParse({ ...payload, slot }).success).toBe(false);
    }
  });

  it("三个存点分别保留牌序与日志，重连后按指定位置读档", async () => {
    const { room, socket, initial } = await readySandbox();
    const saved = [];
    let current = initial;
    for (const slot of [0, 1, 2] as const) {
      saved.push(current);
      room.enqueue(command(room, current.revision, "save-" + slot, { kind: "HISTORY", direction: "save", slot }));
      room.enqueue(command(room, current.revision, "take-" + slot, { kind: "ATOMIC", operations: [{ kind: "DRAW", actor: 0, count: 1 }] }));
      await room.whenIdle();
      const response = socket.take("COMMAND_ACCEPTED_V2");
      expect(response.sandboxHistory.checkpointTurns.filter((value: number | null) => value != null)).toHaveLength(slot + 1);
      current = socket.take("COMMAND_ACCEPTED_V2");
    }
    room.disconnect(socket as unknown as WebSocket);
    const next = new FakeSocket();
    await room.resume(next as unknown as WebSocket, "resume");
    expect(next.take("SANDBOX_CREATED_V2").sandboxHistory.checkpointTurns).toEqual(saved.map(x => x.state.turnNumber));
    for (const slot of [2, 0, 1] as const) {
      room.enqueue(command(room, current.revision, "read-" + slot, { kind: "HISTORY", direction: "restore", slot }));
      await room.whenIdle();
      current = next.take("SANDBOX_CREATED_V2");
      expect(current.state.players).toEqual(saved[slot].state.players);
      expect(current.journal).toHaveLength(slot + 1);
    }
  });

  it("空存点拒绝读档，调度阶段存档可在双方确认后恢复", async () => {
    const { room, socket } = fixture();
    room.enqueue(command(room, 0, "empty", { kind: "HISTORY", direction: "restore" }));
    room.enqueue(command(room, 0, "pin", { kind: "HISTORY", direction: "save" }));
    room.enqueue(command(room, 0, "keep", { kind: "FINISH_MULLIGAN" }));
    await room.whenIdle();
    expect(socket.take("COMMAND_REJECTED_V2").code).toBe("HISTORY_UNAVAILABLE");
    const start = socket.take("COMMAND_ACCEPTED_V2");
    const kept = socket.take("COMMAND_ACCEPTED_V2");
    room.enqueue(command(room, kept.revision, "restore", { kind: "HISTORY", direction: "restore" }));
    await room.whenIdle();
    const restored = socket.take("SANDBOX_CREATED_V2");
    expect(restored.state.pendingDecision).toEqual(start.state.pendingDecision);
    expect(restored.state.players).toEqual(start.state.players);
    expect(restored.journal).toEqual([]);
  });

  it("撤销后重连只恢复当前分支，重做还原原手牌，新操作使旧分支失效", async () => {
    const { room, socket, initial } = await readySandbox();
    const draw = { kind: "ATOMIC", operations: [{ kind: "DRAW", actor: 1, count: 1 }] } as const;
    const first = command(room, initial.revision, "draw-1", { ...draw, operations: [...draw.operations] });
    room.enqueue(first);
    await room.whenIdle();
    const drawn = socket.take("COMMAND_ACCEPTED_V2");
    expect(drawn.sandboxHistory).toMatchObject({ undo: 2, redo: 0 });
    const undo = command(room, drawn.revision, "undo", { kind: "HISTORY", direction: "undo" });
    room.enqueue(undo);
    room.enqueue(undo);
    room.enqueue(command(room, drawn.revision, "stale", { kind: "FINISH_MULLIGAN" }));
    await room.whenIdle();
    const restored = socket.take("SANDBOX_CREATED_V2");
    expect(restored.state.players).toEqual(initial.state.players);
    expect(restored.revision).toBe(drawn.revision + 1);
    expect(restored.journal.map((entry: Message) => entry.commandId)).toEqual(["finish"]);
    expect(socket.take("COMMAND_ACCEPTED_V2").revision).toBe(restored.revision);
    expect(socket.take("COMMAND_REJECTED_V2").code).toBe("REVISION_MISMATCH");
    room.disconnect(socket as unknown as WebSocket);
    const next = new FakeSocket();
    await room.resume(next as unknown as WebSocket, "resume");
    expect(next.take("SANDBOX_CREATED_V2").sandboxHistory).toMatchObject({ undo: 1, redo: 1 });
    room.enqueue(command(room, restored.revision, "redo", { kind: "HISTORY", direction: "redo" }));
    await room.whenIdle();
    const redo = next.take("SANDBOX_CREATED_V2");
    expect(redo.state.players).toEqual(drawn.state.players);
    room.enqueue(command(room, redo.revision, "back", { kind: "HISTORY", direction: "undo" }));
    await room.whenIdle();
    const before = next.take("SANDBOX_CREATED_V2");
    room.enqueue(command(room, before.revision, "branch", { kind: "ATOMIC", operations: [{ kind: "DRAW", actor: 0, count: 1 }] }));
    await room.whenIdle();
    const branched = next.take("COMMAND_ACCEPTED_V2");
    expect(branched.sandboxHistory.redo).toBe(0);
    room.enqueue(command(room, branched.revision, "lost", { kind: "HISTORY", direction: "redo" }));
    await room.whenIdle();
    expect(next.take("COMMAND_REJECTED_V2").code).toBe("HISTORY_UNAVAILABLE");
  });

  it("每间练习房最多保留 16 步，拒绝的操作不占用历史", async () => {
    const { room, socket, initial } = await readySandbox();
    let revision = initial.revision;
    for (let i = 0; i < 18; i++) {
      room.enqueue(command(room, revision, "draw-" + i, { kind: "ATOMIC", operations: [{ kind: "DRAW", actor: 0, count: 1 }] }));
      await room.whenIdle();
      const result = socket.take("COMMAND_ACCEPTED_V2");
      expect(result.sandboxHistory.undo).toBe(Math.min(i + 2, 16));
      revision = result.revision;
    }
    for (let i = 0; i < 16; i++) {
      room.enqueue(command(room, revision, "undo-" + i, { kind: "HISTORY", direction: "undo" }));
      await room.whenIdle();
      const back = socket.take("SANDBOX_CREATED_V2");
      expect(back.sandboxHistory).toMatchObject({ undo: 15 - i, redo: i + 1 });
      revision = back.revision;
    }
    room.enqueue(command(room, revision, "too-far", { kind: "HISTORY", direction: "undo" }));
    await room.whenIdle();
    expect(socket.take("COMMAND_REJECTED_V2").code).toBe("HISTORY_UNAVAILABLE");
  });

  it("重复唯一卡使整批放置失败，重连仍是原视图，纠正后可重试且不重复提交", async () => {
    const { room, socket, initial } = await readySandbox(true);
    const first = { kind: "PLACE_FIELD", cardId: "p0-main-000", destination: "vanguard" } as const;
    room.enqueue(command(room, initial.revision, "unique", {
      kind: "ATOMIC", operations: [first, { kind: "MOVE_TO_BASE", cardId: "p0-main-001", face: "up" }],
    }));
    await room.whenIdle();
    expect(socket.take("COMMAND_REJECTED_V2")).toMatchObject({
      commandId: "unique", requestId: "request-unique", currentRevision: initial.revision,
      stateHash: initial.stateHash, code: "STATE_INVARIANT_VIOLATION", message: expect.stringContaining("唯一"),
    });
    expect(socket.messages).toEqual([]);
    expect(room.disconnect(socket as unknown as WebSocket)).toBe(true);
    const resumed = new FakeSocket();
    await room.resume(resumed as unknown as WebSocket, "resume-after-rejection");
    const recovery = resumed.take("SANDBOX_CREATED_V2");
    expect(recovery).toMatchObject({
      revision: initial.revision, stateHash: initial.stateHash, recovered: true, invariantIssues: [],
      journal: [
        { commandId: "finish", accepted: true },
        { commandId: "unique", accepted: false, revision: initial.revision, code: "STATE_INVARIANT_VIOLATION", events: [] },
      ],
    });
    expect(recovery.state).toEqual(initial.state);
    const corrected = command(room, initial.revision, "unique", { kind: "ATOMIC", operations: [first] });
    room.enqueue(corrected);
    room.enqueue(corrected);
    await room.whenIdle();
    const placed = resumed.take("COMMAND_ACCEPTED_V2");
    expect(placed.revision).toBe(initial.revision + 1);
    expect(placed.state.players[0].field.vanguard[0].instanceId).toBe(first.cardId);
    expect(placed.state.players[0].baseCards).toEqual([]);
    expect(resumed.take("COMMAND_ACCEPTED_V2")).toMatchObject({
      revision: placed.revision, stateHash: placed.stateHash, events: [], trace: [],
    });
    expect(resumed.messages).toEqual([]);
  });

  it("第二步向占用战区放置时回滚第一步，队列中的下一条有效命令沿用原修订", async () => {
    const { room, socket, initial } = await readySandbox();
    const [first, second] = initial.state.players[0].hand;
    room.enqueue(command(room, initial.revision, "occupied", { kind: "ATOMIC", operations: [
      { kind: "PLACE_FIELD", cardId: first.instanceId, destination: "rear" },
      { kind: "PLACE_FIELD", cardId: second.instanceId, destination: "rear" },
    ] }));
    room.enqueue(command(room, initial.revision, "valid", { kind: "ATOMIC", operations: [
      { kind: "PLACE_FIELD", cardId: second.instanceId, destination: "rear" },
    ] }));
    await room.whenIdle();
    expect(socket.messages.map(message => message.type)).toEqual(["COMMAND_REJECTED_V2", "COMMAND_ACCEPTED_V2"]);
    expect(socket.take("COMMAND_REJECTED_V2")).toMatchObject({
      currentRevision: initial.revision, stateHash: initial.stateHash, code: "INVALID_ATOMIC_OPERATION",
      message: expect.stringContaining("PLACE_FIELD"),
    });
    const valid = socket.take("COMMAND_ACCEPTED_V2");
    expect(valid.revision).toBe(initial.revision + 1);
    expect(valid.state.players[0].hand).toContainEqual(first);
    expect(valid.state.players[0].field.rear).toEqual([expect.objectContaining({ instanceId: second.instanceId })]);
  });

  it.each([0, 1])("牌库耗尽时照常终局，余量不足 %i 张也不回滚或继续执行后续原子", async extra => {
    const { room, socket, initial } = await readySandbox();
    const remaining = initial.state.players[0].deckCount - 40;
    room.enqueue(command(room, initial.revision, "deck-empty", { kind: "ATOMIC", operations: [
      { kind: "DISCARD_DECK_TOP", actor: 0, count: 40 },
      { kind: "DISCARD_DECK_TOP", actor: 0, count: remaining + extra },
      { kind: "DRAW", actor: 1, count: 1 },
    ] }));
    await room.whenIdle();
    const accepted = socket.take("COMMAND_ACCEPTED_V2");
    expect(accepted.revision).toBe(initial.revision + 1);
    expect(accepted.state.status).toBe("finished");
    expect(accepted.state.players[0].deckCount).toBe(0);
    expect(accepted.state.players[1].handCount).toBe(initial.state.players[1].handCount);
    expect(accepted.events.at(-1)).toMatchObject({ type: "GAME_WON", winner: 1, reason: "deck_empty" });
    expect(accepted.trace).toHaveLength(2);
    expect(accepted.trace[1]).toMatchObject({ succeeded: extra === 0, gameFinished: true });
  });

  it("最长批次的拒绝消息和恢复日志均符合协议长度限制", async () => {
    const { room, socket, initial } = await readySandbox();
    room.enqueue(command(room, initial.revision, "long", {
      kind: "ATOMIC",
      operations: Array.from({ length: 20 }, (_, index) => ({ kind: "MOVE_TO_DECK_BOTTOM" as const, cardId: `missing-${index}` })),
    }));
    await room.whenIdle();
    const rejected = socket.take("COMMAND_REJECTED_V2");
    expect(rejected).toMatchObject({ code: "INVALID_ATOMIC_OPERATION", stateHash: initial.stateHash });
    expect(rejected.message.length).toBeLessThanOrEqual(500);
    room.disconnect(socket as unknown as WebSocket);
    const resumed = new FakeSocket();
    await room.resume(resumed as unknown as WebSocket, "resume-long");
    const lastEntry = resumed.take("SANDBOX_CREATED_V2").journal.at(-1);
    expect(lastEntry).toMatchObject({ accepted: false, commandId: "long" });
    expect(lastEntry.label.length).toBeLessThanOrEqual(160);
  });

  it("视图异常只拒绝本条命令，重试时用一次练习投影生成双席位视图", async () => {
    const { room, socket, initial } = await readySandbox();
    const projection = vi.mocked(projectSandboxBattleViewV2);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      projection.mockImplementationOnce(() => { throw new Error("projection failed"); });
      const draw = command(room, initial.revision, "draw", { kind: "ATOMIC", operations: [{ kind: "DRAW", actor: 1, count: 1 }] });
      room.enqueue(draw);
      await room.whenIdle();
      expect(socket.take("COMMAND_REJECTED_V2")).toMatchObject({
        commandId: "draw", currentRevision: initial.revision, stateHash: initial.stateHash, code: "SANDBOX_COMMAND_FAILED",
      });
      projection.mockClear();
      room.enqueue(draw);
      await room.whenIdle();
      const accepted = socket.take("COMMAND_ACCEPTED_V2");
      expect(accepted.revision).toBe(initial.revision + 1);
      expect(accepted.state.players[1].handCount).toBe(initial.state.players[1].handCount + 1);
      expect(projection).toHaveBeenCalledTimes(1);
      expect(projection.mock.calls[0][1]).toBe(accepted.stateHash);
      for (const player of accepted.state.players) expect(player.hand).toHaveLength(player.handCount);
      expect(socket.messages).toEqual([]);
    } finally {
      log.mockRestore();
    }
  });
});

describe("V2 权威沙盒战区调整", () => {
  it("确认布局返回可解析消息并推进至攻击机会", async () => {
    const { room, socket } = fixture();
    room.sendCreated("create-layout-test");
    let current = socket.take("SANDBOX_CREATED_V2");
    const send = async (payload: SandboxCommand["payload"], label: string) => {
      const message: SandboxCommand = {
        type: "SANDBOX_COMMAND_V2",
        protocolVersion: PROTOCOL_VERSION_V2,
        requestId: `${label}-request`,
        matchId: current.matchId,
        commandId: `${label}-command`,
        expectedRevision: current.revision,
        payload,
      };
      room.enqueue(message);
      await room.whenIdle();
      current = socket.take("COMMAND_ACCEPTED_V2");
      return current;
    };

    await send({ kind: "FINISH_MULLIGAN" }, "finish-mulligan");
    const first = current.state.activePlayer as PlayerIndex;
    const second: PlayerIndex = first === 0 ? 1 : 0;
    const firstCard = current.state.players[first].hand[0].instanceId as string;
    await send({ kind: "ATOMIC", operations: [{ kind: "PLACE_FIELD", cardId: firstCard, destination: "vanguard" }] }, "place-first");
    await send({ kind: "GAME", actor: first, command: { type: "END_ACTION_PHASE" } }, "end-first-action");
    await send({ kind: "GAME", actor: second, command: { type: "PASS_PRIORITY" } }, "pass-first-priority");
    await send({ kind: "GAME", actor: first, command: { type: "PASS_PRIORITY" } }, "pass-second-priority");

    const secondCard = current.state.players[second].hand[0].instanceId as string;
    await send({ kind: "ATOMIC", operations: [{ kind: "PLACE_FIELD", cardId: secondCard, destination: "vanguard" }] }, "place-second");
    await send({ kind: "GAME", actor: second, command: { type: "END_ACTION_PHASE" } }, "end-second-action");
    expect(current.state.flow.kind).toBe("BATTLE_ADJUST");

    const accepted = await send({
      kind: "GAME",
      actor: second,
      command: {
        type: "SUBMIT_BATTLE_LAYOUT",
        layout: { vanguard: secondCard, flankLeft: null, flankRight: null, rear: null },
      },
    }, "confirm-layout");

    expect(accepted.events).toContainEqual(expect.objectContaining({ type: "BATTLE_LAYOUT_SUBMITTED", actor: second }));
    expect(accepted.state.flow.kind).toBe("BATTLE_ATTACK");
    expect(accepted.state.availableActions).toEqual(["DECLARE_ATTACK", "PASS_ATTACK_OPPORTUNITY"]);
  });
});
