import { randomBytes } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import {
  type AcceptedJournalEntryV2,
  type CardDatabase,
  type CreateGameInputV2,
  type GameStateV2,
  type PlayerIndex,
} from "@hero-rush/game-core";
import {
  EVENT_SCHEMA_VERSION_V2,
  PROTOCOL_VERSION_V2,
  STATE_SCHEMA_VERSION_V2,
  type GameCommandEnvelopeV2Message,
  type ServerMessageV2,
} from "@hero-rush/protocol";
import type { ConnectionBindingV2, ConnectionPortV2 } from "../ports/connectionPortV2.js";
import { GameCoreKernelPortV2, type KernelPortV2 } from "../ports/kernelPortV2.js";
import type {
  MatchPersistencePortV2,
  PersistedCommandResultV2,
  RejectedCommandRecordV2,
} from "../ports/matchPersistencePortV2.js";
import type { RecoveredMatchV2 } from "../recovery/recoverMatchV2.js";
import { persistedCommandKeyV2 } from "../recovery/recoverMatchV2.js";
import {
  CURRENT_MATCH_RECOVERY_VERSIONS_V2,
  MATCH_RECOVERY_CONTRACT_V2,
} from "../recovery/recoveryContractV2.js";
import type { MatchParticipant } from "../types.js";
import {
  buildFinalizeMatchRecordV2,
  type FinalizeMatchRecordV2,
  type MatchFinishReasonV2,
} from "../facts/matchFactsV2.js";

type MatchModeV2 = "casual" | "ranked" | "private";
export type MatchTransactionPhaseV2 =
  | "serial"
  | "connection"
  | "dedupe"
  | "revision"
  | "kernel"
  | "persistence"
  | "commit"
  | "projection"
  | "broadcast";

export class MatchRoomV2 {
  readonly id: string;
  readonly players: [MatchParticipant, MatchParticipant];
  readonly mode: MatchModeV2;
  private readonly persistence: MatchPersistencePortV2;
  private readonly connections: ConnectionPortV2;
  private readonly kernel: KernelPortV2;
  private readonly input: CreateGameInputV2;
  private readonly disconnectGraceMs: number;
  private readonly disconnectTimers: [ReturnType<typeof setTimeout> | null, ReturnType<typeof setTimeout> | null] = [null, null];
  private recoveryTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly onFinished?: (matchId: string) => void;
  private readonly onTransactionPhase?: (phase: MatchTransactionPhaseV2, commandId: string) => void;
  private state: GameStateV2;
  private ended = false;
  private shuttingDown = false;
  private processing: Promise<void>;
  private initializationError: Error | null = null;
  private frozenReason: string | null = null;
  private readonly processedCommands = new Map<string, PersistedCommandResultV2>();
  private readonly journal: AcceptedJournalEntryV2[] = [];

