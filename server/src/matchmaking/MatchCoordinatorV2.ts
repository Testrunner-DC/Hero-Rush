import { nearestOpponentV2, type MatchCriteriaV2 } from "./opponentSelectionV2.js";
import { randomBytes, randomUUID } from "node:crypto";
import { WebSocket } from "ws";
import type { CardDatabase } from "@hero-rush/game-core";
import {
  PROTOCOL_VERSION_V2,
  type ClientMessageV2,
  type DeckSelection,
  type ServerMessageV2,
} from "@hero-rush/protocol";
import { MatchRoomV2 } from "../game/MatchRoomV2.js";
import { SandboxRoomV2 } from "../game/SandboxRoomV2.js";
import type { ConnectionBindingV2, ConnectionPortV2 } from "../ports/connectionPortV2.js";
import { GameCoreKernelPortV2 } from "../ports/kernelPortV2.js";
import { recoverMatchV2 } from "../recovery/recoverMatchV2.js";
import { MatchRecoveryErrorV2 } from "../recovery/recoveryContractV2.js";
import type { MatchStoreV2 } from "../store/matchStoreV2.js";
import type { ClientSession, MatchParticipant } from "../types.js";
import { PrivateRematchesV2 } from "./PrivateRematchesV2.js";
import { validateDeckSelectionV2 } from "./deckValidationV2.js";
import type { OperationalContextV2, OperationalLevelV2 } from "../operations/telemetryV2.js";
import { ReceiverAccessPolicyV2 } from "../access/receiverPolicyV2.js";

import { RankedSeasonV2 } from "./RankedSeasonV2.js";
import { classifyRankedDeckV2, rankedPrintsV2, type RankedPrintMap } from "./rankedArchetypesV2.js";

interface WaitingEntryV2 extends MatchCriteriaV2 {
  session: ClientSession;
  name: string;
  deck: string[];
  rushDeck: string[];
}

interface PrivateRoomEntryV2 extends Omit<WaitingEntryV2, "mode"> {
  code: string;
}

type RoutedMessageV2 = Exclude<ClientMessageV2, { type: "HELLO_V2" | "PING_V2" }>;

export class MatchCoordinatorV2 {
  private readonly catalog: CardDatabase;
  private readonly store: MatchStoreV2;
  private readonly connections: ConnectionPortV2;
  private readonly disconnectGraceMs: number;
  private readonly onOperationalEvent?: (level: OperationalLevelV2, event: string, context?: OperationalContextV2) => void;
  private readonly receiverPolicy: ReceiverAccessPolicyV2;
  readonly rankings: RankedSeasonV2;
  private readonly rankedPrints: RankedPrintMap;
  private readonly pendingRanked = new Map<ClientSession, WaitingEntryV2>();
  private rankedTimer?: ReturnType<typeof setInterval>;
  private readonly queue: WaitingEntryV2[] = [];
  private readonly privateRooms = new Map<string, PrivateRoomEntryV2>();
  private readonly rematches = new PrivateRematchesV2(
    (ws, message) => this.send(ws, message),
    selection => this.resolveDeck(selection),
    (first, second, previous) => this.startMatch(first, second, "private", previous),
  );
  private readonly matches = new Map<string, MatchRoomV2>();
  private readonly matchSessions = new Map<string, Set<ClientSession>>();
  private readonly matchGenerations = new Map<string, [number, number]>();
  private readonly sandboxes = new Map<string, SandboxRoomV2>();
  private readonly sandboxBySession = new Map<ClientSession, string>();
  private readonly sandboxByOwner = new Map<string, string>();
  private readonly sandboxExpiryTimers = new Map<string, ReturnType<typeof setTimeout>>();

