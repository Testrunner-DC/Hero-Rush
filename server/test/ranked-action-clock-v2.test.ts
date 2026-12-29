import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CardDatabase, PlayerIndex } from "@hero-rush/game-core";
import { PROTOCOL_VERSION_V2, ServerMessageV2Schema, type ServerMessageV2 } from "@hero-rush/protocol";
import { MatchRoomV2 } from "../src/game/MatchRoomV2.js";
import {DelayFeed} from "../src/tournament/service.js";
import { rankedActionLimitMs } from "../src/game/ThinkingClockV2.js";
import { Standings } from "../src/matchmaking/RankedSeasonV2.js";
import { GameCoreKernelPortV2 } from "../src/ports/kernelPortV2.js";
import { recoverMatchV2 } from "../src/recovery/recoverMatchV2.js";
import { ReplayServiceV2 } from "../src/replay/ReplayServiceV2.js";
import { InMemoryMatchStoreV2 } from "../src/store/matchStoreV2.js";
import type { MatchParticipant } from "../src/types.js";

const catalog: CardDatabase = JSON.parse(readFileSync(new URL("../../public/cards.json", import.meta.url), "utf8"));
const deck = [...new Map(catalog.cards.filter(c => c.card_type === 1).map(c => [c.name, c.id])).values()].slice(0, 50);
const rushDeck = Array(9).fill(catalog.cards.find(c => c.card_type === 2)!.id);
const link = (seat: number, generation = 1) => ({ connectionId: seat + "-" + generation, generation });

async function fixture(mode: "private" | "ranked" | "casual" = "ranked", rankedActionMs = 1000, openingOrder?: "choice") {
  const persistence = new InMemoryMatchStoreV2();
  const messages: ServerMessageV2[] = [];
  const onFinished = vi.fn();
  const player = (seat: number): MatchParticipant => ({
    userId: "user-" + seat, name: "P" + seat, connection: link(seat), deck, rushDeck,
  });
  const options: ConstructorParameters<typeof MatchRoomV2>[0] = {
    id: "clock", openingOrder, mode, catalog, persistence, seed: "timer-seed", onFinished,
    players: [player(0), player(1)], rankedActionMs, disconnectGraceMs: 5000,
    connections: { isOpen: () => true, close: vi.fn(), send: (_, message) => {
      messages.push(ServerMessageV2Schema.parse(message));
    } },
  };
  const room = new MatchRoomV2(options);
  await room.sendInitial();
  const actor = room.snapshot.firstPlayer;
  const other = actor === 0 ? 1 : 0;
  const send = (id: string, seat: PlayerIndex = actor, expectedRevision = room.currentRevision) =>
    room.enqueueCommand(seat, room.players[seat].connection!, {
      commandId: id, expectedRevision, protocolVersion: PROTOCOL_VERSION_V2, matchId: room.id, requestId: "req-" + id,
      command: { type: "SUBMIT_MULLIGAN", cardIds: [] },
    });
  return { room, options, persistence, actor, other, messages, onFinished, send } as const;
}

async function advance(room: MatchRoomV2, ms: number) {
  vi.advanceTimersByTime(ms);
  await room.whenIdle();
}

