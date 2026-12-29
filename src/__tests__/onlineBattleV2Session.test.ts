import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ENGINE_VERSION_V2, RULESET_VERSION_V2 } from "@hero-rush/game-core/client";
import { STATE_SCHEMA_VERSION_V2, EVENT_SCHEMA_VERSION_V2 } from "@hero-rush/protocol";
import { initialSessionV2, startOnlineSessionV2 } from "../battle-v2/onlineBattleV2Session";

const resumeToken = "resume-token-00001";
const matchKey = "hero-rush:v2:active-match";
const matchId = "online";
const hash = "1234567890abcdef";
const snapshot = (revision = 0, finished = false) => ({
  matchId, rulesetVersion: RULESET_VERSION_V2, engineVersion: ENGINE_VERSION_V2, revision, stateHash: hash, viewer: 0,
  players: [{ name: "me" }, { name: "you" }], flow: { kind: finished ? "FINISHED" : "ACTION" },
  status: finished ? "finished" : "playing", winner: finished ? 0 : null,
  availableActions: finished ? [] : ["END_ACTION_PHASE"], legalActions: [],
});
const found = { type: "MATCH_FOUND_V2", stateSchemaVersion: STATE_SCHEMA_VERSION_V2, matchId, seat: 0, opponentName: "you", revision: 0, stateHash: hash, state: snapshot() };
const ready = { type: "READY_V2", connectionId: "connection", userId: "guest", authenticated: false, resumeToken };
const update = (revision: number, finished = false) => ({
  type: "STATE_UPDATED_V2", matchId, revision, stateHash: hash, state: snapshot(revision, finished),
  stateSchemaVersion: STATE_SCHEMA_VERSION_V2, eventSchemaVersion: EVENT_SCHEMA_VERSION_V2,
  events: [{ type: "TURN_CARDS_DRAWN", count: 2 }],
});

function fakeSocket() {
  const socket = {
    readyState: 1,
    close: vi.fn(),
    send: vi.fn<(message: string) => void>(),
    onopen: null as WebSocket["onopen"],
    onmessage: null as WebSocket["onmessage"],
    onclose: null as WebSocket["onclose"],
  };
  const self = socket as unknown as WebSocket;
  return Object.assign(socket, {
    open: () => socket.onopen?.call(self, new Event("open")),
    message: (message: object) => socket.onmessage?.call(self, new MessageEvent("message", { data: JSON.stringify({ protocolVersion: 2, ...message }) })),
    drop: (code = 1006) => socket.onclose?.call(self, { code } as CloseEvent),
    last: () => JSON.parse(socket.send.mock.calls[socket.send.mock.calls.length - 1][0]),
  });
}

function setup(access: () => Promise<string | undefined> = async () => undefined) {
  const sockets: ReturnType<typeof fakeSocket>[] = [];
  let current = initialSessionV2;
  const session = startOnlineSessionV2(state => { current = state; }, () => {
    const ws = fakeSocket();
    sockets.push(ws);
    return ws;
  }, access);
  return { session, sockets, state: () => current, first: sockets[0] };
}

