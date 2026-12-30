import { performance } from "node:perf_hooks";
import { describe, expect, it, vi } from "vitest";
import type { Card, CardDatabase, PlayerIndex } from "@hero-rush/game-core";
import { PROTOCOL_VERSION_V2, type GameCommandEnvelopeV2Message, type ServerMessageV2 } from "@hero-rush/protocol";
import type { GameCommandV2Message } from "@hero-rush/protocol";
import { MatchRoomV2 } from "../src/game/MatchRoomV2.js";
import type { ConnectionBindingV2, ConnectionPortV2 } from "../src/ports/connectionPortV2.js";
import { GameCoreKernelPortV2 } from "../src/ports/kernelPortV2.js";
import { MatchCoordinatorV2 } from "../src/matchmaking/MatchCoordinatorV2.js";
import type { MatchParticipant } from "../src/types.js";
import { recoverMatchV2 } from "../src/recovery/recoverMatchV2.js";
import {
  MATCH_RECOVERY_CONTRACT_V2,
  MatchRecoveryErrorV2,
} from "../src/recovery/recoveryContractV2.js";
import { InMemoryMatchStoreV2 } from "../src/store/matchStoreV2.js";

class MemoryConnectionPort implements ConnectionPortV2 {
  readonly messages = new Map<string, ServerMessageV2[]>();

  isOpen(): boolean {
    return true;
  }

  send(binding: ConnectionBindingV2, message: ServerMessageV2): void {
    const messages = this.messages.get(binding.connectionId) ?? [];
    messages.push(message);
    this.messages.set(binding.connectionId, messages);
  }

  close(): void {}
}