  constructor(options: {
    id: string;
    mode: MatchModeV2;
    catalog: CardDatabase;
    players: [MatchParticipant, MatchParticipant];
    persistence: MatchPersistencePortV2;
    connections: ConnectionPortV2;
    kernel?: KernelPortV2;
    seed?: string;
    cardDataVersion?: string;
    engineVersion?: string;
    disconnectGraceMs?: number;
    onFinished?: (matchId: string) => void;
    onTransactionPhase?: (phase: MatchTransactionPhaseV2, commandId: string) => void;
    recovery?: RecoveredMatchV2;
    recoveryGraceMs?: number;
  }) {
    this.id = options.id;
    this.mode = options.mode;
    this.players = options.players;
    this.persistence = options.persistence;
    this.connections = options.connections;
    this.kernel = options.kernel ?? new GameCoreKernelPortV2();
    this.disconnectGraceMs = options.disconnectGraceMs ?? 90_000;
    this.onFinished = options.onFinished;
    this.onTransactionPhase = options.onTransactionPhase;
    const seed = options.seed ?? randomBytes(16).toString("hex");
    this.input = options.recovery?.input ?? {
      matchId: this.id,
      seed,
      cardDefinitions: options.catalog.cards,
      cardDataVersion: options.cardDataVersion ?? MATCH_RECOVERY_CONTRACT_V2.cardDataVersion,
      engineVersion: options.engineVersion ?? MATCH_RECOVERY_CONTRACT_V2.engineVersion,
      players: [
        { name: this.players[0].name, mainDeck: this.players[0].deck, rushDeck: this.players[0].rushDeck },
        { name: this.players[1].name, mainDeck: this.players[1].deck, rushDeck: this.players[1].rushDeck },
      ],
    };
    if (options.recovery) {
      this.state = this.kernel.checkpoint(options.recovery.state);
      this.journal.push(...structuredClone(options.recovery.journal));
      for (const result of options.recovery.processedCommands) {
        this.processedCommands.set(persistedCommandKeyV2(result.seat, result.commandId), structuredClone(result));
      }
      this.processing = Promise.resolve();
      const recoveryGraceMs = options.recoveryGraceMs ?? MATCH_RECOVERY_CONTRACT_V2.recoveryWindowMs;
      this.recoveryTimer = setTimeout(() => {
        this.processing = this.processing.then(() => this.finish(null, "recovery_timeout"));
      }, Math.max(0, recoveryGraceMs));
      this.recoveryTimer.unref();
      return;
    }
    this.state = this.kernel.create(this.input);
    const initialStateHash = this.kernel.hash(this.state);
    this.processing = this.persistence.createMatch({
      matchId: this.id,
      mode: this.mode,
      seed,
      players: [
        {
          userId: this.players[0].userId,
          name: this.players[0].name,
          mainDeck: [...this.players[0].deck],
          rushDeck: [...this.players[0].rushDeck],
        },
        {
          userId: this.players[1].userId,
          name: this.players[1].name,
          mainDeck: [...this.players[1].deck],
          rushDeck: [...this.players[1].rushDeck],
        },
      ],
      setup: {
        matchId: this.input.matchId,
        seed: this.input.seed,
        cardDataVersion: this.input.cardDataVersion,
        engineVersion: this.input.engineVersion,
        players: structuredClone(this.input.players),
      },
      initialState: this.state,
      recoveryVersions: CURRENT_MATCH_RECOVERY_VERSIONS_V2,
      initialStateHash,
    }).catch((error: unknown) => {
      this.initializationError = error instanceof Error ? error : new Error("V2 对局初始化持久化失败");
    });
  }

  get currentRevision(): number {
    return this.state.revision;
  }

  get isEnded(): boolean {
    return this.ended;
  }

  get isFrozen(): boolean {
    return this.frozenReason !== null;
  }

  get snapshot(): GameStateV2 {
    return this.kernel.checkpoint(this.state);
  }

  get journalSnapshot(): AcceptedJournalEntryV2[] {
    return structuredClone(this.journal);
  }

  get replayInput(): CreateGameInputV2 {
    return structuredClone(this.input);
  }

  findSeat(userId: string): PlayerIndex | null {
    const seat = this.players.findIndex((player) => player.userId === userId);
    return seat === 0 || seat === 1 ? seat : null;
  }

  async sendInitial(): Promise<void> {
    await this.whenIdle();
    if (this.initializationError) {
      for (const seat of [0, 1] as const) {
        this.sendTo(seat, {
          type: "ERROR_V2",
          protocolVersion: PROTOCOL_VERSION_V2,
          code: "PERSISTENCE_FAILED",
          message: "V2 对局初始化未能可靠保存，请重新匹配",
        });
      }
      return;
    }
    const stateHash = this.kernel.hash(this.state);
    for (const seat of [0, 1] as const) {
      this.sendTo(seat, {
        type: "MATCH_FOUND_V2",
        protocolVersion: PROTOCOL_VERSION_V2,
        matchId: this.id,
        seat,
        opponentName: this.players[1 - seat].name,
        revision: this.state.revision,
        stateHash,
        stateSchemaVersion: STATE_SCHEMA_VERSION_V2,
        state: this.kernel.project(this.state, seat, stateHash),
      });
    }
  }