  constructor(options: {
    catalog: CardDatabase;
    store: MatchStoreV2;
    connections: ConnectionPortV2;
    disconnectGraceMs?: number;
    onOperationalEvent?: (level: OperationalLevelV2, event: string, context?: OperationalContextV2) => void;
    receiverPolicy?: ReceiverAccessPolicyV2;
  }) {
    this.catalog = options.catalog;
    this.store = options.store;
    this.rankedPrints = rankedPrintsV2(options.catalog);
    this.rankings = new RankedSeasonV2(options.store, this.rankedPrints);
    this.connections = options.connections;
    this.disconnectGraceMs = options.disconnectGraceMs ?? 90_000;
    this.onOperationalEvent = options.onOperationalEvent;
    this.receiverPolicy = options.receiverPolicy ?? new ReceiverAccessPolicyV2();
  }

  handleMessage(session: ClientSession, message: RoutedMessageV2): void {
    if (session.matchId && (
      message.type === "QUEUE_JOIN_V2" || message.type === "PRIVATE_ROOM_CREATE_V2"
      || message.type === "PRIVATE_ROOM_JOIN_V2"
      || (message.type === "RESUME_MATCH_V2" && message.matchId !== session.matchId)
    )) {
      this.error(session.ws, "ALREADY_IN_MATCH", "你已经在一场对局中", message.requestId);
      return;
    }
    switch (message.type) {
      case "QUEUE_JOIN_V2":
        this.joinQueue(session, message);
        return;
      case "QUEUE_LEAVE_V2":
        this.removeWaiting(session);
        return;
      case "REMATCH_V2":
        // Once both players have committed, the new room can still be saving.
        // A crossed leave must not overtake its pending MATCH_FOUND response.
        if (session.matchId) return;
        this.rematches.handle(session, message);
        return;
      case "PRIVATE_ROOM_CREATE_V2":
        this.createPrivateRoom(session, message);
        return;
      case "PRIVATE_ROOM_JOIN_V2":
        this.joinPrivateRoom(session, message);
        return;
      case "GAME_COMMAND_V2": {
        const room = this.matches.get(message.matchId);
        if (!room || session.seat === undefined || session.matchId !== message.matchId) {
          this.error(session.ws, "MATCH_NOT_FOUND", "未找到当前 V2 对局", message.requestId);
          return;
        }
        const connection = this.matchConnection(session);
        if (!connection) {
          this.error(session.ws, "STALE_CONNECTION", "当前连接没有有效的对局代际", message.requestId);
          return;
        }
        room.enqueueCommand(session.seat, connection, message);
        return;
      }
      case "SANDBOX_CREATE_V2":
        this.createSandbox(session, message);
        return;
      case "SANDBOX_COMMAND_V2": {
        const sandbox = this.sandboxes.get(message.matchId);
        if (!sandbox || this.sandboxBySession.get(session) !== message.matchId || sandbox.ownerUserId !== session.userId) {
          this.error(session.ws, "SANDBOX_NOT_FOUND", "未找到当前连接拥有的 V2 沙盒", message.requestId);
          return;
        }
        sandbox.enqueue(message);
        return;
      }
      case "SANDBOX_RESUME_V2":
        this.resumeSandbox(session, message.matchId, message.requestId);
        return;
      case "SANDBOX_CLOSE_V2": {
        const sandbox = this.sandboxes.get(message.matchId);
        if (!sandbox || sandbox.ownerUserId !== session.userId || this.sandboxBySession.get(session) !== message.matchId) {
          this.error(session.ws, "SANDBOX_NOT_FOUND", "未找到当前连接拥有的 V2 沙盒", message.requestId);
          return;
        }
        this.removeSandbox(message.matchId);
        return;
      }
      case "RESUME_MATCH_V2":
        this.resumeMatch(session, message.matchId, message.requestId);
        return;
      case "SURRENDER_V2": {
        const room = this.matches.get(message.matchId);
        if (!room || session.seat === undefined || session.matchId !== message.matchId) {
          this.error(session.ws, "MATCH_NOT_FOUND", "未找到当前 V2 对局", message.requestId);
          return;
        }
        const connection = this.matchConnection(session);
        if (!connection) {
          this.error(session.ws, "STALE_CONNECTION", "当前连接没有有效的对局代际", message.requestId);
          return;
        }
        room.surrender(session.seat, connection);
        return;
      }
      case "OBSERVE_MATCH_V2":
        this.observeMatch(session, message.matchId, message.requestId);
        return;
      case "OBSERVE_LEAVE_V2":
        this.leaveObservedMatch(session, message.matchId);
        return;
    }
  }

