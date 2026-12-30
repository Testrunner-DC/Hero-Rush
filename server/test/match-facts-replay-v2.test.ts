import { ReviewSandboxes } from "../src/admin/reviewSandbox.js";
import { AdminAuthService } from "../src/admin/adminAuth.js";
import type { ClientSession } from "../src/types.js";
import { randomUUID, scryptSync } from "node:crypto";
import { createGameServer } from "../src/index.js";
import { ResumeTokenCodecV2 } from "../src/auth/resumeTokenV2.js";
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

function fixture(engineVersion?: string, id = "fact-match") {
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
    id, mode: "ranked", catalog, players, persistence: store, connections,
    seed: "fact-seed", engineVersion,
  });
  return { catalog, connections, players, room, store };
}

async function recordedMatch(engineVersion?: string, id?: string) {
  const { room, players, store, catalog } = fixture(engineVersion, id);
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
    room, results, kernel, store, catalog, fact: store.facts.get(room.id)!,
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
    expect(playerView.practiceDeck).toEqual({deck:players[0].deck,rushDeck:players[0].rushDeck});
    expect(publicView.practiceDeck).toBeUndefined();
    expect((await replay.load(room.id,{kind:"player",userId:"fact-user-0"},"feedback")).practiceDeck).toBeUndefined();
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

describe("P46.1 / P47.1 feedback and reviewed archives", () => {
  it("keeps public coordinates, deduplicates retries and audits privileged reads before returning data", async () => {
    const id = randomUUID();
    const { room, store, catalog, fact } = await recordedMatch(undefined, id);
    const live = room.feedbackPoints("fact-user-0")!;
    expect(room.feedbackPoints("outsider")).toBeNull();
    expect(live.points).toHaveLength(3);
    expect(JSON.stringify(live)).not.toContain("FACT-P");
    const secret = randomUUID();
    const password = randomUUID();
    vi.stubEnv("ADMIN_USERNAME", "review");
    vi.stubEnv("ADMIN_PASSWORD_SCRYPT", "salt:" + scryptSync(password, "salt", 32).toString("hex"));
    vi.stubEnv("BATTLE_REFEREE_USER_IDS", "judge");
    const server = await createGameServer({ host: "127.0.0.1", port: 0, catalog,
      enableBattleV2: true, storeV2: store, resumeTokenSecret: secret,
      identityVerifier: { async verify(token) { return { userId: token!, authenticated: true }; } },
    });
    try {
      const call = (path: string, auth: string, data?: object) => fetch("http://127.0.0.1:" + server.port + "/api/" + path, {
        method: data ? "POST" : "GET", headers: { Authorization: auth, "Content-Type": "application/json" },
        body: data && JSON.stringify(data),
      });
      const path = "feedback/" + id;
      const player = "Bearer fact-user-0";
      const resume = "Resume " + new ResumeTokenCodecV2(secret).issue({ userId: "fact-user-0", authenticated: false });
      expect((await call(path, "Resume invalid")).status).toBe(401);
      expect((await call(path, "Bearer outsider")).status).toBe(403);
      expect(await (await call(path, player)).json()).toEqual(live);
      const body = { step: 2, event: 1, expected: "first", actual: "second", cardNo: "", requestId: randomUUID() };
      for (const change of [{ step: 3 }, { event: 0 }, { actual: " " }, { cardNo: "bad" }, { cards: [] }, { turn: 7 }]) {
        expect((await call(path, player, { ...body, ...change })).status).toBe(400);
      }
      const [a, b] = await Promise.all([call(path, resume, body), call(path, player, body)]);
      expect([a.status, b.status]).toEqual([200, 200]);
      const ticket = await a.json();
      expect(ticket).toEqual({ id: expect.any(String) });
      expect(await b.json()).toEqual(ticket);
      expect((await call(path, player, { ...body, expected: "other" })).status).toBe(409);
      expect((await call("admin/issues", player)).status).toBe(401);
      expect((await call("admin/replays", "Bearer judge")).status).toBe(401);
      const login = await call("admin/login", "", { username: "review", password });
      const admin = "Bearer " + (await login.json() as { token: string }).token;
      const issues = await (await call("admin/issues?matchId=" + id, admin)).json();
      expect(issues).toEqual([expect.objectContaining({ ...live.points[2], matchId: id, engineVersion: fact.engineVersion })]);
      expect(JSON.stringify(issues)).not.toContain("fact-user");
      const [primary] = await store.issues.search({});
      if (!("matchId" in primary)) throw new Error("Expected a match ticket");
      const replayService = new ReplayServiceV2(store, catalog);
      const snapshot = await replayService.retryPosition(primary);
      expect(snapshot.state.revision).toBe(1);
      await expect(replayService.retryPosition({ ...primary, event: 999 })).rejects.toMatchObject({ code: "REPLAY_INTEGRITY_FAILED" });
      await expect(replayService.retryPosition({ ...primary, matchId: randomUUID() })).rejects.toMatchObject({ code: "REPLAY_NOT_FOUND" });
      const second = "Bearer fact-user-1";
      const duplicate = await (await call(path, second, { ...body, expected: "private details", requestId: randomUUID() })).json() as { id: string };
      const resource = "admin/issues/" + primary.id;
      const change = (action: string, version: number, value: string) => call(resource, admin, { action, version, value });
      expect((await call(resource + "/review", player, { connection: randomUUID() })).status).toBe(401);
      expect((await call("my-issues", "")).status).toBe(401);
      expect(await (await call("my-issues", "Bearer outsider")).json()).toEqual([]);
      expect((await change("assign", 0, "staff")).status).toBe(200);
      expect((await change("assign", 0, "late")).status).toBe(409);
      expect((await change("fix", 1, "invalid")).status).toBe(400);
      expect((await change("fix", 1, "abcdef0")).status).toBe(200);
      expect((await change("fail", 2, "internal reason")).status).toBe(200);
      expect(await (await call("admin/issues?status=assigned&id=" + primary.id, admin)).json()).toMatchObject([{ id: primary.id }]);
      expect(await (await call("admin/issues?cardNo=BP01-123", admin)).json()).toEqual([]);
      expect((await call("admin/issues/" + duplicate.id, admin, { action: "merge", version: 0, value: primary.id })).status).toBe(200);
      expect((await change("merge", 3, duplicate.id)).status).toBe(409);
      const mine = async (auth: string) => (await call("my-issues", auth)).json();
      expect(await mine(second)).toMatchObject([{ id: duplicate.id, merged: true, status: "assigned" }]);
      expect(JSON.stringify(await mine(second))).not.toContain("internal reason");
      expect((await change("fix", 3, "1234567")).status).toBe(200);
      expect((await change("pass", 4, "public result")).status).toBe(200);
      for (const [auth, ownId, merged] of [[resume, primary.id, false], [second, duplicate.id, true]] as const) {
        const own = await mine(auth);
        expect(own).toMatchObject([{ id: ownId, merged, result: "public result", status: "closed" }]);
        expect(JSON.stringify(own)).not.toMatch(/staff|1234567|expected|actual|mergedInto|private details/);
      }
      expect((await change("reopen", 5, "check again")).status).toBe(200);
      expect(await mine(second)).toMatchObject([{ status: "assigned" }]);
      expect(JSON.stringify(await mine(second))).not.toContain("public result");
      const query = new URLSearchParams({ player: "Fact P1", mode: "ranked", engineVersion: fact.engineVersion,
        matchId: id, from: fact.finishedAt, to: new Date(Date.parse(fact.finishedAt) + 1).toISOString() });
      const search = (params: string) => call("admin/replays?" + params, admin);
      expect(await (await search(query.toString())).json()).toMatchObject({ items: [{ matchId: id, replayStatus: "available" }] });
      for (const mismatch of ["player=Nobody", "mode=private", "engineVersion=wrong", "matchId=" + randomUUID(), "to=" + fact.finishedAt]) {
        expect(await (await search(mismatch)).json()).toMatchObject({ items: [] });
      }
      expect((await search("from=bad")).status).toBe(400);
      expect((await call("admin/replays/" + id, player)).status).toBe(401);
      expect(store.issues.reads).toHaveLength(0);
      const review = await call("admin/replays/" + id + "?view=timeline", admin);
      expect(await review.json()).toMatchObject({ frames: [{ step: 0 }, { step: 1 }, { step: 2 }], finalView: { matchId: id } });
      expect((await call("replays/" + id, "Bearer judge")).status).toBe(200);
      expect(store.issues.reads.map(read => [read.matchId, read.role, read.viewer])).toEqual([
        [id, "admin", "review"], [id, "referee", "judge"],
      ]);
      const ticketPath="admin/replays/"+id+"/issue";
      const report={requestId:randomUUID(),step:0,event:0,cardNo:"",expected:"expected",actual:"observed"};
      expect((await call(ticketPath,player,report)).status).toBe(401);
      const issued=await call(ticketPath,admin,report);
      expect(issued.status).toBe(200);
      expect(await (await call(ticketPath,admin,report)).json()).toEqual(await issued.json());
      expect((await call(ticketPath,admin,{...report,step:999})).status).toBe(400);
      vi.spyOn(store.issues, "recordRead").mockRejectedValueOnce(new Error("audit offline"));
      const failed = await call("admin/replays/" + id, admin);
      expect(failed.status).toBeGreaterThanOrEqual(500);
      expect(await failed.text()).not.toContain("finalView");
    } finally {
      await server.close();
      vi.unstubAllEnvs();
    }
  });
});

describe("P47.2 private review capability", () => {
  it("binds one use to one connection, fails closed on audit failure and revokes control on logout", async () => {
    const { room, store, replay, catalog } = await recordedMatch(undefined, randomUUID());
    const { points, ...context } = room.feedbackPoints("fact-user-0")!;
    const id = randomUUID();
    await store.issues.submit("reporter", randomUUID(), { ...context, ...points[0], id, cardNo: "",
      expected: "expected", actual: "actual", createdAt: new Date().toISOString() });
    const password = randomUUID();
    vi.stubEnv("ADMIN_USERNAME", "review");
    vi.stubEnv("ADMIN_PASSWORD_SCRYPT", "salt:" + scryptSync(password, "salt", 32).toString("hex"));
    const auth = new AdminAuthService();
    vi.unstubAllEnvs();
    const admin = "Bearer " + auth.login("review", password)!.token;
    const reviews = new ReviewSandboxes(auth, store.issues, replay, catalog);
    const out: ServerMessageV2[] = [];
    const client: ClientSession = { connectionId: randomUUID(), userId: "visitor", authenticated: false, helloComplete: true,
      ws: { readyState: 1, send: (data: string) => out.push(JSON.parse(data)), close: vi.fn() } as unknown as ClientSession["ws"] };
    const request = { protocolVersion: PROTOCOL_VERSION_V2, requestId: randomUUID() } as const;
    const open = (grant: string, session = client) => reviews.route(session, { ...request, type: "SANDBOX_REVIEW_V2", grant });
    const issue = async () => (await reviews.issue(admin, id, client.connectionId)).grant;
    const expired = await issue();
    const now = Date.now();
    const time = vi.spyOn(Date, "now").mockReturnValue(now + 31000);
    try { await expect(open(expired)).rejects.toMatchObject({status:403}); }
    finally { time.mockRestore(); }
    const failed = await issue();
    vi.spyOn(store.issues, "recordRead").mockRejectedValueOnce(new Error("offline"));
    await expect(open(failed)).rejects.toThrow("offline");
    await expect(open(failed)).rejects.toMatchObject({status:403});
    const grant = await issue();
    await expect(open(grant,{...client, connectionId:randomUUID()})).rejects.toMatchObject({status:403});
    expect(out).toEqual([]);
    await open(grant);
    expect(out).toMatchObject([{type:"SANDBOX_CREATED_V2", revision:0}]);
    const start = out[0];
    if (start.type !== "SANDBOX_CREATED_V2") throw new Error("No copy");
    expect(start.matchId).not.toBe(room.id);
    expect(store.issues.reads).toMatchObject([{role:"admin", copy:{issueId:id, step:0, event:0}}]);
    const command = { ...request, type:"SANDBOX_COMMAND_V2", matchId:start.matchId, commandId:randomUUID(),
      expectedRevision:start.revision, payload:{kind:"EXPORT_CASE"} } as const;
    await reviews.route(client,command);
    expect(out.at(-1)).toMatchObject({type:"COMMAND_REJECTED_V2",code:"REVIEW_PRIVATE"});
    auth.logout(admin);
    await expect(reviews.route(client,{...command, payload:{kind:"RETRY_REVIEW"}})).rejects.toMatchObject({status:403});
    expect(out).toHaveLength(2);
  });
});