  enqueueCommand(
    seat: PlayerIndex,
    connection: ConnectionBindingV2,
    envelope: GameCommandEnvelopeV2Message,
  ): void {
    this.processing = this.processing.then(() => this.processCommand(seat, connection, envelope));
  }

  async whenIdle(): Promise<void> {
    await this.processing;
  }

  async resume(seat: PlayerIndex, connection: ConnectionBindingV2, requestId: string): Promise<void> {
    this.processing = this.processing.then(() => this.applyResume(seat, connection, requestId));
    await this.processing;
  }

  private async applyResume(
    seat: PlayerIndex,
    connection: ConnectionBindingV2,
    requestId: string,
  ): Promise<void> {
    const previous = this.players[seat].connection;
    if (previous && connection.generation <= previous.generation) {
      this.connections.send(connection, {
        type: "ERROR_V2",
        protocolVersion: PROTOCOL_VERSION_V2,
        code: "STALE_CONNECTION",
        message: "连接代际已经失效，请重新恢复对局",
        requestId,
      });
      return;
    }
    if (previous && previous.connectionId !== connection.connectionId && this.connections.isOpen(previous)) {
      this.connections.close(previous, 4001, "同一账号已在新连接恢复 V2 对局");
    }
    this.players[seat].connection = connection;
    if (this.recoveryTimer) clearTimeout(this.recoveryTimer);
    this.recoveryTimer = null;
    const timer = this.disconnectTimers[seat];
    if (timer) clearTimeout(timer);
    this.disconnectTimers[seat] = null;
    const stateHash = this.kernel.hash(this.state);
    this.sendTo(seat, {
      type: "RESUME_OK_V2",
      protocolVersion: PROTOCOL_VERSION_V2,
      requestId,
      matchId: this.id,
      seat,
      opponentName: this.players[1 - seat].name,
      revision: this.state.revision,
      stateHash,
      stateSchemaVersion: STATE_SCHEMA_VERSION_V2,
      state: this.kernel.project(this.state, seat, stateHash),
    });
    const opponent = seat === 0 ? 1 : 0;
    if (this.players[opponent].connection) {
      this.sendTo(opponent, {
        type: "OPPONENT_CONNECTION_V2",
        protocolVersion: PROTOCOL_VERSION_V2,
        matchId: this.id,
        connected: true,
      });
    } else {
      const graceDeadline = this.startDisconnectTimer(opponent);
      this.sendTo(seat, {
        type: "OPPONENT_CONNECTION_V2",
        protocolVersion: PROTOCOL_VERSION_V2,
        matchId: this.id,
        connected: false,
        graceDeadline,
      });
    }
  }

  disconnect(seat: PlayerIndex, connection: ConnectionBindingV2): void {
    if (this.shuttingDown || !this.sameConnection(this.players[seat].connection, connection) || this.ended) return;
    this.players[seat].connection = null;
    const graceDeadline = this.startDisconnectTimer(seat);
    this.sendTo(seat === 0 ? 1 : 0, {
      type: "OPPONENT_CONNECTION_V2",
      protocolVersion: PROTOCOL_VERSION_V2,
      matchId: this.id,
      connected: false,
      graceDeadline,
    });
  }

  surrender(seat: PlayerIndex, connection: ConnectionBindingV2): void {
    this.processing = this.processing.then(async () => {
      if (this.sameConnection(this.players[seat].connection, connection) && !this.ended) {
        await this.finish(seat === 0 ? 1 : 0, "surrender");
      }
    });
  }

  async prepareForShutdown(): Promise<void> {
    this.shuttingDown = true;
    for (const timer of this.disconnectTimers) if (timer) clearTimeout(timer);
    if (this.recoveryTimer) clearTimeout(this.recoveryTimer);
    this.recoveryTimer = null;
    this.disconnectTimers[0] = null;
    this.disconnectTimers[1] = null;
    this.players[0].connection = null;
    this.players[1].connection = null;
    await this.whenIdle();
  }