  disconnect(session: ClientSession): void {
    this.removeWaiting(session);
    if (session.observedMatchId) this.leaveObservedMatch(session, session.observedMatchId);
    const sandboxId = this.sandboxBySession.get(session);
    if (sandboxId) {
      this.sandboxBySession.delete(session);
      const sandbox = this.sandboxes.get(sandboxId);
      if (sandbox?.disconnect(session.ws)) {
        const previousTimer = this.sandboxExpiryTimers.get(sandboxId);
        if (previousTimer) clearTimeout(previousTimer);
        const expiry = setTimeout(() => this.removeSandbox(sandboxId), this.disconnectGraceMs);
        expiry.unref();
        this.sandboxExpiryTimers.set(sandboxId, expiry);
      }
    }
    if (session.matchId && session.seat !== undefined) {
      const connection = this.matchConnection(session);
      if (connection) this.matches.get(session.matchId)?.disconnect(session.seat, connection);
      this.matchSessions.get(session.matchId)?.delete(session);
    }
  }

  getMatch(matchId: string): MatchRoomV2 | undefined {
    return this.matches.get(matchId);
  }

  getStats(): { queuedPlayers: number; privateRooms: number; activeMatches: number; observers: number } {
    return {
      queuedPlayers: this.queue.length,
      privateRooms: this.privateRooms.size,
      activeMatches: this.matches.size,
      observers: [...this.matches.values()].reduce((total, room) => total + room.observerCount, 0),
    };
  }

  async restoreRecoverableMatches(): Promise<{ restored: number; quarantined: number }> {
    const records = await this.store.loadRecoverableMatches();
    const kernel = new GameCoreKernelPortV2();
    let restored = 0;
    let quarantined = 0;
    for (const record of records) {
      const matchId = record.creation.matchId;
      try {
        const recovery = recoverMatchV2(record, this.catalog, kernel);
        const players: [MatchParticipant, MatchParticipant] = record.creation.players.map((player) => ({
          userId: player.userId,
          name: player.name,
          deck: [...player.mainDeck],
          rushDeck: [...player.rushDeck],
          connection: null,
        })) as [MatchParticipant, MatchParticipant];
        const room = new MatchRoomV2({
          id: matchId,
          mode: record.creation.mode,
          catalog: this.catalog,
          players,
          persistence: this.store,
          connections: this.connections,
          kernel,
          disconnectGraceMs: this.disconnectGraceMs,
          recoveryGraceMs: Math.max(0, record.recoveryDeadline - Date.now()),
          recovery,
          rankedDecks: this.classifyDecks(record.creation.mode, players),
          onFinished: (id, fact) => { this.rankings.finished(fact); this.handleMatchFinished(id); },
          onOperationalEvent: (level, event, context) => this.onOperationalEvent?.(level, event, context),
        });
        this.matches.set(matchId, room);
        this.matchGenerations.set(matchId, [0, 0]);
        this.matchSessions.set(matchId, new Set());
        restored += 1;
      } catch (error) {
        const reason = error instanceof MatchRecoveryErrorV2
          ? `${error.code}: ${error.message}`
          : error instanceof Error ? `${error.name}: ${error.message}` : "未知恢复错误";
        await this.store.quarantineMatch(matchId, reason);
        this.onOperationalEvent?.("error", "match.recovery_quarantined", { matchId, reason });
        quarantined += 1;
      }
    }
    return { restored, quarantined };
  }