function card(id: string, type: 1 | 2): Card {
  return {
    id,
    card_no: id,
    name: id,
    card_type: type,
    card_type_name: type === 1 ? "角色卡" : "冲击卡",
    cost: 1,
    cost_name: "1",
    attribute: 1,
    attribute_name: "测试",
    attribute_color: "#000000",
    pp_value: type === 1 ? 1000 : null,
    dp_value: type === 1 ? 1000 : null,
    power: type === 1 ? "1000" : null,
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

function fixture(engineVersion?: string) {
  const main0 = Array.from({ length: 50 }, (_, index) => `P0-M-${index}`);
  const main1 = Array.from({ length: 50 }, (_, index) => `P1-M-${index}`);
  const rush0 = Array.from({ length: 9 }, (_, index) => `P0-R-${index}`);
  const rush1 = Array.from({ length: 9 }, (_, index) => `P1-R-${index}`);
  const cards = [
    ...main0.map((id) => card(id, 1)),
    ...main1.map((id) => card(id, 1)),
    ...rush0.map((id) => card(id, 2)),
    ...rush1.map((id) => card(id, 2)),
  ];
  const catalog: CardDatabase = {
    total_cards: cards.length,
    total_variants: cards.length,
    packages: ["TEST"],
    attributes: {},
    rarities: {},
    cards,
    card_groups: Object.fromEntries(cards.map((item) => [item.card_no, [item.id]])),
  };
  const connections = new MemoryConnectionPort();
  const players: [MatchParticipant, MatchParticipant] = [
    { userId: "user-0", name: "P0", deck: main0, rushDeck: rush0, connection: { connectionId: "p0", generation: 1 } },
    { userId: "user-1", name: "P1", deck: main1, rushDeck: rush1, connection: { connectionId: "p1", generation: 1 } },
  ];
  const store = new InMemoryMatchStoreV2();
  const room = new MatchRoomV2({
    id: "recovery-match",
    mode: "private",
    catalog,
    players,
    persistence: store,
    connections,
    seed: "recovery-seed",
    engineVersion,
  });
  return { catalog, connections, players, room, store };
}

function mulligan(room: MatchRoomV2, actor: PlayerIndex, commandId: string): GameCommandEnvelopeV2Message {
  return {
    protocolVersion: PROTOCOL_VERSION_V2,
    requestId: `request-${commandId}`,
    matchId: room.id,
    commandId,
    expectedRevision: room.currentRevision,
    command: { type: "SUBMIT_MULLIGAN", cardIds: [] },
  };
}

function action(
  room: MatchRoomV2,
  commandId: string,
  command: GameCommandV2Message,
): GameCommandEnvelopeV2Message {
  return {
    protocolVersion: PROTOCOL_VERSION_V2,
    requestId: `request-${commandId}`,
    matchId: room.id,
    commandId,
    expectedRevision: room.currentRevision,
    command,
  };
}

function expectRecoveryCode(run: () => unknown, code: string): void {
  try {
    run();
    throw new Error(`预期恢复失败：${code}`);
  } catch (error) {
    expect(error).toBeInstanceOf(MatchRecoveryErrorV2);
    expect(error).toMatchObject({ code });
  }
}

describe("P3 match recovery", () => {
  it("从初始检查点和顺序 Journal 恢复 pending decision、随机状态、哈希与幂等结果", async () => {
    const { catalog, connections, players, room, store } = fixture();
    await room.sendInitial();
    const actor = room.snapshot.firstPlayer;
    const envelope = mulligan(room, actor, "persisted-mulligan");
    room.enqueueCommand(actor, room.players[actor].connection!, envelope);
    await room.whenIdle();
    const expected = room.snapshot;
    const record = (await store.loadRecoverableMatches())[0];

    const recovered = recoverMatchV2(record, catalog, new GameCoreKernelPortV2());
    expect(recovered.state).toEqual(expected);
    expect(recovered.state.decision).toEqual(expected.decision);
    expect(recovered.state.randomState).toEqual(expected.randomState);

    const restartedPlayers: [MatchParticipant, MatchParticipant] = players.map((player, seat) => ({
      ...player,
      connection: { connectionId: `restart-${seat}`, generation: 1 },
    })) as [MatchParticipant, MatchParticipant];
    const restarted = new MatchRoomV2({
      id: room.id,
      mode: "private",
      catalog,
      players: restartedPlayers,
      persistence: store,
      connections,
      recovery: recovered,
    });
    restarted.enqueueCommand(actor, restarted.players[actor].connection!, envelope);
    await restarted.whenIdle();

    expect(restarted.snapshot).toEqual(expected);
    expect(store.events.get(room.id)).toHaveLength(1);
    expect(store.commandResults.get(room.id)).toHaveLength(1);
    expect(connections.messages.get(`restart-${actor}`)?.at(-1)?.type).toBe("COMMAND_ACCEPTED_V2");

    restarted.enqueueCommand(actor, restarted.players[actor].connection!, {
      ...envelope,
      requestId: "request-conflicting-reuse",
      command: {
        type: "SUBMIT_MULLIGAN",
        cardIds: [restarted.snapshot.players[actor].hand[0]],
      },
    });
    await restarted.whenIdle();
    expect(connections.messages.get(`restart-${actor}`)?.at(-1)).toMatchObject({
      type: "COMMAND_REJECTED_V2",
      code: "COMMAND_ID_CONFLICT",
    });
    expect(store.commandResults.get(room.id)).toHaveLength(1);
  });

  it("在重放命令前拒绝哈希有效但引擎版本不符的初态并隔离房间", async () => {
    const version = "unsupported";
    const { catalog, connections, room, store } = fixture(version);
    const actor = room.snapshot.firstPlayer;
    room.enqueueCommand(actor, room.players[actor].connection!, mulligan(room, actor, version + "-command"));
    await room.whenIdle();
    const record = (await store.loadRecoverableMatches())[0];
    const kernel = new GameCoreKernelPortV2();
    const execute = vi.spyOn(kernel, "execute");
    expect(record.creation.initialState.match.engineVersion).not.toBe(MATCH_RECOVERY_CONTRACT_V2.engineVersion);
    expect(record.commandResults).toHaveLength(1);
    expect(kernel.hash(record.checkpoints[0].state)).toBe(record.creation.initialStateHash);
    expectRecoveryCode(() => recoverMatchV2(record, catalog, kernel), "UNSUPPORTED_ENGINE_VERSION");
    expect(execute).not.toHaveBeenCalled();

    const coordinator = new MatchCoordinatorV2({ catalog, connections, store });
    expect(await coordinator.restoreRecoverableMatches()).toEqual({ restored: 0, quarantined: 1 });
    expect(coordinator.getMatch(room.id)).toBeUndefined();
    expect(store.quarantined.get(room.id)).toContain("UNSUPPORTED_ENGINE_VERSION");
    expect(store.commandResults.get(room.id)).toEqual(record.commandResults);
  });

  it("检查点损坏、Journal 截断和旧版本均失败关闭", async () => {
    const { catalog, room, store } = fixture();
    const actor = room.snapshot.firstPlayer;
    room.enqueueCommand(actor, room.players[actor].connection!, mulligan(room, actor, "corruption-source"));
    await room.whenIdle();
    const source = (await store.loadRecoverableMatches())[0];
    const kernel = new GameCoreKernelPortV2();

    const mismatchedSetup = structuredClone(source);
    mismatchedSetup.creation.setup.cardDataVersion = "unrelated-catalog";
    expectRecoveryCode(() => recoverMatchV2(mismatchedSetup, catalog, kernel), "UNSUPPORTED_CARD_DATA_VERSION");

    const duplicateSeat = structuredClone(source);
    duplicateSeat.creation.players[1].userId = duplicateSeat.creation.players[0].userId;
    expectRecoveryCode(() => recoverMatchV2(duplicateSeat, catalog, kernel), "CHECKPOINT_MATCH_MISMATCH");

    const swappedDecks = structuredClone(source);
    swappedDecks.creation.players.reverse();
    expectRecoveryCode(() => recoverMatchV2(swappedDecks, catalog, kernel), "CHECKPOINT_MATCH_MISMATCH");

    const corruptCheckpoint = structuredClone(source);
    corruptCheckpoint.checkpoints[0].state.turnNumber += 1;
    expectRecoveryCode(
      () => recoverMatchV2(corruptCheckpoint, catalog, kernel),
      "CHECKPOINT_HASH_MISMATCH",
    );

    const truncated = structuredClone(source);
    truncated.commandResults = [];
    expectRecoveryCode(() => recoverMatchV2(truncated, catalog, kernel), "JOURNAL_TRUNCATED");

    const oldVersion = structuredClone(source);
    oldVersion.creation.recoveryVersions.journalVersion = 0;
    expectRecoveryCode(
      () => recoverMatchV2(oldVersion, catalog, kernel),
      "UNSUPPORTED_JOURNAL_VERSION",
    );

    const duplicateResult = structuredClone(source);
    duplicateResult.commandResults.push(structuredClone(duplicateResult.commandResults[0]));
    expectRecoveryCode(
      () => recoverMatchV2(duplicateResult, catalog, kernel),
      "JOURNAL_COMMAND_CONFLICT",
    );

    const wrongStepHash = structuredClone(source);
    wrongStepHash.commandResults[0].stateHash = "0000000000000000";
    expectRecoveryCode(
      () => recoverMatchV2(wrongStepHash, catalog, kernel),
      "JOURNAL_HASH_MISMATCH",
    );
  });

  it("每 10 条已接受命令写入检查点，并可直接从最新检查点恢复", async () => {
    const { catalog, room, store } = fixture();
    const first = room.snapshot.firstPlayer;
    const second: PlayerIndex = first === 0 ? 1 : 0;
    const send = async (actor: PlayerIndex, commandId: string, gameCommand: GameCommandV2Message) => {
      room.enqueueCommand(actor, room.players[actor].connection!, action(room, commandId, gameCommand));
      await room.whenIdle();
    };
    await send(first, "checkpoint-mulligan-1", { type: "SUBMIT_MULLIGAN", cardIds: [] });
    await send(second, "checkpoint-mulligan-2", { type: "SUBMIT_MULLIGAN", cardIds: [] });
    const firstCharacter = room.snapshot.players[first].hand[0];
    await send(first, "checkpoint-summon-1", { type: "SUMMON_CHARACTER", cardId: firstCharacter, destination: "vanguard" });
    await send(first, "checkpoint-end-1", { type: "END_ACTION_PHASE" });
    await send(second, "checkpoint-pass-1", { type: "PASS_PRIORITY" });
    await send(first, "checkpoint-pass-2", { type: "PASS_PRIORITY" });
    const secondCharacter = room.snapshot.players[second].hand[0];
    await send(second, "checkpoint-summon-2", { type: "SUMMON_CHARACTER", cardId: secondCharacter, destination: "vanguard" });
    await send(second, "checkpoint-end-2", { type: "END_ACTION_PHASE" });
    await send(second, "checkpoint-layout", {
      type: "SUBMIT_BATTLE_LAYOUT",
      layout: { vanguard: secondCharacter, flankLeft: null, flankRight: null, rear: null },
      flankOrder: ["flankLeft", "flankRight"],
    });
    await send(second, "checkpoint-pass-attack", {
      type: "PASS_ATTACK_OPPORTUNITY",
      attackerId: secondCharacter,
    });

    const checkpointRevisions = store.checkpoints.get(room.id)?.map((checkpoint) => checkpoint.revision);
    expect(checkpointRevisions).toEqual([0, room.currentRevision]);
    const record = (await store.loadRecoverableMatches())[0];
    expect(recoverMatchV2(record, catalog, new GameCoreKernelPortV2()).state).toEqual(room.snapshot);

    const restored = recoverMatchV2(record, catalog, new GameCoreKernelPortV2());
    const full = recoverMatchV2({...record,checkpoints:record.checkpoints.slice(0,1)},catalog,new GameCoreKernelPortV2());
    expect(restored.study).toEqual(full.study);
    expect(restored.study).toMatchObject({opening:3,revision:room.currentRevision});
    expect(restored.study?.incomplete).toBeUndefined();
    expect(restored.study?.seats[first][room.snapshot.cards[firstCharacter].cardNo].counts).toMatchObject({placed:1,summon:1});
    expect(JSON.stringify(record.commandResults)).not.toContain('"retained"');
    expect(restored.state).not.toHaveProperty("study");
    const oldCheckpoint = structuredClone(record);
    const latest = oldCheckpoint.checkpoints.at(-1)!;
    const kernel = new GameCoreKernelPortV2();
    latest.state.match.engineVersion = "unsupported";
    latest.stateHash = kernel.hash(latest.state);
    expectRecoveryCode(() => recoverMatchV2(oldCheckpoint, catalog, kernel), "UNSUPPORTED_ENGINE_VERSION");

    const truncatedBeforeCheckpoint = structuredClone(record);
    truncatedBeforeCheckpoint.commandResults = truncatedBeforeCheckpoint.commandResults.filter(
      (result) => result.revision !== 1,
    );
    expectRecoveryCode(
      () => recoverMatchV2(truncatedBeforeCheckpoint, catalog, new GameCoreKernelPortV2()),
      "JOURNAL_TRUNCATED",
    );
  });

  it("被拒绝的命令结果也会持久化，并在重启后幂等返回", async () => {
    const { catalog, connections, players, room, store } = fixture();
    const wrongActor: PlayerIndex = room.snapshot.firstPlayer === 0 ? 1 : 0;
    const envelope = mulligan(room, wrongActor, "persisted-rejection");
    room.enqueueCommand(wrongActor, room.players[wrongActor].connection!, envelope);
    await room.whenIdle();
    expect(store.commandResults.get(room.id)?.[0]).toMatchObject({
      accepted: false,
      code: "NOT_DECISION_ACTOR",
    });

    const record = (await store.loadRecoverableMatches())[0];
    const corruptRejection = structuredClone(record);
    corruptRejection.commandResults[0].stateHash = "0000000000000000";
    expectRecoveryCode(
      () => recoverMatchV2(corruptRejection, catalog, new GameCoreKernelPortV2()),
      "JOURNAL_HASH_MISMATCH",
    );
    const recovered = recoverMatchV2(record, catalog, new GameCoreKernelPortV2());
    const restartedPlayers = players.map((player, seat) => ({
      ...player,
      connection: { connectionId: `rejected-restart-${seat}`, generation: 1 },
    })) as [MatchParticipant, MatchParticipant];
    const restarted = new MatchRoomV2({
      id: room.id,
      mode: "private",
      catalog,
      players: restartedPlayers,
      persistence: store,
      connections,
      recovery: recovered,
    });
    restarted.enqueueCommand(wrongActor, restarted.players[wrongActor].connection!, envelope);
    await restarted.whenIdle();
    expect(store.commandResults.get(room.id)).toHaveLength(1);
    expect(connections.messages.get(`rejected-restart-${wrongActor}`)?.at(-1)).toMatchObject({
      type: "COMMAND_REJECTED_V2",
      code: "NOT_DECISION_ACTOR",
    });
  });

  it("恢复当前检查点和 1000 项去重结果满足性能基线", async () => {
    const { catalog, room, store } = fixture();
    await room.sendInitial();
    const source = (await store.loadRecoverableMatches())[0];
    const state = room.snapshot;
    source.checkpoints = [{
      matchId: room.id,
      revision: state.revision,
      snapshotVersion: MATCH_RECOVERY_CONTRACT_V2.snapshotVersion,
      stateHash: source.currentStateHash,
      state,
    }];
    source.commandResults = Array.from({ length: 1000 }, (_, index) => ({
      matchId: room.id,
      seat: (index % 2) as 0 | 1,
      actorUserId: `user-${index % 2}`,
      commandId: `rejected-${index}`,
      expectedRevision: 99,
      command: { type: "PASS_PRIORITY" as const },
      accepted: false,
      revision: 0,
      stateHash: source.currentStateHash,
      events: [],
      code: "STALE_REVISION",
      message: "历史拒绝结果",
    }));

    const started = performance.now();
    const recovered = recoverMatchV2(source, catalog, new GameCoreKernelPortV2());
    const elapsedMs = performance.now() - started;
    expect(recovered.processedCommands).toHaveLength(1000);
    expect(elapsedMs).toBeLessThan(MATCH_RECOVERY_CONTRACT_V2.targetRecoveryMs);
  });

  it("恢复错误类型保留可审计错误码", () => {
    const error = new MatchRecoveryErrorV2("MISSING_CHECKPOINT", "missing");
    expect(error.name).toBe("MatchRecoveryErrorV2");
    expect(error.code).toBe("MISSING_CHECKPOINT");
  });

  it("启动恢复遇到损坏记录时隔离该对局，不创建部分活动房间", async () => {
    const { catalog, connections, room, store } = fixture();
    await room.sendInitial();
    store.checkpoints.get(room.id)![0].state.turnNumber += 1;
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const coordinator = new MatchCoordinatorV2({
      catalog,
      store,
      connections,
    });

    const summary = await coordinator.restoreRecoverableMatches();
    expect(summary).toEqual({ restored: 0, quarantined: 1 });
    expect(coordinator.getMatch(room.id)).toBeUndefined();
    expect(store.quarantined.get(room.id)).toContain("CHECKPOINT_HASH_MISMATCH");
    errorLog.mockRestore();
  });

  async function recoverDisconnectedRoom(recoveryGraceMs: number, disconnectGraceMs?: number) {
    const { catalog, connections, players, room, store } = fixture();
    await room.sendInitial();
    const recovered = recoverMatchV2(
      (await store.loadRecoverableMatches())[0],
      catalog,
      new GameCoreKernelPortV2(),
    );
    const disconnectedPlayers = players.map((player) => ({ ...player, connection: null })) as [
      MatchParticipant,
      MatchParticipant,
    ];
    const restarted = new MatchRoomV2({
      id: room.id,
      mode: "private",
      catalog,
      players: disconnectedPlayers,
      persistence: store,
      connections,
      recovery: recovered,
      recoveryGraceMs,
      disconnectGraceMs,
    });
    return { room: restarted, store, connections };
  }

  it("无人恢复的活动房间在恢复窗口结束后以无胜者状态关闭", async () => {
    const { room, store } = await recoverDisconnectedRoom(1);
    await vi.waitFor(() => expect(store.finished.get(room.id)).toMatchObject({
      winnerSeat: null,
      reason: "recovery_timeout",
    }));
  });

  it("首席重连先于恢复超时入队时，房间保留并转入对手普通断线宽限", async () => {
    vi.useFakeTimers();
    try {
      const { room, store, connections } = await recoverDisconnectedRoom(1000, 500);
      vi.advanceTimersByTime(999);
      const resume = room.resume(0, { connectionId: "recovered-seat", generation: 1 }, "first-return");
      vi.advanceTimersByTime(1);
      await resume;
      await room.whenIdle();
      expect(room.isEnded).toBe(false);
      expect(connections.messages.get("recovered-seat")).toMatchObject([
        { type: "RESUME_OK_V2", seat: 0, clock: { elapsedMs: [0, 0], running: null, sinceRecovery: true } },
        { type: "OPPONENT_CONNECTION_V2", connected: false, graceDeadline: Date.now() + 500, graceRemainingMs: 500 },
      ]);
      vi.advanceTimersByTime(500);
      await room.whenIdle();
      expect(store.finished.get(room.id)).toMatchObject({ reason: "disconnect_timeout", winnerSeat: 0 });
    } finally {
      vi.useRealTimers();
    }
  });
});