  private async processCommand(
    seat: PlayerIndex,
    connection: ConnectionBindingV2,
    envelope: GameCommandEnvelopeV2Message,
  ): Promise<void> {
    this.trace("serial", envelope.commandId);
    this.trace("connection", envelope.commandId);
    if (!this.sameConnection(this.players[seat].connection, connection)) {
      this.reject(seat, envelope, "STALE_CONNECTION", "连接代际已经失效，请重新恢复对局", connection);
      return;
    }
    if (this.ended) {
      this.reject(seat, envelope, "MATCH_ENDED", "对局已经结束");
      return;
    }
    if (this.initializationError) {
      this.reject(seat, envelope, "PERSISTENCE_FAILED", "对局尚未可靠保存，不能接受命令");
      return;
    }
    if (this.frozenReason) {
      this.reject(seat, envelope, "MATCH_FROZEN", this.frozenReason);
      return;
    }
    if (envelope.matchId !== this.id) {
      this.reject(seat, envelope, "MATCH_MISMATCH", "命令不属于当前对局");
      return;
    }
    this.trace("dedupe", envelope.commandId);
    const commandKey = persistedCommandKeyV2(seat, envelope.commandId);
    const processed = this.processedCommands.get(commandKey);
    if (processed) {
      if (
        processed.expectedRevision !== envelope.expectedRevision
        || !isDeepStrictEqual(processed.command, envelope.command)
      ) {
        this.reject(seat, envelope, "COMMAND_ID_CONFLICT", "同一 commandId 不能对应不同命令内容");
        return;
      }
      this.sendPersistedResult(seat, envelope, processed);
      return;
    }

    this.trace("revision", envelope.commandId);
    this.trace("kernel", envelope.commandId);
    const result = this.kernel.execute(this.state, {
      actor: seat,
      commandId: envelope.commandId,
      expectedRevision: envelope.expectedRevision,
      command: envelope.command,
    });
    if (!result.ok) {
      await this.persistRejectedAndSend(seat, envelope, result.code, result.message, result.stateHash);
      return;
    }

    const journalEntry: AcceptedJournalEntryV2 = {
      actor: seat,
      commandId: envelope.commandId,
      expectedRevision: envelope.expectedRevision,
      command: envelope.command,
      stateHash: result.stateHash,
    };
    const nextJournal = [...this.journal, journalEntry];
    const terminal = result.state.status === "finished"
      ? this.buildFinalization(result.state, result.stateHash, nextJournal, result.state.winner, "game_rule")
      : undefined;
    try {
      this.trace("persistence", envelope.commandId);
      const outcome = await this.persistence.appendEvent({
        ...journalEntry,
        stateHash: result.stateHash,
        matchId: this.id,
        seat,
        actorUserId: this.players[seat].userId,
        revision: result.state.revision,
        events: result.events,
        state: result.state,
        checkpoint: (this.journal.length + 1) % MATCH_RECOVERY_CONTRACT_V2.checkpointInterval === 0
          ? {
              matchId: this.id,
              revision: result.state.revision,
              snapshotVersion: MATCH_RECOVERY_CONTRACT_V2.snapshotVersion,
              stateHash: result.stateHash,
              state: result.state,
            }
          : undefined,
        terminal,
      });
      if (!outcome.result.accepted || outcome.result.stateHash !== result.stateHash) {
        this.freeze(`命令 ${envelope.commandId} 的持久化结果与内核结果冲突`);
        this.reject(seat, envelope, "PERSISTENCE_CONFLICT", this.frozenReason!);
        return;
      }
      this.processedCommands.set(commandKey, structuredClone(outcome.result));
    } catch (error) {
      console.error(`[MatchV2 ${this.id}] journal 持久化失败`, error);
      this.freeze("持久化结果不确定，对局已安全冻结，等待恢复核验");
      this.reject(seat, envelope, "PERSISTENCE_FAILED", this.frozenReason ?? "对局已安全冻结");
      return;
    }

    this.trace("commit", envelope.commandId);
    this.state = result.state;
    this.journal.push(journalEntry);
    this.trace("projection", envelope.commandId);
    for (const targetSeat of [0, 1] as const) {
      this.sendState(
        targetSeat,
        result.events,
        targetSeat === seat ? envelope.commandId : undefined,
      );
    }
    this.trace("broadcast", envelope.commandId);
    if (terminal) this.completeFinalization(terminal);
  }