  async prepareForShutdown(): Promise<void> {
    await Promise.all([...this.matches.values()].map((room) => room.prepareForShutdown()));
    this.rematches.dispose();
    this.pendingRanked.clear();
    clearInterval(this.rankedTimer);
  }

  private joinQueue(
    session: ClientSession,
    message: Extract<ClientMessageV2, { type: "QUEUE_JOIN_V2" }>,
  ): void {
    if (message.mode === "ranked" && !session.authenticated) {
      this.error(session.ws, "AUTH_REQUIRED", "排位赛需要登录", message.requestId);
      return;
    }
    const deck = message.mode === "ranked"
      ? validateDeckSelectionV2(message.deckSelection, this.catalog, true) : this.resolveDeck(message.deckSelection);
    if ("error" in deck) {
      this.error(session.ws, "INVALID_DECK", deck.error, message.requestId);
      return;
    }
    this.removeWaiting(session);
    const entry: WaitingEntryV2 = {
      session,
      name: message.playerName,
      deck: deck.deck,
      rushDeck: deck.rushDeck,
      mode: message.mode,
    };
    if (message.mode === "casual") return this.pair(entry, message.requestId);
    const userId = session.userId;
    if (!userId) return;
    const duplicate = [...this.pendingRanked.keys()].some(client => client.userId === userId)
      || this.queue.some(other => other.mode === "ranked" && other.session.userId === userId)
      || [...this.matches.values()].some(room => room.mode === "ranked" && room.findSeat(userId) !== null);
    if (duplicate) return this.error(session.ws, "RANKED_ACTIVE", "该账号已有排位或正在排队", message.requestId);
    // Cancellation, room creation and disconnect all invalidate this entry.
    this.pendingRanked.set(session, entry);
    void this.rankings.standings().then(standings => {
      if (this.pendingRanked.get(session) !== entry) return;
      this.pendingRanked.delete(session);
      if (session.matchId || session.ws.readyState !== WebSocket.OPEN) return;
      entry.rating = standings.rating(userId);
      entry.since = Date.now();
      this.pair(entry, message.requestId);
    }, () => {
      if (this.pendingRanked.get(session) !== entry) return;
      this.pendingRanked.delete(session);
      this.error(session.ws, "RANKED_UNAVAILABLE", "排位暂不可用", message.requestId);
    });
  }

  private nearest(entry: WaitingEntryV2, now: number) {
    return nearestOpponentV2(this.queue, entry, now, other =>
      other.session.userId !== entry.session.userId && !other.session.matchId && other.session.ws.readyState === WebSocket.OPEN,
    );
  }

  private reconsiderRanked() {
    const now = Date.now();
    for (const entry of [...this.queue]) {
      if (entry.mode !== "ranked" || entry.session.matchId || entry.session.ws.readyState !== WebSocket.OPEN) continue;
      const opponent = this.nearest(entry, now);
      if (opponent < 0) continue;
      const other = this.queue.splice(opponent, 1)[0];
      this.queue.splice(this.queue.indexOf(entry), 1);
      this.startMatch(other, entry, "ranked");
    }
    if (this.queue.filter(other => other.mode === "ranked").length < 2) {
      clearInterval(this.rankedTimer);
      this.rankedTimer = undefined;
    }
  }

  private pair(entry: WaitingEntryV2, requestId: string) {
    const opponentIndex = this.nearest(entry, Date.now());
    if (opponentIndex >= 0) {
      const opponent = this.queue.splice(opponentIndex, 1)[0];
      this.startMatch(opponent, entry, entry.mode);
      return;
    }
    this.queue.push(entry);
    if (entry.mode === "ranked" && !this.rankedTimer && this.queue.some(other => other !== entry && other.mode === "ranked")) {
      this.rankedTimer = setInterval(() => this.reconsiderRanked(), 2000);
      this.rankedTimer.unref();
    }
    this.send(entry.session.ws, {
      type: "QUEUE_STATUS_V2",
      protocolVersion: PROTOCOL_VERSION_V2,
      requestId,
      position: this.queue.filter(other => other.mode === entry.mode).length,
      mode: entry.mode,
    });
  }

