import { stableDeckHash } from "../src/facts/matchFactsV2.js";
import { describe, expect, it, vi } from "vitest";
import type { Card, CardDatabase } from "@hero-rush/game-core";
import { PROTOCOL_VERSION_V2, type ServerMessageV2 } from "@hero-rush/protocol";
import { MatchRoomV2 } from "../src/game/MatchRoomV2.js";
import { GameCoreKernelPortV2 } from "../src/ports/kernelPortV2.js";
import type { ConnectionBindingV2, ConnectionPortV2 } from "../src/ports/connectionPortV2.js";
import type { MatchParticipant } from "../src/types.js";
import { InMemoryMatchStoreV2 } from "../src/store/matchStoreV2.js";
import { ReplayServiceV2 } from "../src/replay/ReplayServiceV2.js";
import { processMatchOutboxV2 } from "../src/facts/processMatchOutboxV2.js";
import { rebuildStatisticsProjectionV2 } from "../src/facts/statisticsProjectionV2.js";

class MemoryConnectionPort implements ConnectionPortV2 {
  readonly messages: ServerMessageV2[] = [];
  isOpen(): boolean { return true; }
  send(_binding: ConnectionBindingV2, message: ServerMessageV2): void { this.messages.push(message); }
  close(): void {}
}

function card(id: string, type: 1 | 2): Card {
  return {
    id, card_no: id, name: id, card_type: type,
    card_type_name: type === 1 ? "角色卡" : "冲击卡",
    cost: 1, cost_name: "1", attribute: 1, attribute_name: "测试", attribute_color: "#000",
    pp_value: type === 1 ? 1000 : null, dp_value: type === 1 ? 1000 : null,
    power: type === 1 ? "1000" : null, signal_color: null, signal_color_text: null,
    feature: null, feature_text: null, effect: "", package: "TEST", package_short: "T",
    rarity: 1, rarity_code: "C", rarity_cn: "普通", rarity_color: "#000", image_url: "",
  };
}

function fixture(engineVersion?: string) {
  const main0 = Array.from({ length: 50 }, (_, index) => `FACT-P0-M-${index}`);
  const main1 = Array.from({ length: 50 }, (_, index) => `FACT-P1-M-${index}`);
  const rush0 = Array.from({ length: 9 }, (_, index) => `FACT-P0-R-${index}`);
  const rush1 = Array.from({ length: 9 }, (_, index) => `FACT-P1-R-${index}`);
  const cards = [
    ...main0.map((id) => card(id, 1)), ...main1.map((id) => card(id, 1)),
    ...rush0.map((id) => card(id, 2)), ...rush1.map((id) => card(id, 2)),
  ];
  const catalog: CardDatabase = {
    total_cards: cards.length, total_variants: cards.length, packages: ["TEST"],
    attributes: {}, rarities: {}, cards,
    card_groups: Object.fromEntries(cards.map((item) => [item.card_no, [item.id]])),
  };
  const connections = new MemoryConnectionPort();
  const players: [MatchParticipant, MatchParticipant] = [
    { userId: "fact-user-0", name: "Fact P0", deck: main0, rushDeck: rush0, connection: { connectionId: "fact-p0", generation: 1 } },
    { userId: "fact-user-1", name: "Fact P1", deck: main1, rushDeck: rush1, connection: { connectionId: "fact-p1", generation: 1 } },
  ];
  const store = new InMemoryMatchStoreV2();
  const room = new MatchRoomV2({
    id: "fact-match", mode: "ranked", catalog, players, persistence: store, connections,
    seed: "fact-seed", engineVersion,
  });
  return { catalog, connections, players, room, store };
}

async function recordedMatch(engineVersion?: string) {
  const { room, players, store, catalog } = fixture(engineVersion);
  await room.sendInitial();
  const first = room.snapshot.firstPlayer;
  for (const actor of [first, first === 0 ? 1 : 0] as const) {
    // Command identifiers are scoped to seats.
    room.enqueueCommand(actor, players[actor].connection!, {
      protocolVersion: PROTOCOL_VERSION_V2, matchId: room.id, commandId: "mulligan",
      expectedRevision: room.currentRevision, requestId: `submit-${actor}`,
      command: { type: "SUBMIT_MULLIGAN", cardIds: [] },
    });
    await room.whenIdle();
  }
  room.surrender(first, players[first].connection!);
  await room.whenIdle();
  const results = store.commandResults.get(room.id)!;
  expect(results.filter(entry => entry.accepted)).toHaveLength(2);
  const kernel = new GameCoreKernelPortV2();
  return {
    room, results, kernel, fact: store.facts.get(room.id)!,
    replay: new ReplayServiceV2(store, catalog, kernel),
  };
}