describe("排名赛决策超时", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("isolates judge pauses, failed saves, public delayed boards and table changes",async()=>{
    const a=await fixture("private",1000,"choice"),b=await fixture("private",1000,"choice");
    await expect(b.room.judge(true,async()=>{throw Error("conflict");})).rejects.toThrow();
    await a.room.judge(true,async()=>{});
    a.room.surrender(a.actor,link(a.actor));
    a.send("blocked");
    await advance(a.room,12000);
    await b.room.whenIdle();
    expect(a.room.currentRevision).toBe(0);
    expect(a.room.isEnded).toBe(false);
    expect(b.room.currentRevision).toBe(1);
    await a.room.judge(false,async()=>{});
    await advance(a.room,11800);
    const board=a.room.broadcastBoard(),feed=new DelayFeed();
    expect(board.sides[a.actor].hand).toBe(6);
    expect(JSON.stringify(board)).not.toContain(deck[0]);
    expect(feed.read("a",0,board,"A")).toBeNull();
    expect(feed.read("a",29999,board,"B")).toBeNull();
    expect(feed.read("b",30000,board,"B")).toBeNull();
    expect(feed.read("a",30000,board,"C")?.cast).toBe("A");
    a.send("allowed");await a.room.whenIdle();
    expect(a.room.currentRevision).toBe(2);
    await a.room.prepareForShutdown();await b.room.prepareForShutdown();
  });

  it.each(["casual", "ranked", "private"] as const)("开局超时默认先攻，只提交一次，不消耗后续限时 %s", async mode => {
    const { room, actor, persistence, onFinished } = await fixture(mode, 1000, "choice");
    await advance(room, 11_799);
    expect(room.snapshot.flow.kind).toBe("SETUP_ORDER");
    await advance(room, 1);
    expect(room.snapshot.flow).toMatchObject({ kind:"SETUP_MULLIGAN",actor });
    expect(room.snapshot.players[actor].hand).toHaveLength(6);
    expect(persistence.events.get(room.id)).toHaveLength(1);
    await advance(room, 999);
    expect(onFinished).not.toHaveBeenCalled();
    await room.prepareForShutdown();
  });

  it("reads bounded server configuration and supports explicit disable", () => {
    expect(rankedActionLimitMs("0")).toBe(0);
    expect(rankedActionLimitMs("60000")).toBe(60_000);
    for (const value of ["", "0.5", "-1", "Infinity", "7200000", "50"]) expect(rankedActionLimitMs(value)).toBe(120_000);
  });

  it.each(["private", "casual", "ranked"] as const)("does not accidentally time out unlimited %s rooms", async mode => {
    const { room, messages } = await fixture(mode, mode === "ranked" ? 0 : 1_000);
    expect(messages[0]).toMatchObject({ clock: { running: room.snapshot.firstPlayer } });
    expect(messages[0]).not.toHaveProperty("clock.actionRemainingMs");
    await advance(room, 600_000);
    expect(room.isEnded).toBe(false);
  });

  it("commits one loss after a lost receipt, with one observer notice, outbox entry and rating update", async () => {
    const { room, persistence, messages, actor, other, onFinished } = await fixture();
    room.observe(link(2), "public", "watch");
    expect(messages[0]).toMatchObject({ clock: { running: actor, actionRemainingMs: 1000 } });
    const save = persistence.finalizeMatch.bind(persistence);
    const finalize = vi.spyOn(persistence, "finalizeMatch").mockImplementationOnce(async record => {
      await save(record);
      throw new Error("lost response");
    });
    await advance(room, 999);
    expect(room.isEnded).toBe(false);
    vi.advanceTimersByTime(1);
    room.surrender(other, link(other));
    await room.whenIdle();
    expect(finalize).toHaveBeenCalledTimes(2);
    expect(finalize.mock.calls[0]).toEqual(finalize.mock.calls[1]);
    expect(onFinished).toHaveBeenCalledTimes(1);
    expect(persistence.outbox.size).toBe(1);
    expect(persistence.facts.size).toBe(1);
    const fact = persistence.facts.get(room.id)!;
    expect(fact).toMatchObject({ finishReason: "action_timeout", winnerSeat: other, acceptedCommandCount: 0 });
    const standings = new Standings(fact.finishedAt.slice(0, 7));
    standings.record(fact);
    standings.record(fact);
    expect(standings.rating("user-" + actor)).toBe(1484);
    expect(standings.rating("user-" + other)).toBe(1516);
    const ended = messages.filter(m => m.type === "MATCH_ENDED_V2");
    expect(ended).toHaveLength(3);
    expect(ended.every(m => m.winner === other && m.reason === "action_timeout")).toBe(true);
    expect(room.journalSnapshot).toEqual([]);
    const replay = await new ReplayServiceV2(persistence, catalog).load(room.id, { kind: "public" });
    expect(replay.fact).toMatchObject({ finishReason: "action_timeout", winnerSeat: other });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not let a socket close at expiry substitute a disconnect loss or cancel the forfeit", async () => {
    const { room, persistence, actor, other, onFinished } = await fixture();
    vi.advanceTimersByTime(1000);
    room.disconnect(other, link(other));
    await room.whenIdle();
    expect(persistence.finished.get(room.id)).toMatchObject({ reason: "action_timeout", winnerSeat: other });
    await advance(room, 5000);
    expect(onFinished).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("honors a queued pre-expiry command and keeps the budget across consecutive actions by one seat", async () => {
    const { room, persistence, actor, other, send, messages } = await fixture();
    vi.advanceTimersByTime(999);
    send("first");
    vi.advanceTimersByTime(1);
    await room.whenIdle();
    expect(room.isEnded).toBe(false);
    send("second", other);
    await room.whenIdle();
    expect(room.snapshot.flow).toMatchObject({ kind: "ACTION", actor });
    await advance(room, 900);
    room.enqueueCommand(actor, link(actor), {
      commandId: "deploy", expectedRevision: room.currentRevision, protocolVersion: PROTOCOL_VERSION_V2,
      matchId: room.id, requestId: "deploy", command: { type: "DEPLOY_BASE", cardId: room.snapshot.players[actor].hand[0] },
    });
    await room.whenIdle();
    expect(messages.at(-1)).toMatchObject({ type: "STATE_UPDATED_V2", clock: { running: actor, actionRemainingMs: 100 } });
    await advance(room, 100);
    expect(persistence.finished.get(room.id)).toMatchObject({ reason: "action_timeout", winnerSeat: other });
  });

  it("changes seat after valid input, excludes persistence, and does not grant time for duplicate or rejected input", async () => {
    const { room, persistence, messages, actor, other, send } = await fixture();
    const save = persistence.appendEvent.bind(persistence);
    persistence.appendEvent = async entry => { vi.advanceTimersByTime(2000); return save(entry); };
    await advance(room, 990);
    send("first");
    await room.whenIdle();
    expect(messages.at(-1)).toMatchObject({ clock: { running: other, actionRemainingMs: 1000 } });
    await advance(room, 850);
    send("first", actor, 0);
    send("wrong", actor);
    await room.whenIdle();
    expect(messages.at(-1)).toMatchObject({ type: "COMMAND_REJECTED_V2", clock: { actionRemainingMs: 150 } });
    await advance(room, 150);
    expect(persistence.finished.get(room.id)).toMatchObject({ reason: "action_timeout", winnerSeat: actor });
    expect(room.journalSnapshot).toHaveLength(1);
  });

  it("keeps the same allowance on takeover and through disconnect, ignoring stale close events", async () => {
    const { room, actor, other, messages, persistence } = await fixture();
    await advance(room, 400);
    await room.resume(actor, link(actor, 2), "replace");
    room.disconnect(actor, link(actor));
    await advance(room, 100);
    room.disconnect(other, link(other));
    await advance(room, 3000);
    expect(room.isEnded).toBe(false);
    await room.resume(other, link(other, 2), "resume");
    expect(messages.at(-1)).toMatchObject({ clock: { running: actor, actionRemainingMs: 500 } });
    await advance(room, 499);
    expect(room.isEnded).toBe(false);
    await advance(room, 1);
    expect(persistence.finished.get(room.id)).toMatchObject({ reason: "action_timeout", winnerSeat: other });
  });

  it("honors disconnect grace instead of charging a connected opponent for waiting", async () => {
    const { room, actor, other, persistence } = await fixture();
    room.disconnect(other, link(other));
    await advance(room, 4999);
    expect(room.isEnded).toBe(false);
    await advance(room, 1);
    expect(persistence.finished.get(room.id)).toMatchObject({ reason: "disconnect_timeout", winnerSeat: actor });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("reconstructs the waiting player from the journal, starting only after both seats return", async () => {
    const { room, actor, other, persistence, options, send, messages } = await fixture();
    send("first");
    await room.whenIdle();
    await advance(room, 650);
    await room.prepareForShutdown();
    const recovery = recoverMatchV2((await persistence.loadRecoverableMatches())[0], catalog, new GameCoreKernelPortV2());
    const next = new MatchRoomV2({ ...options, recovery });
    await advance(next, 4000);
    await next.resume(actor, link(actor, 2), "one");
    await advance(next, 3000);
    await next.resume(other, link(other, 2), "two");
    expect(messages.at(-1)).toMatchObject({ clock: { sinceRecovery: true, running: other, actionRemainingMs: 1000 } });
    await advance(next, 1000);
    expect(persistence.finished.get(room.id)).toMatchObject({ reason: "action_timeout", winnerSeat: actor });
    expect(next.journalSnapshot).toEqual(room.journalSnapshot);
  });

  it("does not finalize a frozen room twice or fall back to surrender after write uncertainty", async () => {
    const { room, actor, onFinished, persistence } = await fixture();
    const failed = vi.spyOn(persistence, "finalizeMatch").mockRejectedValue(new Error("no receipt"));
    await advance(room, 1000);
    expect(room.isFrozen).toBe(true);
    room.surrender(actor, link(actor));
    await advance(room, 5000);
    expect(failed).toHaveBeenCalledTimes(2);
    expect(onFinished).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});