  private createPrivateRoom(
    session: ClientSession,
    message: Extract<ClientMessageV2, { type: "PRIVATE_ROOM_CREATE_V2" }>,
  ): void {
    const deck = this.resolveDeck(message.deckSelection);
    if ("error" in deck) {
      this.error(session.ws, "INVALID_DECK", deck.error, message.requestId);
      return;
    }
    this.removeWaiting(session);
    let code: string;
    do code = randomBytes(3).toString("hex").toUpperCase(); while (this.privateRooms.has(code));
    this.privateRooms.set(code, {
      session,
      name: message.playerName,
      deck: deck.deck,
      rushDeck: deck.rushDeck,
      code,
    });
    this.send(session.ws, {
      type: "PRIVATE_ROOM_CREATED_V2",
      protocolVersion: PROTOCOL_VERSION_V2,
      requestId: message.requestId,
      roomCode: code,
    });
  }

  private joinPrivateRoom(
    session: ClientSession,
    message: Extract<ClientMessageV2, { type: "PRIVATE_ROOM_JOIN_V2" }>,
  ): void {
    const waiting = this.privateRooms.get(message.roomCode.toUpperCase());
    if (!waiting || waiting.session.ws.readyState !== WebSocket.OPEN) {
      this.error(session.ws, "ROOM_NOT_FOUND", "私人房间不存在或已经开始", message.requestId);
      return;
    }
    if (waiting.session.userId === session.userId) {
      this.error(session.ws, "SELF_MATCH", "不能加入自己创建的房间", message.requestId);
      return;
    }
    const deck = this.resolveDeck(message.deckSelection);
    if ("error" in deck) {
      this.error(session.ws, "INVALID_DECK", deck.error, message.requestId);
      return;
    }
    this.privateRooms.delete(waiting.code);
    this.removeWaiting(session);
    this.startMatch(waiting, {
      session,
      name: message.playerName,
      deck: deck.deck,
      rushDeck: deck.rushDeck,
      mode: "casual",
    }, "private");
  }

  private startMatch(
    first: Omit<WaitingEntryV2, "mode"> | WaitingEntryV2,
    second: Omit<WaitingEntryV2, "mode"> | WaitingEntryV2,
    mode: "casual" | "ranked" | "private",
    previousMatchId?: string,
  ): void {
    if (!first.session.userId || !second.session.userId) return;
    first.session.matchGeneration = 1;
    second.session.matchGeneration = 1;
    const players: [MatchParticipant, MatchParticipant] = [
      {
        userId: first.session.userId,
        name: first.name,
        deck: first.deck,
        rushDeck: first.rushDeck,
        connection: this.matchConnection(first.session),
      },
      {
        userId: second.session.userId,
        name: second.name,
        deck: second.deck,
        rushDeck: second.rushDeck,
        connection: this.matchConnection(second.session),
      },
    ];
    const room = new MatchRoomV2({
      id: randomUUID(),
      mode,
      catalog: this.catalog,
      players,
      openingOrder: "choice",
      rankedDecks: this.classifyDecks(mode, players),
      persistence: this.store,
      connections: this.connections,
      disconnectGraceMs: this.disconnectGraceMs,
      onFinished: (id, fact) => { this.rankings.finished(fact); this.handleMatchFinished(id); },
      onOperationalEvent: (level, event, context) => this.onOperationalEvent?.(level, event, context),
    });
    this.matches.set(room.id, room);
    this.matchGenerations.set(room.id, [1, 1]);
    this.matchSessions.set(room.id, new Set([first.session, second.session]));
    this.onOperationalEvent?.("info", "match.started", { matchId: room.id, mode });
    first.session.matchId = room.id;
    first.session.seat = 0;
    second.session.matchId = room.id;
    second.session.seat = 1;
    void room.sendInitial(previousMatchId).then(started => {
      if (!started) this.releaseMatch(room.id);
    });
  }