describe("P4 match facts, outbox and replay", () => {
  it("卡组摘要忽略顺序，保留张数和主卡组、冲击卡组边界", () => {
    const digest = stableDeckHash(["a", "b", "a"], ["x", "y"]);
    expect(stableDeckHash(["b", "a", "a"], ["y", "x"])).toBe(digest);
    expect(stableDeckHash(["a", "b"], ["x", "y"])).not.toBe(digest);
    expect(stableDeckHash(["a", "b"], ["a", "x", "y"])).not.toBe(digest);
  });

  it("终局事实、outbox 与对局结束以 matchId 幂等保存", async () => {
    const { room, store, players } = fixture();
    await room.sendInitial();
    room.surrender(0, players[0].connection!);
    await room.whenIdle();

    expect(store.finished.get(room.id)).toMatchObject({ winnerSeat: 1, reason: "surrender" });
    expect(store.facts.get(room.id)).toMatchObject({
      schemaVersion: 1,
      winnerSeat: 1,
      finishReason: "surrender",
      acceptedCommandCount: 0,
    });
    expect(store.outbox.get(`match.finished.v2:${room.id}`)?.event.topic).toBe("match.finished.v2");
    expect(await store.finalizeMatch(store.finished.get(room.id)!)).toBe("duplicate");
    const conflicting = structuredClone(store.finished.get(room.id)!);
    conflicting.fact.winnerSeat = 0;
    await expect(store.finalizeMatch(conflicting)).rejects.toThrow("MATCH_TERMINAL_FACT_CONFLICT");
    expect(store.facts.get(room.id)?.winnerSeat).toBe(1);
    expect(store.facts).toHaveLength(1);
    expect(store.outbox).toHaveLength(1);
  });

  it("当前版本回放核对终态，玩家/公开/裁判视角遵守权限", async () => {
    const { catalog, room, store, players } = fixture();
    await room.sendInitial();
    room.surrender(0, players[0].connection!);
    await room.whenIdle();
    const replay = new ReplayServiceV2(store, catalog);

    const publicView = await replay.load(room.id, { kind: "public" });
    expect(JSON.stringify(publicView)).not.toContain("FACT-P0-M-0");

    const playerView = await replay.load(room.id, { kind: "player", userId: "fact-user-0" });
    expect(playerView.viewpoint).toBe("player");
    expect(playerView.finalView).toMatchObject({ viewer: 0, matchId: room.id });

    const refereeView = await replay.load(room.id, { kind: "referee" });
    expect(refereeView.finalView).toMatchObject({ match: { matchId: room.id } });
    await expect(replay.load(room.id, { kind: "player", userId: "outsider" }))
      .rejects.toMatchObject({ code: "REPLAY_FORBIDDEN" });
  });

  it("只用一次校验生成无手牌、盖卡和实例编号的公开棋盘，步骤对应命令而非修订号", async () => {
    const { room, results, kernel, replay } = await recordedMatch();
    const execute = vi.spyOn(kernel, "execute");
    const doc = await replay.load(room.id, { kind: "player", userId: "fact-user-0" });
    expect(execute).toHaveBeenCalledTimes(results.length);
    expect(doc.frames?.map(frame => frame.step)).toEqual([0, 1, 2]);
    expect(doc.frames).toHaveLength(doc.events.length + 1);
    expect(doc.frames?.at(-1)?.sides.map(p => p.hand)).toEqual(room.snapshot.players.map(p => p.hand.length));
    expect(JSON.stringify(doc.frames)).not.toMatch(/FACT-P|instanceId|decision|stateHash|cardId/);
    expect((await replay.load(room.id, { kind: "public" })).frames).toBeUndefined();
  });

  it("相同命令号按席位区分，终态未变也拒绝事件不一致的回放", async () => {
    const { room, results, replay } = await recordedMatch();
    const intact = await replay.load(room.id, { kind: "public" });
    expect(intact.events).toHaveLength(2);
    results[0].events = [{ type: "MULLIGAN_SUBMITTED", actor: results[0].seat, replacedCount: 5 }];
    await expect(replay.load(room.id, { kind: "public" })).rejects.toMatchObject({ code: "REPLAY_INTEGRITY_FAILED" });
  });

  it("终局事实席位错配时不给参与者返回对手手牌", async () => {
    const { room, fact, replay } = await recordedMatch();
    [fact.players[0].seat, fact.players[1].seat] = [1, 0];
    await expect(replay.load(room.id, { kind: "player", userId: "fact-user-0" }))
      .rejects.toMatchObject({ code: "REPLAY_INTEGRITY_FAILED" });
  });

  it("不把与初态不一致的版本标签当作旧版本跳过验证", async () => {
    const { room, fact, replay } = await recordedMatch();
    fact.cardDataVersion = "mismatched-catalog";
    await expect(replay.load(room.id, { kind: "referee" })).rejects.toMatchObject({ code: "REPLAY_INTEGRITY_FAILED" });
  });

  it("版本不符的对局保留战绩摘要，但不会复算或返回未核验事件", async () => {
    const { room, kernel, replay } = await recordedMatch("unsupported");
    const create = vi.spyOn(kernel, "create");
    const execute = vi.spyOn(kernel, "execute");
    const hash = vi.spyOn(kernel, "hash");
    expect(await replay.list({ kind: "referee" })).toEqual({
      items: [expect.objectContaining({ matchId: room.id, replayStatus: "unsupported" })], nextBefore: null,
    });
    for (const viewer of [{ kind: "player", userId: "fact-user-0" }, { kind: "public" }, { kind: "admin" }, { kind: "referee" }] as const) {
      await expect(replay.load(room.id, viewer)).rejects.toMatchObject({ code: "REPLAY_INTEGRITY_FAILED" });
    }
    expect(create).not.toHaveBeenCalled();
    expect(execute).not.toHaveBeenCalled();
    expect(hash).not.toHaveBeenCalled();
  });

  it("拒绝缺失命令的录像和缺少对局编号的游标", async () => {
    const { room, results, replay } = await recordedMatch();
    results.pop();
    await expect(replay.load(room.id, { kind: "public" })).rejects.toMatchObject({ code: "REPLAY_INTEGRITY_FAILED" });
    await expect(replay.list({ kind: "referee" }, 1, new Date().toISOString()))
      .rejects.toMatchObject({ code: "INVALID_REPLAY_CURSOR" });
  });

  it("中间版本的命令摘要冲突只返回统一回放错误", async () => {
    const { room, results, replay } = await recordedMatch();
    results[0].stateHash = "0000000000000000";
    await expect(replay.load(room.id, { kind: "public" })).rejects.toMatchObject({ code: "REPLAY_INTEGRITY_FAILED" });
  });

  it("outbox 失败可重试，统计投影可仅由事实重建且不依赖录像", async () => {
    const { room, store, players, catalog } = fixture();
    await room.sendInitial();
    room.surrender(1, players[1].connection!);
    await room.whenIdle();
    const replay = new ReplayServiceV2(store, catalog);
    const viewer = { kind: "player", userId: "fact-user-0" } as const;
    expect((await replay.list(viewer)).items[0]).toMatchObject({ matchId: room.id, replayStatus: "available" });

    expect(await processMatchOutboxV2(store, async () => { throw new Error("temporary"); }))
      .toEqual({ processed: 0, failed: 1 });
    const handled: string[] = [];
    expect(await processMatchOutboxV2(store, async (event) => { handled.push(event.eventId); }))
      .toEqual({ processed: 1, failed: 0 });
    expect(await processMatchOutboxV2(store, async () => undefined))
      .toEqual({ processed: 0, failed: 0 });
    expect(handled).toEqual([`match.finished.v2:${room.id}`]);

    store.matches.delete(room.id);
    store.finished.delete(room.id);
    store.commandResults.delete(room.id);
    store.checkpoints.delete(room.id);
    expect(await store.loadReplay(room.id)).toBeNull();
    expect((await replay.list(viewer)).items[0]).toMatchObject({ matchId: room.id, replayStatus: "unavailable", winnerSeat: 0 });
    const projection = rebuildStatisticsProjectionV2(await store.loadMatchFacts());
    expect(projection.get("fact-user-0")).toMatchObject({ games: 1, wins: 1, losses: 0 });
    expect(projection.get("fact-user-1")).toMatchObject({ games: 1, wins: 0, losses: 1 });
  });
});