beforeEach(() => {
  vi.useFakeTimers();
  const entries = new Map<string, string>();
  vi.stubGlobal("sessionStorage", {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => entries.set(key, value),
    removeItem: (key: string) => entries.delete(key),
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("online session lifecycle", () => {
  it.each([
    { ...found, stateSchemaVersion: undefined },
    { ...found, state: { ...snapshot(), engineVersion: "unsupported" } },
    { ...found, state: { ...snapshot(), rulesetVersion: "unsupported" } },
  ])("stops retrying when the server sends an incompatible board %#", async message => {
    const { first, sockets, state, session } = setup();
    await first.open();
    first.message(ready);
    first.message(message);
    first.drop();
    await vi.advanceTimersByTimeAsync(60000);
    expect(sockets).toHaveLength(1);
    expect(state()).toMatchObject({ status: "error", battle: { view: null, lastError: { code: "INVALID_VIEW" } } });
    session.close();
  });

  it("uses the signed-in identity instead of a stale guest for ranked matchmaking", async () => {
    sessionStorage.setItem("hero-rush:v2:resume-token", resumeToken);
    const { first, session } = setup(async () => "signed-in");
    await first.open();
    expect(first.last().accessToken).toBe("signed-in");
    expect(first.last()).not.toHaveProperty("resumeToken");
    first.message({ ...ready, authenticated: true, userId: "profile" });
    session.joinQueue(Array(50).fill("x"), Array(9).fill("y"), "ranked");
    expect(first.last()).toMatchObject({ type: "QUEUE_JOIN_V2", mode: "ranked" });
    session.close();
  });

  it("ignores late authentication, READY and close callbacks after a StrictMode remount", async () => {
    const old = setup(async () => "old-token");
    const auth = old.first.open();
    old.session.close();
    const active = setup();
    await active.first.open();
    active.first.message(ready);
    await auth;
    old.first.message({ ...ready, resumeToken: "obsolete-token-00001" });
    old.first.drop();
    vi.advanceTimersByTime(60_000);
    expect(old.first.send).not.toHaveBeenCalled();
    expect(old.sockets).toHaveLength(1);
    expect(active.sockets).toHaveLength(1);
    expect(sessionStorage.getItem("hero-rush:v2:resume-token")).toBe(resumeToken);
    active.session.close();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("resumes the last applied revision once, rejects stale replies and never resends an uncertain command", async () => {
    const { first, sockets, session, state } = setup();
    first.message(ready);
    first.message(found);
    first.message(update(1));
    first.message({ type: "OPPONENT_CONNECTION_V2", matchId, connected: false });
    expect(state().opponentConnected).toBe(false);
    const old = state().battle.view;
    session.submit(old, { type: "END_ACTION_PHASE" });
    session.submit(old, { type: "END_ACTION_PHASE" });
    expect(first.send).toHaveBeenCalledTimes(1);
    first.drop();
    first.drop();
    vi.advanceTimersByTime(1000);
    expect(sockets).toHaveLength(2);
    const next = sockets[1];
    await next.open();
    expect(next.last()).toMatchObject({ type: "HELLO_V2", resumeToken });
    next.message(ready);
    next.message(ready);
    const request = next.last();
    expect(request).toMatchObject({ type: "RESUME_MATCH_V2", matchId, lastRevision: 1 });
    next.message({ type: "ERROR_V2", requestId: "obsolete", code: "RESUME_DENIED", message: "no" });
    first.message({ type: "MATCH_ENDED_V2", matchId, winner: 1, reason: "surrender" });
    next.message({ ...found, type: "RESUME_OK_V2", requestId: "obsolete" });
    session.submit(old, "surrender");
    expect(state().status).toBe("reconnecting");
    expect(sessionStorage.getItem(matchKey)).toBe(matchId);
    next.message({ ...found, type: "RESUME_OK_V2", requestId: request.requestId, revision: 2, state: snapshot(2) });
    expect(state()).toMatchObject({ status: "inGame", submitting: false, opponentConnected: true, battle: { revision: 2 } });
    expect(state().battle.events).toHaveLength(1);
    session.submit(old, { type: "END_ACTION_PHASE" });
    expect(next.send).toHaveBeenCalledTimes(2);
    session.submit(state().battle.view, { type: "END_ACTION_PHASE" });
    expect(next.last()).toMatchObject({ type: "GAME_COMMAND_V2", expectedRevision: 2 });
    session.close();
  });

  it("restores the board after rejection and drops stale private state if recovery is denied", () => {
    const { session, first, state } = setup();
    first.message(ready);
    first.message(found);
    first.message(update(1));
    session.submit(state().battle.view, { type: "END_ACTION_PHASE" });
    first.message({
      type: "COMMAND_REJECTED_V2", requestId: first.last().requestId, matchId, commandId: first.last().commandId,
      code: "STALE_REVISION", message: "stale", stateHash: hash, currentRevision: 3,
    });
    expect(state().status).toBe("reconnecting");
    expect(first.last()).toMatchObject({ type: "RESUME_MATCH_V2", lastRevision: 1 });
    first.message({ type: "ERROR_V2", code: "RESUME_DENIED", requestId: first.last().requestId, message: "expired" });
    expect(state()).toMatchObject({ status: "connected", battle: { view: null, events: [], seat: null, lastError: { code: "RESUME_DENIED" } } });
    expect(sessionStorage.getItem(matchKey)).toBeNull();
    session.close();
  });

  it("does not steal a seat back when another connection takes over", () => {
    const { session, first, state, sockets } = setup();
    first.message(ready);
    first.message(found);
    first.drop(4001);
    vi.advanceTimersByTime(120_000);
    expect(sockets).toHaveLength(1);
    expect(state()).toMatchObject({ status: "replaced", battle: { view: null } });
    session.returnToLobby();
    sockets[1].message(ready);
    expect(sockets[1].last()).toMatchObject({ type: "RESUME_MATCH_V2", matchId });
    session.close();
  });

  function offer() {
    const client = setup();
    const { first } = client;
    first.message(ready);
    first.message(found);
    first.message({ type: "MATCH_ENDED_V2", matchId, winner: 1, reason: "surrender" });
    first.message({ type: "REMATCH_STATUS_V2", matchId, status: "available" });
    return client;
  }

  it("requires this window's consent, resets the old board and handles a crossed leave", () => {
    const { first, state, session } = offer();
    const next = { ...found, matchId: "fresh", previousMatchId: matchId, state: { ...snapshot(), matchId: "fresh" } };
    first.message(next);
    expect(state().status).toBe("ended");
    session.requestRematch("unrelated");
    session.requestRematch(matchId);
    session.requestRematch(matchId);
    expect(first.send).toHaveBeenCalledTimes(1);
    first.message({ type: "REMATCH_STATUS_V2", matchId, status: "waiting" });
    vi.advanceTimersByTime(20_000);
    expect(state().rematch).toBe("waiting");
    session.returnToLobby();
    expect(first.last()).toMatchObject({ type: "REMATCH_V2", action: "leave", matchId });
    expect(state().status).toBe("ended");
    first.message({ ...next, previousMatchId: "stale" });
    expect(state().status).toBe("ended");
    first.message(next);
    first.message({ type: "REMATCH_STATUS_V2", matchId, status: "closed" });
    expect(state()).toMatchObject({ status: "inGame", rematch: null, battle: { matchId: "fresh", events: [], result: null } });
    expect(sessionStorage.getItem(matchKey)).toBe("fresh");
    session.close();
  });

  it("keeps results on a rejected deck, allows retry and returns to lobby on confirmed cancellation", () => {
    const { first, state, session } = offer();
    session.requestRematch(matchId);
    first.message({ type: "ERROR_V2", requestId: first.last().requestId, code: "INVALID_DECK", message: "invalid" });
    expect(state()).toMatchObject({ status: "ended", rematch: "available", submitting: false, battle: { lastError: { code: "INVALID_DECK" } } });
    session.requestRematch(matchId);
    first.message({ type: "REMATCH_STATUS_V2", matchId, status: "waiting" });
    session.returnToLobby();
    first.message({ type: "REMATCH_STATUS_V2", matchId, status: "closed" });
    expect(state()).toMatchObject({ status: "connected", rematch: null });
    session.close();
  });

  it("applies clock updates only to the current revision and clears elapsed time for a new match", () => {
    const { session, state, first } = setup();
    first.message(ready);
    const clock = { elapsedMs: [2000, 7000], running: 0 };
    first.message({ ...found, clock });
    first.message({ ...update(3), clock });
    first.message({ ...update(2), clock: { elapsedMs: [0, 0], running: 1 } });
    expect(state().clock).toMatchObject(clock);
    first.message({ type: "OPPONENT_CONNECTION_V2", matchId, connected: false,
      clock: { ...clock, running: null }, graceRemainingMs: 1500 });
    expect(state().reconnectDeadline).toBe(performance.now() + 1500);
    expect(state().clock?.running).toBeNull();
    first.message({ type: "MATCH_ENDED_V2", matchId, winner: 0, reason: "disconnect_timeout",
      clock: { ...clock, running: null } });
    expect(state().clock?.elapsedMs).toEqual([2000, 7000]);
    expect(state().reconnectDeadline).toBeNull();
    session.returnToLobby();
    expect(state().clock).toBeNull();
    session.close();
  });

  it("keeps a finished board for inspection, ignoring other matches and trailing packets", () => {
    const { session, first, state } = setup();
    first.message(ready);
    first.message(found);
    const end = { type: "MATCH_ENDED_V2", matchId, winner: 0, reason: "game_rule" };
    first.message({ ...end, matchId: "other" });
    first.message({ type: "OPPONENT_CONNECTION_V2", matchId: "other", connected: false });
    expect(state()).toMatchObject({ status: "inGame", opponentConnected: true });
    first.message(update(1, true));
    first.message(end);
    first.message(update(2));
    expect(state()).toMatchObject({ status: "ended", battle: { view: { status: "finished" }, result: { winner: 0 } } });
    expect(sessionStorage.getItem(matchKey)).toBeNull();
    session.returnToLobby();
    expect(state()).toMatchObject({ status: "connected", battle: { view: null, result: null, events: [] } });
    session.close();
  });

  it("keeps non-rule results visible without exposing a playable board or reconnecting", () => {
    const { session, first, sockets, state } = setup();
    first.message(ready);
    first.message({...found,state:{...snapshot(),turnNumber:7,players:[
      {name:"me",timeline:[{},{}],hand:["hidden"],appearance:{avatar:"portrait-BP01-075-SR"}},
      {name:"you",timeline:[{}]},
    ]}});
    session.submit(state().battle.view, "surrender");
    first.message({ type: "MATCH_ENDED_V2", matchId, winner: 1, reason: "surrender" });
    expect(state().battle.result?.scores).toEqual({turn:7,players:[
      {name:"me",score:2,avatar:"portrait-BP01-075-SR"},{name:"you",score:1},
    ]});
    first.drop();
    vi.advanceTimersByTime(20_000);
    expect(state()).toMatchObject({ status: "ended", battle: { view: null, result: { winner: 1, reason: "surrender" } } });
    expect(sockets).toHaveLength(1);
    session.returnToLobby();
    expect(sockets).toHaveLength(2);
    session.close();
  });

  it("preserves a final projection even when disconnected before the separate end notice", () => {
    const { session, first, sockets, state } = setup();
    first.message(ready);
    first.message(found);
    first.message(update(3, true));
    first.drop();
    vi.advanceTimersByTime(20_000);
    expect(state()).toMatchObject({ status: "ended", battle: { view: { status: "finished", winner: 0 } } });
    expect(sessionStorage.getItem(matchKey)).toBeNull();
    expect(sockets).toHaveLength(1);
    session.close();
  });

  it("prevents duplicate room creation and late room acknowledgements after cancellation", () => {
    const { session, first, state } = setup();
    first.message(ready);
    session.createPrivateRoom([], []);
    session.createPrivateRoom([], []);
    expect(first.send).toHaveBeenCalledTimes(1);
    const created = { type:"PRIVATE_ROOM_STATE_V2",requestId:first.last().requestId,room:{ roomCode:"ABCDEF",epoch:0,seat:0,settings:{opening:"choice",spectators:false},watchingEnabled:true,
      ownDeck:{deck:Array(50).fill("a"),rushDeck:Array(9).fill("b")},members:[{name:"A",ready:false,connected:true},null] } };
    first.message(created);
    expect(state()).toMatchObject({ status: "queuing", room:{roomCode:"ABCDEF"} });
    session.leaveQueue();
    first.message(created);
    expect(state()).toMatchObject({ status: "connected", room:null });
    session.close();
  });

  it("retires a stalled handshake, backs off until READY and cancels retries on unmount", async () => {
    const { first, session, sockets } = setup();
    await first.open();
    vi.advanceTimersByTime(16_000);
    expect(sockets).toHaveLength(2);
    expect(first.close).toHaveBeenCalledTimes(1);
    await sockets[1].open();
    sockets[1].drop();
    vi.advanceTimersByTime(1000);
    expect(sockets).toHaveLength(2);
    session.close();
    vi.advanceTimersByTime(5000);
    expect(sockets).toHaveLength(2);
  });
});