  private classifyDecks(mode: "casual" | "ranked" | "private", players: [MatchParticipant, MatchParticipant]) {
    if (mode === "ranked") return [
      classifyRankedDeckV2(players[0].deck, this.rankedPrints),
      classifyRankedDeckV2(players[1].deck, this.rankedPrints),
    ] as const;
  }

  private createSandbox(
    session: ClientSession,
    message: Extract<ClientMessageV2, { type: "SANDBOX_CREATE_V2" }>,
  ): void {
    if (!session.userId) {
      this.error(session.ws, "HELLO_REQUIRED", "需要先完成 V2 握手", message.requestId);
      return;
    }
    const first = this.resolveDeck(message.players[0].deckSelection);
    const second = this.resolveDeck(message.players[1].deckSelection);
    if ("error" in first || "error" in second) {
      this.error(
        session.ws,
        "INVALID_DECK",
        "error" in first ? first.error : (second as { error: string }).error,
        message.requestId,
      );
      return;
    }
    const previousId = this.sandboxByOwner.get(session.userId);
    const room = new SandboxRoomV2({
      opponent: message.opponent,
      openingOrder: message.openingOrder,
      ownerUserId: session.userId,
      ws: session.ws,
      catalog: this.catalog,
      seed: message.seed,
      players: [
        { name: message.players[0].name, deck: first.deck, rushDeck: first.rushDeck },
        { name: message.players[1].name, deck: second.deck, rushDeck: second.rushDeck },
      ],
    });
    if (previousId) this.removeSandbox(previousId);
    this.sandboxes.set(room.id, room);
    this.sandboxBySession.set(session, room.id);
    this.sandboxByOwner.set(session.userId, room.id);
    room.sendCreated(message.requestId);
  }

  private resumeSandbox(session: ClientSession, matchId: string, requestId: string): void {
    if (!session.userId) {
      this.error(session.ws, "HELLO_REQUIRED", "需要先完成 V2 握手", requestId);
      return;
    }
    const room = this.sandboxes.get(matchId);
    if (!room || room.ownerUserId !== session.userId || this.sandboxByOwner.get(session.userId) !== matchId) {
      this.error(session.ws, "SANDBOX_RESUME_DENIED", "没有可恢复的 V2 沙盒", requestId);
      return;
    }
    const timer = this.sandboxExpiryTimers.get(matchId);
    if (timer) clearTimeout(timer);
    this.sandboxExpiryTimers.delete(matchId);
    this.sandboxBySession.set(session, matchId);
    void room.resume(session.ws, requestId);
  }

  private removeSandbox(matchId: string): void {
    const room = this.sandboxes.get(matchId);
    if (!room) return;
    const timer = this.sandboxExpiryTimers.get(matchId);
    if (timer) clearTimeout(timer);
    this.sandboxExpiryTimers.delete(matchId);
    this.sandboxes.delete(matchId);
    if (this.sandboxByOwner.get(room.ownerUserId) === matchId) this.sandboxByOwner.delete(room.ownerUserId);
    for (const [session, sandboxId] of this.sandboxBySession) {
      if (sandboxId === matchId) this.sandboxBySession.delete(session);
    }
  }

  private resumeMatch(session: ClientSession, matchId: string, requestId: string): void {
    if (!session.userId) return;
    const room = this.matches.get(matchId);
    const seat = room?.findSeat(session.userId) ?? null;
    if (!room || seat === null || room.isEnded) {
      this.error(session.ws, "RESUME_DENIED", "没有可恢复的 V2 对局", requestId);
      return;
    }
    this.removeWaiting(session);
    session.matchId = matchId;
    session.seat = seat;
    const generations = this.matchGenerations.get(matchId) ?? [0, 0];
    generations[seat] += 1;
    this.matchGenerations.set(matchId, generations);
    session.matchGeneration = generations[seat];
    const sessions = this.matchSessions.get(matchId) ?? new Set<ClientSession>();
    sessions.add(session);
    this.matchSessions.set(matchId, sessions);
    void room.resume(seat, this.matchConnection(session)!, requestId);
  }