  private sendPersistedResult(
    seat: PlayerIndex,
    envelope: GameCommandEnvelopeV2Message,
    persisted: PersistedCommandResultV2,
  ): void {
    if (!persisted.accepted) {
      this.reject(
        seat,
        envelope,
        persisted.code ?? "COMMAND_REJECTED",
        persisted.message ?? "命令此前已被拒绝",
      );
      return;
    }
    const stateHash = this.kernel.hash(this.state);
    this.sendTo(seat, {
      type: "COMMAND_ACCEPTED_V2",
      protocolVersion: PROTOCOL_VERSION_V2,
      requestId: envelope.requestId,
      matchId: this.id,
      commandId: envelope.commandId,
      revision: this.state.revision,
      stateHash,
      stateSchemaVersion: STATE_SCHEMA_VERSION_V2,
      eventSchemaVersion: EVENT_SCHEMA_VERSION_V2,
      events: [],
      state: this.kernel.project(this.state, seat, stateHash),
    });
  }

  private async persistRejectedAndSend(
    seat: PlayerIndex,
    envelope: GameCommandEnvelopeV2Message,
    code: string,
    message: string,
    stateHash: string,
  ): Promise<void> {
    const record: RejectedCommandRecordV2 = {
      matchId: this.id,
      seat,
      actorUserId: this.players[seat].userId,
      commandId: envelope.commandId,
      expectedRevision: envelope.expectedRevision,
      command: envelope.command,
      accepted: false,
      revision: this.state.revision,
      stateHash,
      events: [],
      code,
      message,
    };
    try {
      const outcome = await this.persistence.recordRejectedCommand(record);
      const persisted = outcome.result;
      if (persisted.accepted) {
        this.freeze(`命令 ${envelope.commandId} 的拒绝结果与已持久化接受结果冲突`);
        this.reject(seat, envelope, "PERSISTENCE_CONFLICT", this.frozenReason!);
        return;
      }
      this.processedCommands.set(
        persistedCommandKeyV2(seat, envelope.commandId),
        structuredClone(persisted),
      );
      this.reject(seat, envelope, persisted.code ?? code, persisted.message ?? message);
    } catch (error) {
      console.error(`[MatchV2 ${this.id}] 拒绝结果持久化失败`, error);
      this.freeze("命令结果持久化状态不确定，对局已安全冻结");
      this.reject(seat, envelope, "PERSISTENCE_FAILED", this.frozenReason ?? "对局已安全冻结");
    }
  }

  private reject(
    seat: PlayerIndex,
    envelope: GameCommandEnvelopeV2Message,
    code: string,
    message: string,
    connection?: ConnectionBindingV2,
  ): void {
    this.sendToConnection(connection ?? this.players[seat].connection, {
      type: "COMMAND_REJECTED_V2",
      protocolVersion: PROTOCOL_VERSION_V2,
      requestId: envelope.requestId,
      matchId: this.id,
      commandId: envelope.commandId,
      currentRevision: this.state.revision,
      stateHash: this.kernel.hash(this.state),
      code,
      message,
    });
  }

