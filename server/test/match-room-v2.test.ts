import { describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import {
  assertReplayEquivalentV2,
  rebuildGameV2,
  type Card,
  type CardDatabase,
  type PlayerIndex,
} from "@hero-rush/game-core";
import {
  PROTOCOL_VERSION_V2,
  ServerMessageV2Schema,
  type GameCommandV2Message,
  type GameCommandEnvelopeV2Message,
  type ServerMessageV2,
} from "@hero-rush/protocol";
import { MatchRoomV2 } from "../src/game/MatchRoomV2.js";
import { GameCoreKernelPortV2 } from "../src/ports/kernelPortV2.js";
import type {
  ConnectionBindingV2,
  ConnectionPortV2,
} from "../src/ports/connectionPortV2.js";
import {
  InMemoryMatchStoreV2,
  type MatchEventRecordV2,
} from "../src/store/matchStoreV2.js";
import type { MatchParticipant } from "../src/types.js";

type MessageV2 = Record<string, any> & { type: string };

class FakeSocket {
  readyState: number = WebSocket.OPEN;
  readonly messages: MessageV2[] = [];

  send(payload: string): void {
    const message = JSON.parse(payload) as MessageV2;
    ServerMessageV2Schema.parse(message);
    this.messages.push(message);
  }

  close(): void {
    this.readyState = WebSocket.CLOSED;
  }

  take(type: string): MessageV2 {
    const index = this.messages.findIndex((message) => message.type === type);
    if (index < 0) throw new Error(`未收到 ${type}`);
    return this.messages.splice(index, 1)[0];
  }
}

class FakeConnectionPort implements ConnectionPortV2 {
  private readonly sockets = new Map<string, FakeSocket>();
  private readonly generations: [number, number] = [0, 0];

  attachSeat(seat: PlayerIndex, socket: FakeSocket): ConnectionBindingV2 {
    const generation = ++this.generations[seat];
    const connectionId = `seat-${seat}-generation-${generation}`;
    this.sockets.set(connectionId, socket);
    return { connectionId, generation };
  }

  attachObserver(connectionId: string, socket: FakeSocket): ConnectionBindingV2 {
    this.sockets.set(connectionId, socket);
    return { connectionId, generation: 1 };
  }

  isOpen(binding: ConnectionBindingV2): boolean {
    return this.sockets.get(binding.connectionId)?.readyState === 1;
  }

  send(binding: ConnectionBindingV2, message: ServerMessageV2): void {
    this.sockets.get(binding.connectionId)?.send(JSON.stringify(message));
  }

  close(binding: ConnectionBindingV2): void {
    this.sockets.get(binding.connectionId)?.close();
  }
}

function makeCard(id: string, cardType: 1 | 2): Card {
  return {
    id,
    card_no: id,
    name: id,
    card_type: cardType,
    card_type_name: cardType === 1 ? "角色卡" : "冲击卡",
    cost: 1,
    cost_name: "1",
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

function fixture(
  store = new InMemoryMatchStoreV2(),
  options: Pick<ConstructorParameters<typeof MatchRoomV2>[0], "kernel" | "disconnectGraceMs" | "onTransactionPhase"> & { id?: string } = {},
) {
  const main0 = Array.from({ length: 50 }, (_, index) => `P0-M-${index}`);
  const rush0 = Array.from({ length: 9 }, (_, index) => `P0-R-${index}`);
  const main1 = Array.from({ length: 50 }, (_, index) => `P1-M-${index}`);
  const rush1 = Array.from({ length: 9 }, (_, index) => `P1-R-${index}`);
  const cards = [
    ...main0.map((id) => makeCard(id, 1)),
    ...rush0.map((id) => makeCard(id, 2)),
    ...main1.map((id) => makeCard(id, 1)),
    ...rush1.map((id) => makeCard(id, 2)),
  ];
  const catalog: CardDatabase = {
    total_cards: cards.length,
    total_variants: cards.length,
    packages: ["TEST"],
    attributes: {},
    rarities: {},
    cards,
    card_groups: Object.fromEntries(cards.map((card) => [card.card_no, [card.id]])),
  };
  const sockets = [new FakeSocket(), new FakeSocket()] as const;
  const connections = new FakeConnectionPort();
  const players: [MatchParticipant, MatchParticipant] = [
    {
      userId: "user-0",
      name: "玩家零",
      deck: main0,
      rushDeck: rush0,
      connection: connections.attachSeat(0, sockets[0]),
    },
    {
      userId: "user-1",
      name: "玩家一",
      deck: main1,
      rushDeck: rush1,
      connection: connections.attachSeat(1, sockets[1]),
    },
  ];
  const room = new MatchRoomV2({
    id: options.id ?? "match-v2-test",
    kernel: options.kernel,
    mode: "private",
    catalog,
    players,
    persistence: store,
    connections,
    seed: "fixed-room-seed",
    cardDataVersion: "test-cards",
    engineVersion: "test-engine",
    disconnectGraceMs: options.disconnectGraceMs,
    onTransactionPhase: options.onTransactionPhase,
  });
  return { room, sockets, store, connections };
}

function command(
  room: MatchRoomV2,
  actor: PlayerIndex,
  commandId: string,
  cardIds: string[],
): GameCommandEnvelopeV2Message {
  return {
    protocolVersion: PROTOCOL_VERSION_V2,
    requestId: `request-${commandId}`,
    matchId: room.id,
    commandId,
    expectedRevision: room.currentRevision,
    command: { type: "SUBMIT_MULLIGAN", cardIds },
  };
}

function actionCommand(
  room: MatchRoomV2,
  commandId: string,
  gameCommand: GameCommandV2Message,
): GameCommandEnvelopeV2Message {
  return {
    protocolVersion: PROTOCOL_VERSION_V2,
    requestId: `request-${commandId}`,
    matchId: room.id,
    commandId,
    expectedRevision: room.currentRevision,
    command: gameCommand,
  };
}

describe("MatchRoomV2 M1 联机纵向切片", () => {
  it("按决策席位累计用时，断线、保存耗时、重复包、接管和结算不会重复计时", async () => {
    vi.useFakeTimers();
    try {
      const { room, sockets, connections, store } = fixture();
      await room.sendInitial();
      const actor = room.snapshot.firstPlayer;
      const other = actor === 0 ? 1 : 0;
      expect(sockets[actor].take("MATCH_FOUND_V2").clock).toEqual({ elapsedMs: [0, 0], running: actor });
      const save = store.appendEvent.bind(store);
      store.appendEvent = entry => { vi.advanceTimersByTime(3000); return save(entry); };
      vi.advanceTimersByTime(1500);
      const cmd = command(room, actor, "clock-first", []);
      room.enqueueCommand(actor, room.players[actor].connection!, cmd);
      await room.whenIdle();
      const a = sockets[actor].take("STATE_UPDATED_V2");
      const b = sockets[other].take("STATE_UPDATED_V2");
      expect(a.clock).toEqual(b.clock);
      expect(a.clock.running).toBe(other);
      expect(a.clock.elapsedMs[actor]).toBe(1500);
      expect(a.clock.elapsedMs[other]).toBe(0);
      vi.advanceTimersByTime(400);
      room.enqueueCommand(actor, room.players[actor].connection!, cmd);
      await room.whenIdle();
      expect(sockets[actor].take("COMMAND_ACCEPTED_V2").clock.elapsedMs[other]).toBe(400);
      room.disconnect(actor, room.players[actor].connection!);
      expect(sockets[other].take("OPPONENT_CONNECTION_V2").clock.running).toBeNull();
      vi.advanceTimersByTime(5000);
      const resumed = new FakeSocket();
      await room.resume(actor, connections.attachSeat(actor, resumed), "clock-resume");
      const clock = resumed.take("RESUME_OK_V2").clock;
      expect(clock.running).toBe(other);
      expect(clock.elapsedMs[other]).toBe(400);
      expect(sockets[other].take("OPPONENT_CONNECTION_V2").clock).toEqual(clock);
      vi.advanceTimersByTime(600);
      const takeover = new FakeSocket();
      await room.resume(other, connections.attachSeat(other, takeover), "clock-takeover");
      expect(takeover.take("RESUME_OK_V2").clock.elapsedMs[other]).toBe(1000);
      vi.advanceTimersByTime(200);
      room.surrender(actor, room.players[actor].connection!);
      await room.whenIdle();
      const final = takeover.take("MATCH_ENDED_V2").clock;
      expect(final.elapsedMs[other]).toBe(1200);
      expect(final.elapsedMs[actor]).toBe(1500);
      expect(final.running).toBeNull();
      expect(room.snapshot).not.toHaveProperty("clock");
      expect(room.journalSnapshot).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("同一轮广播复用命令摘要和同权限观战视图，每个修订重新生成", async () => {
    const kernel = new GameCoreKernelPortV2();
    const { room, sockets, connections } = fixture(undefined, { kernel });
    await room.sendInitial();
    const first = room.snapshot.firstPlayer;
    const viewers = (["referee", "public", "public", "referee"] as const).map((role, i) => {
      const socket = new FakeSocket();
      room.observe(connections.attachObserver("fan-" + i, socket), role, "observe-" + i);
      return { role, socket };
    });
    const hash = vi.spyOn(kernel, "hash");
    const project = vi.spyOn(kernel, "projectObserver");
    for (const seat of [first, first === 0 ? 1 : 0] as const) {
      project.mockClear();
      room.enqueueCommand(seat, room.players[seat].connection!, command(room, seat, "round-" + seat, []));
      await room.whenIdle();
      const [a, b] = sockets.map(socket => socket.take("STATE_UPDATED_V2"));
      expect(a.stateHash).toBe(b.stateHash);
      expect(hash).not.toHaveBeenCalled();
      expect(project).toHaveBeenCalledTimes(2);
      for (const { role, socket } of viewers) {
        const update = socket.take("OBSERVED_STATE_UPDATED_V2");
        expect(update.stateHash).toBe(a.stateHash);
        expect(update.revision).toBe(room.snapshot.revision);
        expect(update.viewpoint).toBe(role);
        expect(update.state.players[0].hand.length > 0).toBe(role === "referee");
        expect(update.state.players[1].hand.length > 0).toBe(role === "referee");
      }
    }
  });

  it("自然终局随最后一条命令写入一次，统计带上最后一次操作，不另发独立终局写入", async () => {
    const kernel = new GameCoreKernelPortV2();
    const { room, store } = fixture(undefined, { kernel });
    const append = vi.spyOn(store, "appendEvent");
    const finalize = vi.spyOn(store, "finalizeMatch");
    await room.sendInitial();
    const actor = room.snapshot.firstPlayer;
    const cardId = room.snapshot.players[actor].hand[0];
    const cardNo = room.snapshot.cards[cardId].cardNo;
    // The room owns the transaction. A terminal result is supplied by the
    // kernel port so this test does not depend on the playable card pool.
    vi.spyOn(kernel, "execute").mockImplementationOnce(state => {
      const final = { ...state, revision: state.revision + 1, status: "finished" as const,
        decision: null, winner: actor, flow: { kind: "FINISHED" as const, actor } };
      return { ok: true, state: final, stateHash: kernel.hash(final),
        events: [{ type: "GAME_WON", winner: actor, reason: "timeline" }] };
    });
    room.enqueueCommand(actor, room.players[actor].connection!, actionCommand(room, "last", {
      type: "ACTIVATE_EFFECT", sourceCardId: cardId, effectId: "finish",
    }));
    await room.whenIdle();
    expect(append).toHaveBeenCalledTimes(1);
    const { terminal, stateHash } = append.mock.calls[0][0];
    expect(terminal?.fact).toMatchObject({ finishReason: "game_rule", winnerSeat: actor, finalStateHash: stateHash,
      acceptedCommandCount: 1, cardUsage: [{ seat: actor, cardNo, action: "effect", count: 1 }] });
    expect(finalize).not.toHaveBeenCalled();
    expect(store.facts.get(room.id)).toEqual(terminal?.fact);
    expect(room.isEnded).toBe(true);
  });

  it("同一部署只向本席与裁判发送盖卡编号，对手与公开观众只见行动和抽卡数", async () => {
    const { room, sockets, store, connections } = fixture();
    await room.sendInitial();
    const actor = room.snapshot.firstPlayer;
    const other = actor === 0 ? 1 : 0;
    for (const seat of [actor, other] as const) {
      room.enqueueCommand(seat, room.players[seat].connection!, command(room, seat, "setup-" + seat, []));
      await room.whenIdle();
      for (const socket of sockets) socket.take("STATE_UPDATED_V2");
    }
    const spectator = new FakeSocket(), referee = new FakeSocket();
    room.observe(connections.attachObserver("public", spectator), "public", "watch");
    room.observe(connections.attachObserver("ref", referee), "referee", "judge");
    const cardId = room.snapshot.players[actor].hand[0];
    room.enqueueCommand(actor, room.players[actor].connection!, actionCommand(room, "deploy", { type: "DEPLOY_BASE", cardId }));
    await room.whenIdle();
    const publicEvent = { type: "BASE_DEPLOYED", actor, drawnCount: 1 };
    for (const message of [sockets[other].take("STATE_UPDATED_V2"), spectator.take("OBSERVED_STATE_UPDATED_V2")]) {
      expect(message.events).toEqual([publicEvent]);
      expect(JSON.stringify(message)).not.toContain(cardId);
    }
    for (const message of [sockets[actor].take("STATE_UPDATED_V2"), referee.take("OBSERVED_STATE_UPDATED_V2")]) {
      expect(message.events).toEqual([{ ...publicEvent, cardId }]);
    }
    expect(store.events.get(room.id)?.at(-1)?.events).toEqual([{ ...publicEvent, cardId }]);
    await room.prepareForShutdown();
  });

  it("公开与裁判观战由服务端投影，并在命令后收到只读更新", async () => {
    const { room, sockets, connections } = fixture();
    await room.sendInitial();
    const found = [sockets[0].take("MATCH_FOUND_V2"), sockets[1].take("MATCH_FOUND_V2")] as const;
    const publicSocket = new FakeSocket();
    const refereeSocket = new FakeSocket();
    room.observe(connections.attachObserver("observer-public", publicSocket), "public", "observe-public");
    room.observe(connections.attachObserver("observer-referee", refereeSocket), "referee", "observe-referee");

    const publicInitial = publicSocket.take("OBSERVE_OK_V2");
    const refereeInitial = refereeSocket.take("OBSERVE_OK_V2");
    expect(publicInitial.state.players[0].hand).toEqual([]);
    expect(publicInitial.state.players[1].hand).toEqual([]);
    expect(publicInitial.state.pendingDecision).toBeNull();
    expect(refereeInitial.state.players[0].hand).toHaveLength(6);
    expect(refereeInitial.state.players[1].hand).toHaveLength(6);

    const actor = found[0].state.firstPlayer as PlayerIndex;
    const selected = found[actor].state.players[actor].hand.slice(0, 1).map((item: any) => item.instanceId);
    room.enqueueCommand(actor, room.players[actor].connection!, command(room, actor, "observer-mulligan", selected));
    await room.whenIdle();
    const publicUpdate = publicSocket.take("OBSERVED_STATE_UPDATED_V2");
    const refereeUpdate = refereeSocket.take("OBSERVED_STATE_UPDATED_V2");
    expect(publicUpdate.state.players[0].hand).toEqual([]);
    expect(publicUpdate.state.players[1].hand).toEqual([]);
    expect(publicUpdate.state.availableActions).toEqual([]);
    expect(refereeUpdate.state.players[actor].hand.length).toBeGreaterThan(0);
    expect(JSON.stringify(publicUpdate)).not.toContain(selected[0]);
  });

  it("按座位下发私有初始视图，并保存可重放的创建记录", async () => {
    const { room, sockets, store } = fixture();
    await room.sendInitial();
    const found0 = sockets[0].take("MATCH_FOUND_V2");
    const found1 = sockets[1].take("MATCH_FOUND_V2");

    expect(found0.stateHash).toBe(found1.stateHash);
    expect(found0.revision).toBe(0);
    expect(found0.state.players[0].hand).toHaveLength(6);
    expect(found0.state.players[1].hand).toEqual([]);
    expect(found1.state.players[1].hand).toHaveLength(6);
    expect(found1.state.players[0].hand).toEqual([]);
    expect(found0.state.pendingDecision === null).toBe(room.snapshot.firstPlayer !== 0);
    expect(found1.state.pendingDecision === null).toBe(room.snapshot.firstPlayer !== 1);
    expect(store.matches.get(room.id)?.initialState).toEqual(room.snapshot);
  });

  it("串行执行双方调度、持久化 journal、支持幂等重试和断线恢复", async () => {
    const { room, sockets, store, connections } = fixture();
    await room.sendInitial();
    sockets[0].take("MATCH_FOUND_V2");
    sockets[1].take("MATCH_FOUND_V2");
    const firstActor = room.snapshot.firstPlayer;
    const secondActor: PlayerIndex = firstActor === 0 ? 1 : 0;
    const selected = room.snapshot.players[firstActor].hand.slice(0, 2);
    const firstCommand = command(room, firstActor, "mulligan-first", selected);

    room.enqueueCommand(firstActor, room.players[firstActor].connection!, firstCommand);
    await room.whenIdle();
    const updated0 = sockets[0].take("STATE_UPDATED_V2");
    const updated1 = sockets[1].take("STATE_UPDATED_V2");
    expect(updated0.revision).toBe(1);
    expect(updated1.revision).toBe(1);
    expect(store.events.get(room.id)).toHaveLength(1);
    expect(room.journalSnapshot).toHaveLength(1);
    const secondView = secondActor === 0 ? updated0.state : updated1.state;
    expect(secondView.pendingDecision.actor).toBe(secondActor);

    const resumedSocket = new FakeSocket();
    await room.resume(secondActor, connections.attachSeat(secondActor, resumedSocket), "resume-request");
    const resumed = resumedSocket.take("RESUME_OK_V2");
    expect(resumed.revision).toBe(1);
    expect(resumed.state.pendingDecision.actor).toBe(secondActor);
    expect(resumed.state.players[secondActor].hand).toHaveLength(6);
    expect(resumed.state.players[firstActor].hand).toEqual([]);

    room.enqueueCommand(firstActor, room.players[firstActor].connection!, firstCommand);
    await room.whenIdle();
    const duplicate = sockets[firstActor].take("COMMAND_ACCEPTED_V2");
    expect(duplicate.commandId).toBe("mulligan-first");
    expect(duplicate.revision).toBe(1);
    expect(store.events.get(room.id)).toHaveLength(1);

    const secondCommand = command(room, secondActor, "mulligan-second", []);
    room.enqueueCommand(secondActor, room.players[secondActor].connection!, secondCommand);
    await room.whenIdle();
    expect(room.snapshot.status).toBe("playing");
    expect(room.snapshot.flow).toEqual({ kind: "ACTION", actor: firstActor });
    expect(room.snapshot.revision).toBe(3);
    expect(store.events.get(room.id)).toHaveLength(2);
    expect(store.events.get(room.id)?.[1].events).toEqual([
      { type: "MULLIGAN_SUBMITTED", actor: secondActor, replacedCount: 0 },
      { type: "TURN_CARDS_DRAWN", actor: firstActor, count: 2 },
    ]);

    const rebuilt = rebuildGameV2(room.replayInput, room.journalSnapshot);
    assertReplayEquivalentV2(room.snapshot, rebuilt);
    expect(rebuilt).toEqual(room.snapshot);
  });

  it("拒绝非决策玩家，且非法命令不写 journal、不推进 revision", async () => {
    const { room, sockets, store } = fixture();
    await room.sendInitial();
    sockets[0].take("MATCH_FOUND_V2");
    sockets[1].take("MATCH_FOUND_V2");
    const wrongActor: PlayerIndex = room.snapshot.firstPlayer === 0 ? 1 : 0;

    room.enqueueCommand(wrongActor, room.players[wrongActor].connection!, command(room, wrongActor, "wrong-actor", []));
    await room.whenIdle();
    const rejected = sockets[wrongActor].take("COMMAND_REJECTED_V2");
    expect(rejected.code).toBe("NOT_DECISION_ACTOR");
    expect(rejected.currentRevision).toBe(0);
    expect(room.currentRevision).toBe(0);
    expect(store.events.get(room.id)).toEqual([]);
  });

  it("联机执行基地部署、首回合号召和结束行动，并保持 journal 可重放", async () => {
    const { room, sockets, store } = fixture();
    await room.sendInitial();
    sockets[0].take("MATCH_FOUND_V2");
    sockets[1].take("MATCH_FOUND_V2");
    const actor = room.snapshot.firstPlayer;
    const other: PlayerIndex = actor === 0 ? 1 : 0;

    room.enqueueCommand(actor, room.players[actor].connection!, command(room, actor, "m2-mulligan-first", []));
    await room.whenIdle();
    sockets[0].take("STATE_UPDATED_V2");
    sockets[1].take("STATE_UPDATED_V2");
    room.enqueueCommand(other, room.players[other].connection!, command(room, other, "m2-mulligan-second", []));
    await room.whenIdle();
    sockets[0].take("STATE_UPDATED_V2");
    sockets[1].take("STATE_UPDATED_V2");
    expect(room.snapshot.flow.kind).toBe("ACTION");

    const deployId = room.snapshot.players[actor].hand[0];
    room.enqueueCommand(actor, room.players[actor].connection!, actionCommand(room, "m2-deploy", { type: "DEPLOY_BASE", cardId: deployId }));
    await room.whenIdle();
    sockets[0].take("STATE_UPDATED_V2");
    sockets[1].take("STATE_UPDATED_V2");
    expect(room.snapshot.players[actor].baseCovered).toContain(deployId);

    const summonId = room.snapshot.players[actor].hand[0];
    room.enqueueCommand(actor, room.players[actor].connection!, actionCommand(room, "m2-summon", {
      type: "SUMMON_CHARACTER",
      cardId: summonId,
      destination: "vanguard",
    }));
    await room.whenIdle();
    sockets[0].take("STATE_UPDATED_V2");
    sockets[1].take("STATE_UPDATED_V2");
    expect(room.snapshot.players[actor].field.vanguard).toEqual([summonId]);

    room.enqueueCommand(actor, room.players[actor].connection!, actionCommand(room, "m2-end-action", { type: "END_ACTION_PHASE" }));
    await room.whenIdle();
    expect(sockets[0].take("STATE_UPDATED_V2").clock.running).toBe(other);
    expect(sockets[1].take("STATE_UPDATED_V2").clock.running).toBe(other);
    expect(room.snapshot.flow).toEqual({ kind: "TURN_RESPONSE", actor, priority: other });
    expect(store.events.get(room.id)).toHaveLength(5);

    const rebuilt = rebuildGameV2(room.replayInput, room.journalSnapshot);
    assertReplayEquivalentV2(room.snapshot, rebuilt);
    expect(rebuilt).toEqual(room.snapshot);
  });

  it("联机完成首回合跳过战斗、次回合攻击判定，并可从完整 journal 重放", async () => {
    const { room, sockets, store, connections } = fixture();
    await room.sendInitial();
    sockets[0].take("MATCH_FOUND_V2");
    sockets[1].take("MATCH_FOUND_V2");
    const first = room.snapshot.firstPlayer;
    const second: PlayerIndex = first === 0 ? 1 : 0;
    const activeSockets: [FakeSocket, FakeSocket] = [sockets[0], sockets[1]];
    const send = async (actor: PlayerIndex, id: string, gameCommand: GameCommandV2Message) => {
      room.enqueueCommand(actor, room.players[actor].connection!, actionCommand(room, id, gameCommand));
      await room.whenIdle();
      activeSockets[0].take("STATE_UPDATED_V2");
      activeSockets[1].take("STATE_UPDATED_V2");
    };

    await send(first, "m3-mulligan-first", { type: "SUBMIT_MULLIGAN", cardIds: [] });
    await send(second, "m3-mulligan-second", { type: "SUBMIT_MULLIGAN", cardIds: [] });
    const firstCharacter = room.snapshot.players[first].hand[0];
    await send(first, "m3-first-summon", { type: "SUMMON_CHARACTER", cardId: firstCharacter, destination: "vanguard" });
    await send(first, "m3-first-end-action", { type: "END_ACTION_PHASE" });
    expect(room.snapshot.flow).toEqual({ kind: "TURN_RESPONSE", actor: first, priority: second });
    await send(second, "m3-first-response-pass-1", { type: "PASS_PRIORITY" });
    await send(first, "m3-first-response-pass-2", { type: "PASS_PRIORITY" });
    expect(room.snapshot.flow).toEqual({ kind: "ACTION", actor: second });

    const secondCharacter = room.snapshot.players[second].hand[0];
    await send(second, "m3-second-summon", { type: "SUMMON_CHARACTER", cardId: secondCharacter, destination: "vanguard" });
    await send(second, "m3-second-end-action", { type: "END_ACTION_PHASE" });
    expect(room.snapshot.flow.kind).toBe("BATTLE_ADJUST");
    const adjustSocket = new FakeSocket();
    await room.resume(second, connections.attachSeat(second, adjustSocket), "m3-adjust-resume");
    const adjustResume = adjustSocket.take("RESUME_OK_V2");
    expect(adjustResume.state.flow.kind).toBe("BATTLE_ADJUST");
    expect(adjustResume.state.availableActions).toEqual(["SUBMIT_BATTLE_LAYOUT"]);
    activeSockets[second] = adjustSocket;
    await send(second, "m3-layout", {
      type: "SUBMIT_BATTLE_LAYOUT",
      layout: { vanguard: secondCharacter, flankLeft: null, flankRight: null, rear: null },
      flankOrder: ["flankLeft", "flankRight"],
    });
    expect(room.snapshot.flow.kind).toBe("BATTLE_ATTACK");
    const attackSocket = new FakeSocket();
    await room.resume(second, connections.attachSeat(second, attackSocket), "m3-attack-resume");
    const attackResume = attackSocket.take("RESUME_OK_V2");
    expect(attackResume.state.flow.kind).toBe("BATTLE_ATTACK");
    expect(attackResume.state.availableActions).toEqual(["DECLARE_ATTACK", "PASS_ATTACK_OPPORTUNITY"]);
    activeSockets[second] = attackSocket;
    await send(second, "m3-declare", {
      type: "DECLARE_ATTACK",
      attackerId: secondCharacter,
      target: { kind: "character", cardId: firstCharacter },
    });
    const resumedSocket = new FakeSocket();
    await room.resume(first, connections.attachSeat(first, resumedSocket), "m3-mid-battle-resume");
    const resumed = resumedSocket.take("RESUME_OK_V2");
    expect(resumed.state.flow.kind).toBe("BATTLE_RESPONSE");
    expect(resumed.state.battle.attackerId).toBe(secondCharacter);
    expect(resumed.state.battle.target).toEqual({ kind: "character", cardId: firstCharacter });
    expect(resumed.state.battle.priorityPlayer).toBe(first);
    expect(resumed.state.battle.responseSummoned).toEqual([false, false]);
    expect(resumed.state.availableActions).toEqual([
      "SUMMON_CHARACTER",
      "ACTIVATE_KEYWORD",
      "ACTIVATE_EFFECT",
      "PASS_PRIORITY",
    ]);
    activeSockets[first] = resumedSocket;
    await send(first, "m3-battle-pass-1", { type: "PASS_PRIORITY" });
    await send(second, "m3-battle-pass-2", { type: "PASS_PRIORITY" });
    expect(room.snapshot.players[first].retreat).toContain(firstCharacter);
    expect(room.snapshot.players[second].retreat).toContain(secondCharacter);
    expect(room.snapshot.flow.kind).toBe("TURN_RESPONSE");
    const turnResponseSocket = new FakeSocket();
    await room.resume(first, connections.attachSeat(first, turnResponseSocket), "m3-turn-response-resume");
    const turnResponseResume = turnResponseSocket.take("RESUME_OK_V2");
    expect(turnResponseResume.state.flow.kind).toBe("TURN_RESPONSE");
    expect(turnResponseResume.state.availableActions).toEqual(["SUMMON_CHARACTER", "ACTIVATE_EFFECT", "PASS_PRIORITY"]);
    expect(turnResponseResume.state.players[second].hand).toEqual([]);
    activeSockets[first] = turnResponseSocket;
    expect(store.events.get(room.id)).toHaveLength(12);

    const rebuilt = rebuildGameV2(room.replayInput, room.journalSnapshot);
    assertReplayEquivalentV2(room.snapshot, rebuilt);
    expect(rebuilt).toEqual(room.snapshot);
  });

  it("journal 写入结果不确定时不提交内存状态，并安全冻结房间", async () => {
    class FailingStore extends InMemoryMatchStoreV2 {
      override async appendEvent(_record: MatchEventRecordV2): ReturnType<InMemoryMatchStoreV2["appendEvent"]> {
        throw new Error("storage offline");
      }
    }
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { room, sockets } = fixture(new FailingStore());
    await room.sendInitial();
    sockets[0].take("MATCH_FOUND_V2");
    sockets[1].take("MATCH_FOUND_V2");
    const actor = room.snapshot.firstPlayer;
    const before = room.snapshot;

    room.enqueueCommand(actor, room.players[actor].connection!, command(room, actor, "persist-failure", []));
    await room.whenIdle();
    const rejected = sockets[actor].take("COMMAND_REJECTED_V2");
    expect(rejected.code).toBe("PERSISTENCE_FAILED");
    expect(room.snapshot).toEqual(before);
    expect(room.currentRevision).toBe(0);
    expect(room.journalSnapshot).toEqual([]);
    expect(room.isFrozen).toBe(true);
    room.enqueueCommand(actor, room.players[actor].connection!, command(room, actor, "after-freeze", []));
    await room.whenIdle();
    expect(sockets[actor].take("COMMAND_REJECTED_V2").code).toBe("MATCH_FROZEN");
    expect(room.currentRevision).toBe(0);
    errorLog.mockRestore();
  });

  it.each(["actor", "command", "events", "revision"])("持久化回执哈希相同但 %s 不符时冻结，禁止提交和广播", async mismatch => {
    class WrongReceipt extends InMemoryMatchStoreV2 {
      override async appendEvent(record: MatchEventRecordV2): ReturnType<InMemoryMatchStoreV2["appendEvent"]> {
        const outcome = await super.appendEvent(record);
        const result = outcome.result;
        if (mismatch === "actor") result.actorUserId = "other-user";
        if (mismatch === "command") result.command = { type: "END_ACTION_PHASE" };
        if (mismatch === "events") result.events = [];
        if (mismatch === "revision") result.revision += 1;
        return { kind: "duplicate", result };
      }
    }
    const { room, sockets } = fixture(new WrongReceipt());
    await room.sendInitial();
    const actor = room.snapshot.firstPlayer;
    room.enqueueCommand(actor, room.players[actor].connection!, command(room, actor, "wrong-ack", []));
    await room.whenIdle();
    expect(room.isFrozen).toBe(true);
    expect(room.currentRevision).toBe(0);
    expect(room.journalSnapshot).toEqual([]);
    expect(sockets[actor].take("COMMAND_REJECTED_V2")).toMatchObject({ code: "PERSISTENCE_CONFLICT" });
    const other = sockets[actor === 0 ? 1 : 0].take("ERROR_V2");
    expect(other).toMatchObject({ code: "PERSISTENCE_FAILED", clock: { running: null }, matchId: room.id });
    expect(other.message).not.toContain("命令");
    expect(sockets.flatMap(socket => socket.messages.map(message => message.type))).toEqual(["MATCH_FOUND_V2", "MATCH_FOUND_V2"]);
  });

  it("拒绝记录回执的命令号不符时不向当前玩家返回其他命令的结果", async () => {
    class WrongRejection extends InMemoryMatchStoreV2 {
      override async recordRejectedCommand(record: Parameters<InMemoryMatchStoreV2["recordRejectedCommand"]>[0]) {
        const outcome = await super.recordRejectedCommand(record);
        outcome.result.commandId = "other-command";
        outcome.result.message = "other-player-result";
        return outcome;
      }
    }
    const { room, sockets } = fixture(new WrongRejection());
    const actor = room.snapshot.firstPlayer === 0 ? 1 : 0;
    room.enqueueCommand(actor, room.players[actor].connection!, command(room, actor, "wrong-reject", []));
    await room.whenIdle();
    const rejected = sockets[actor].take("COMMAND_REJECTED_V2");
    expect(rejected).toMatchObject({ commandId: "wrong-reject", code: "PERSISTENCE_CONFLICT" });
    expect(rejected.message).not.toContain("other-player-result");
    expect(room.isFrozen).toBe(true);
    room.surrender(actor, room.players[actor].connection!);
    await room.whenIdle();
    expect(room.isEnded).toBe(false);
  });

  it("投降终局已保存但回执丢失时，以同一份终局事实重试且只广播一次", async () => {
    const { room, store, sockets } = fixture();
    await room.sendInitial();
    const save = store.finalizeMatch.bind(store);
    const commit = vi.spyOn(store, "finalizeMatch").mockImplementationOnce(async record => {
      await save(record);
      throw new Error("ack lost");
    });
    room.surrender(0, room.players[0].connection!);
    await room.whenIdle();
    expect(commit).toHaveBeenCalledTimes(2);
    expect(commit.mock.calls[1][0]).toEqual(commit.mock.calls[0][0]);
    expect(room.isEnded).toBe(true);
    expect(store.outbox.size).toBe(1);
    for (const socket of sockets) {
      expect(socket.messages.filter(message => message.type === "MATCH_ENDED_V2")).toMatchObject([{ winner: 1, reason: "surrender" }]);
    }
  });

  it("终局持久化连续失败时冻结，后续命令和投降不会继续修改结果", async () => {
    const { room, store, sockets } = fixture();
    await room.sendInitial();
    const commit = vi.spyOn(store, "finalizeMatch").mockRejectedValue(new Error("offline"));
    room.surrender(1, room.players[1].connection!);
    await room.whenIdle();
    expect(room.isFrozen).toBe(true);
    expect(room.isEnded).toBe(false);
    for (const socket of sockets) {
      expect(socket.take("ERROR_V2")).toMatchObject({ code: "PERSISTENCE_FAILED", clock: { running: null } });
      expect(socket.messages.some(message => message.type === "MATCH_ENDED_V2")).toBe(false);
    }
    const actor = room.snapshot.firstPlayer;
    room.enqueueCommand(actor, room.players[actor].connection!, command(room, actor, "late", []));
    room.surrender(0, room.players[0].connection!);
    await room.whenIdle();
    expect(sockets[actor].take("COMMAND_REJECTED_V2")).toMatchObject({ code: "MATCH_FROZEN" });
    expect(commit).toHaveBeenCalledTimes(2);
    expect(room.currentRevision).toBe(0);
    expect(store.outbox.size).toBe(0);
  });

  it("拒绝结果写入失败时同样冻结房间", async () => {
    class RejectionFailingStore extends InMemoryMatchStoreV2 {
      override async recordRejectedCommand(
        _record: Parameters<InMemoryMatchStoreV2["recordRejectedCommand"]>[0],
      ): ReturnType<InMemoryMatchStoreV2["recordRejectedCommand"]> {
        throw new Error("result storage offline");
      }
    }
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { room, sockets } = fixture(new RejectionFailingStore());
    const wrongActor: PlayerIndex = room.snapshot.firstPlayer === 0 ? 1 : 0;
    room.enqueueCommand(
      wrongActor,
      room.players[wrongActor].connection!,
      command(room, wrongActor, "rejected-persistence-failure", []),
    );
    await room.whenIdle();
    expect(sockets[wrongActor].take("COMMAND_REJECTED_V2").code).toBe("PERSISTENCE_FAILED");
    expect(room.isFrozen).toBe(true);
    expect(room.currentRevision).toBe(0);
    errorLog.mockRestore();
  });

  it("固定房间事务顺序：串行、连接代际、幂等、revision、内核、持久化、提交、投影、广播", async () => {
    const phases: string[] = [];
    const { room, sockets } = fixture(new InMemoryMatchStoreV2(), {
      onTransactionPhase: (phase) => phases.push(phase),
    });
    await room.sendInitial();
    sockets[0].take("MATCH_FOUND_V2");
    sockets[1].take("MATCH_FOUND_V2");
    const actor = room.snapshot.firstPlayer;

    room.enqueueCommand(
      actor,
      room.players[actor].connection!,
      command(room, actor, "ordered-command", []),
    );
    await room.whenIdle();

    expect(phases).toEqual([
      "serial",
      "connection",
      "dedupe",
      "revision",
      "kernel",
      "persistence",
      "commit",
      "projection",
      "broadcast",
    ]);
  });

  it("接管后拒绝旧连接迟到命令，并忽略旧连接迟到断开", async () => {
    const { room, sockets, connections, store } = fixture();
    await room.sendInitial();
    sockets[0].take("MATCH_FOUND_V2");
    sockets[1].take("MATCH_FOUND_V2");
    const actor = room.snapshot.firstPlayer;
    const oldConnection = room.players[actor].connection!;
    const replacement = new FakeSocket();
    const activeConnection = connections.attachSeat(actor, replacement);
    await room.resume(actor, activeConnection, "takeover");
    replacement.take("RESUME_OK_V2");

    room.enqueueCommand(actor, oldConnection, command(room, actor, "late-old-command", []));
    await room.whenIdle();
    expect(room.currentRevision).toBe(0);
    expect(store.events.get(room.id)).toEqual([]);

    room.disconnect(actor, oldConnection);
    room.surrender(actor, oldConnection);
    room.enqueueCommand(actor, activeConnection, command(room, actor, "active-command", []));
    await room.whenIdle();
    expect(room.currentRevision).toBe(1);
    expect(store.events.get(room.id)).toHaveLength(1);
    expect(room.isEnded).toBe(false);
  });

  it("对手重连不重置已断线席位的宽限截止时间", async () => {
    vi.useFakeTimers();
    try {
      const { room, sockets, connections, store } = fixture(undefined, { disconnectGraceMs: 1000 });
      await room.sendInitial();
      room.disconnect(0, room.players[0].connection!);
      const deadline = sockets[1].take("OPPONENT_CONNECTION_V2").graceDeadline;
      vi.advanceTimersByTime(800);
      const resumed = new FakeSocket();
      await room.resume(1, connections.attachSeat(1, resumed), "resume-opponent");
      expect(resumed.take("OPPONENT_CONNECTION_V2")).toMatchObject({ connected: false, graceDeadline: deadline, graceRemainingMs: 200 });
      vi.advanceTimersByTime(200);
      await room.whenIdle();
      expect(store.finished.get(room.id)).toMatchObject({ reason: "disconnect_timeout", winnerSeat: 1 });
      expect(resumed.take("MATCH_ENDED_V2").winner).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("重连先入队，随后到期的断线计时不会在恢复成功后判负", async () => {
    vi.useFakeTimers();
    try {
      const { room, connections, store } = fixture(undefined, { disconnectGraceMs: 1000 });
      await room.sendInitial();
      room.disconnect(0, room.players[0].connection!);
      vi.advanceTimersByTime(999);
      const resumed = new FakeSocket();
      const pending = room.resume(0, connections.attachSeat(0, resumed), "just-in-time");
      vi.advanceTimersByTime(1);
      await pending;
      await room.whenIdle();
      expect(resumed.take("RESUME_OK_V2").seat).toBe(0);
      expect(room.isEnded).toBe(false);
      expect(store.finished.has(room.id)).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("排队中的接管连接已关闭时保留原在线席位，原席位仍可操作", async () => {
    const { room, sockets, connections } = fixture();
    await room.sendInitial();
    const actor = room.snapshot.firstPlayer;
    const original = room.players[actor].connection!;
    const incoming = new FakeSocket();
    const candidate = connections.attachSeat(actor, incoming);
    const pending = room.resume(actor, candidate, "cancelled-takeover");
    incoming.close();
    room.disconnect(actor, candidate);
    await pending;
    expect(room.players[actor].connection).toEqual(original);
    expect(sockets[actor].readyState).toBe(WebSocket.OPEN);
    room.enqueueCommand(actor, original, command(room, actor, "still-playing", []));
    await room.whenIdle();
    expect(room.currentRevision).toBe(1);
  });

  it("投降先入队时，随后排队的重连不能取代已结束的席位", async () => {
    const { room, connections } = fixture();
    await room.sendInitial();
    const original = room.players[0].connection!;
    room.surrender(0, original);
    const incoming = new FakeSocket();
    await room.resume(0, connections.attachSeat(0, incoming), "already-ended");
    expect(room.isEnded).toBe(true);
    expect(incoming.messages).toMatchObject([{ type: "ERROR_V2", code: "RESUME_DENIED", requestId: "already-ended" }]);
    expect(room.players[0].connection).toEqual(original);
  });

  it("同一房间严格串行，不同房间可并行等待持久化", async () => {
    class BlockingStore extends InMemoryMatchStoreV2 {
      readonly entered: MatchEventRecordV2[] = [];
      readonly releases: Array<() => void> = [];

      override async appendEvent(record: MatchEventRecordV2): ReturnType<InMemoryMatchStoreV2["appendEvent"]> {
        this.entered.push(record);
        await new Promise<void>((resolve) => this.releases.push(resolve));
        return super.appendEvent(record);
      }
    }

    const store = new BlockingStore();
    const first = fixture(store, { id: "parallel-room-a" });
    const second = fixture(store, { id: "parallel-room-b" });
    await Promise.all([first.room.sendInitial(), second.room.sendInitial()]);
    for (const socket of [...first.sockets, ...second.sockets]) socket.take("MATCH_FOUND_V2");

    const firstActorA = first.room.snapshot.firstPlayer;
    const secondActorA: PlayerIndex = firstActorA === 0 ? 1 : 0;
    const firstActorB = second.room.snapshot.firstPlayer;
    const commandA2 = command(first.room, secondActorA, "room-a-second", []);
    commandA2.expectedRevision = 1;

    first.room.enqueueCommand(
      firstActorA,
      first.room.players[firstActorA].connection!,
      command(first.room, firstActorA, "room-a-first", []),
    );
    first.room.enqueueCommand(secondActorA, first.room.players[secondActorA].connection!, commandA2);
    second.room.enqueueCommand(
      firstActorB,
      second.room.players[firstActorB].connection!,
      command(second.room, firstActorB, "room-b-first", []),
    );

    await vi.waitFor(() => expect(store.entered).toHaveLength(2));
    expect(new Set(store.entered.map((record) => record.matchId))).toEqual(
      new Set(["parallel-room-a", "parallel-room-b"]),
    );

    const roomAReleaseIndex = store.entered.findIndex((record) => record.matchId === "parallel-room-a");
    store.releases[roomAReleaseIndex]();
    await vi.waitFor(() => expect(store.entered).toHaveLength(3));
    expect(store.entered[2].matchId).toBe("parallel-room-a");
    for (const release of store.releases) release();
    await Promise.all([first.room.whenIdle(), second.room.whenIdle()]);
  });
});