  private observeMatch(session: ClientSession, matchId: string, requestId: string): void {
    if (!session.userId) {
      this.error(session.ws, "HELLO_REQUIRED", "需要先完成 V2 握手", requestId);
      return;
    }
    const room = this.matches.get(matchId);
    if (!room || room.isEnded) {
      this.error(session.ws, "MATCH_NOT_FOUND", "未找到可观战的 V2 对局", requestId);
      return;
    }
    const viewpoint = this.receiverPolicy.liveObserverViewpoint({
      userId: session.userId,
      authenticated: session.authenticated,
      participantUserIds: room.players.map((player) => player.userId),
      matchMode: room.mode,
    });
    if (!viewpoint) {
      this.error(session.ws, "OBSERVE_DENIED", "当前身份没有该对局的观战权限", requestId);
      return;
    }
    if (session.observedMatchId && session.observedMatchId !== matchId) this.leaveObservedMatch(session, session.observedMatchId);
    session.observedMatchId = matchId;
    room.observe({ connectionId: session.connectionId, generation: 1 }, viewpoint, requestId);
    this.onOperationalEvent?.("info", "match.observer_joined", { matchId, viewpoint });
  }

  private leaveObservedMatch(session: ClientSession, matchId: string): void {
    this.matches.get(matchId)?.removeObserver(session.connectionId);
    if (session.observedMatchId === matchId) delete session.observedMatchId;
    this.onOperationalEvent?.("info", "match.observer_left", { matchId });
  }

  private handleMatchFinished(matchId: string): void {
    this.onOperationalEvent?.("info", "match.finished", { matchId });
    const room = this.matches.get(matchId);
    const sessions = this.matchSessions.get(matchId);
    if (room?.mode === "private" && sessions) this.rematches.offer(matchId, room.players, sessions);
    this.releaseMatch(matchId);
  }

  private releaseMatch(matchId: string): void {
    for (const session of this.matchSessions.get(matchId) ?? []) {
      if (session.matchId === matchId) {
        delete session.matchId;
        delete session.seat;
        delete session.matchGeneration;
      }
    }
    this.matches.delete(matchId);
    this.matchSessions.delete(matchId);
    this.matchGenerations.delete(matchId);
  }

  private resolveDeck(selection: DeckSelection): { deck: string[]; rushDeck: string[] } | { error: string } {
    return validateDeckSelectionV2(
      selection,
      this.catalog,
      process.env.BATTLE_V2_ENFORCE_CARD_POOL === "true",
    );
  }

  private removeWaiting(session: ClientSession): void {
    this.pendingRanked.delete(session);
    this.rematches.leave(session);
    for (let index = this.queue.length - 1; index >= 0; index -= 1) {
      if (this.queue[index].session === session) this.queue.splice(index, 1);
    }
    for (const [code, entry] of this.privateRooms) {
      if (entry.session === session) this.privateRooms.delete(code);
    }
  }

  private matchConnection(session: ClientSession): ConnectionBindingV2 | null {
    return session.matchGeneration === undefined
      ? null
      : { connectionId: session.connectionId, generation: session.matchGeneration };
  }

  private error(ws: WebSocket, code: string, message: string, requestId?: string): void {
    this.send(ws, {
      type: "ERROR_V2",
      protocolVersion: PROTOCOL_VERSION_V2,
      code,
      message,
      requestId,
    });
  }

  private send(ws: WebSocket, message: ServerMessageV2): void {
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message));
  }
}