  private sendState(
    seat: PlayerIndex,
    events: unknown[],
    acceptedCommandId?: string,
  ): void {
    const stateHash = this.kernel.hash(this.state);
    this.sendTo(seat, {
      type: "STATE_UPDATED_V2",
      protocolVersion: PROTOCOL_VERSION_V2,
      matchId: this.id,
      revision: this.state.revision,
      stateHash,
      stateSchemaVersion: STATE_SCHEMA_VERSION_V2,
      eventSchemaVersion: EVENT_SCHEMA_VERSION_V2,
      events,
      state: this.kernel.project(this.state, seat, stateHash),
      acceptedCommandId,
    });
  }

  private sendTo(seat: PlayerIndex, message: ServerMessageV2): void {
    this.sendToConnection(this.players[seat].connection, message);
  }

  private sendToConnection(connection: ConnectionBindingV2 | null, message: ServerMessageV2): void {
    if (connection && this.connections.isOpen(connection)) this.connections.send(connection, message);
  }

  private sameConnection(
    current: ConnectionBindingV2 | null,
    candidate: ConnectionBindingV2,
  ): boolean {
    return current?.connectionId === candidate.connectionId && current.generation === candidate.generation;
  }

  private trace(phase: MatchTransactionPhaseV2, commandId: string): void {
    this.onTransactionPhase?.(phase, commandId);
  }

  private freeze(reason: string): void {
    this.frozenReason = reason;
  }

  private startDisconnectTimer(seat: PlayerIndex): number {
    const existing = this.disconnectTimers[seat];
    if (existing) clearTimeout(existing);
    const graceDeadline = Date.now() + this.disconnectGraceMs;
    this.disconnectTimers[seat] = setTimeout(() => {
      if (!this.players[seat].connection && !this.ended && !this.shuttingDown) {
        this.processing = this.processing.then(() => this.finish(seat === 0 ? 1 : 0, "disconnect_timeout"));
      }
    }, this.disconnectGraceMs);
    this.disconnectTimers[seat]?.unref();
    return graceDeadline;
  }

  private async finish(
    winner: PlayerIndex | null,
    reason: Exclude<MatchFinishReasonV2, "game_rule">,
  ): Promise<void> {
    if (this.ended) return;
    const stateHash = this.kernel.hash(this.state);
    const finalization = this.buildFinalization(
      this.state,
      stateHash,
      this.journal,
      winner,
      reason,
    );
    try {
      await this.persistence.finalizeMatch(finalization);
    } catch (error) {
      console.error(`[MatchV2 ${this.id}] 结束状态持久化失败`, error);
      return;
    }
    this.completeFinalization(finalization);
  }

  private buildFinalization(
    state: GameStateV2,
    stateHash: string,
    journal: AcceptedJournalEntryV2[],
    winner: PlayerIndex | null,
    reason: MatchFinishReasonV2,
  ): FinalizeMatchRecordV2 {
    return buildFinalizeMatchRecordV2({
      matchId: this.id,
      mode: this.mode,
      players: [
        {
          userId: this.players[0].userId,
          name: this.players[0].name,
          mainDeck: this.players[0].deck,
          rushDeck: this.players[0].rushDeck,
        },
        {
          userId: this.players[1].userId,
          name: this.players[1].name,
          mainDeck: this.players[1].deck,
          rushDeck: this.players[1].rushDeck,
        },
      ],
      state,
      stateHash,
      journal,
      winnerSeat: winner,
      reason,
    });
  }

  private completeFinalization(record: FinalizeMatchRecordV2): void {
    if (this.ended) return;
    this.ended = true;
    for (const timer of this.disconnectTimers) if (timer) clearTimeout(timer);
    if (this.recoveryTimer) clearTimeout(this.recoveryTimer);
    this.recoveryTimer = null;
    for (const seat of [0, 1] as const) {
      this.sendTo(seat, {
        type: "MATCH_ENDED_V2",
        protocolVersion: PROTOCOL_VERSION_V2,
        matchId: this.id,
        winner: record.winnerSeat,
        reason: record.reason,
      });
    }
    this.onFinished?.(this.id);
  }
}
