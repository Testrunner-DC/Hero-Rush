import { StudyTracker } from "../facts/cardStudy.js";
import { feedbackContext } from "@hero-rush/protocol";
import { rankedActionLimitMs, ThinkingClockV2 } from "./ThinkingClockV2.js";
import { randomBytes, randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import {
  type AcceptedJournalEntryV2,
  type CardDatabase,
  type CreateGameInputV2,
  type GameStateV2,
  type GameEventV2,
  type PlayerIndex,
} from "@hero-rush/game-core";
import {
  PROTOCOL_VERSION_V2,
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
import {publicBoardV2} from "@hero-rush/protocol";
import { observerSnapshotV2, observerUpdateV2, playerSnapshotV2, playerUpdateV2 } from "../access/receiverStateV2.js";
import type { OperationalContextV2, OperationalLevelV2 } from "../operations/telemetryV2.js";
import type { RankedDeckClassificationV2 } from "../matchmaking/rankedArchetypesV2.js";

type MatchModeV2 = "casual" | "ranked" | "private";
type DisconnectGrace = { timer: ReturnType<typeof setTimeout>; deadline: number };
function sameReceipt(record: PersistedCommandResultV2, result: PersistedCommandResultV2): boolean {
  return record.matchId === result.matchId && record.seat === result.seat
    && record.actorUserId === result.actorUserId && record.commandId === result.commandId
    && record.expectedRevision === result.expectedRevision && isDeepStrictEqual(record.command, result.command)
    && record.accepted === result.accepted && record.revision === result.revision
    && record.stateHash === result.stateHash && isDeepStrictEqual(record.events, result.events)
    && record.code === result.code && record.message === result.message;
}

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
  private readonly clock: ThinkingClockV2;
  private actionTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly input: CreateGameInputV2;
  private readonly disconnectGraceMs: number;
  private readonly disconnectGrace: [DisconnectGrace | null, DisconnectGrace | null] = [null, null];
  private recoveryTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly onFinished?: (matchId: string, fact: FinalizeMatchRecordV2["fact"]) => void;
  private readonly rankedDecks?: readonly [RankedDeckClassificationV2 | null, RankedDeckClassificationV2 | null];
  private readonly onTransactionPhase?: (phase: MatchTransactionPhaseV2, commandId: string) => void;
  private readonly onOperationalEvent?: (level: OperationalLevelV2, event: string, context?: OperationalContextV2) => void;
  private state: GameStateV2;
  private ended = false;
  private shuttingDown = false;
  private processing: Promise<void>;
  eventId?: string;
  private initializationError: Error | null = null;
  private frozenReason: string | null = null;
  private lastCollectionMs?:number;
  private readonly tracker: StudyTracker;
  private readonly processedCommands = new Map<string, PersistedCommandResultV2>();
  private readonly journal: AcceptedJournalEntryV2[] = [];
  private disconnected:boolean|undefined=false;
  private readonly waitMs?:number[];
  private readonly observers = new Map<string, { connection: ConnectionBindingV2; viewpoint: "public" | "referee"; account: string; name: string; avatar?:string }>();

  constructor(options: {
    id: string;
    mode: MatchModeV2;
    catalog: CardDatabase;
    players: [MatchParticipant, MatchParticipant];
    persistence: MatchPersistencePortV2;
    connections: ConnectionPortV2;
    kernel?: KernelPortV2;
    seed?: string;
    openingOrder?: "choice" | "random";
    cardDataVersion?: string;
    engineVersion?: string;
    disconnectGraceMs?: number;
    rankedActionMs?: number;
    onFinished?: (matchId: string, fact: FinalizeMatchRecordV2["fact"]) => void;
    rankedDecks?: readonly [RankedDeckClassificationV2 | null, RankedDeckClassificationV2 | null];
    onTransactionPhase?: (phase: MatchTransactionPhaseV2, commandId: string) => void;
    onOperationalEvent?: (level: OperationalLevelV2, event: string, context?: OperationalContextV2) => void;
    recovery?: RecoveredMatchV2;
    recoveryGraceMs?: number;
    tournament?: {eventId:string; register:(matchId:string)=>Promise<void>};
    waitMs?:number[];
  }) {
    this.eventId=options.tournament?.eventId;
    this.waitMs=options.waitMs;
    this.tracker=new StudyTracker(options.recovery?.state.revision,options.recovery?.study);
    if(options.recovery)this.disconnected=undefined;
    this.id = options.id;
    this.mode = options.mode;
    this.players = options.players;
    this.clock = new ThinkingClockV2(Boolean(options.recovery),
      this.mode === "ranked" ? options.rankedActionMs ?? rankedActionLimitMs() : 0);
    this.persistence = options.persistence;
    this.connections = options.connections;
    this.kernel = options.kernel ?? new GameCoreKernelPortV2();
    this.disconnectGraceMs = options.disconnectGraceMs ?? 90_000;
    this.onFinished = options.onFinished;
    this.rankedDecks = options.rankedDecks;
    this.onTransactionPhase = options.onTransactionPhase;
    this.onOperationalEvent = options.onOperationalEvent;
    const seed = options.seed ?? randomBytes(16).toString("hex");
    this.input = options.recovery?.input ?? {
      matchId: this.id,
      seed,
      ...(options.openingOrder && { openingOrder: options.openingOrder }),
      cardDefinitions: options.catalog.cards,
      cardDataVersion: options.cardDataVersion ?? MATCH_RECOVERY_CONTRACT_V2.cardDataVersion,
      engineVersion: options.engineVersion ?? MATCH_RECOVERY_CONTRACT_V2.engineVersion,
      players: [
        { ...(this.players[0].look&&{look:this.players[0].look}), name: this.players[0].name, mainDeck: this.players[0].deck, rushDeck: this.players[0].rushDeck },
        { ...(this.players[1].look&&{look:this.players[1].look}), name: this.players[1].name, mainDeck: this.players[1].deck, rushDeck: this.players[1].rushDeck },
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
        this.processing = this.processing.then(() => {
          if (this.recoveryTimer) return this.finish(null, "recovery_timeout");
        });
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
        ...(this.input.openingOrder && { openingOrder: this.input.openingOrder }),
        cardDataVersion: this.input.cardDataVersion,
        engineVersion: this.input.engineVersion,
        players: structuredClone(this.input.players),
      },
      initialState: this.state,
      recoveryVersions: CURRENT_MATCH_RECOVERY_VERSIONS_V2,
      initialStateHash,
    }).then(async()=>{
      if(!options.tournament)return;
      try { await options.tournament.register(this.id); }
      catch (error) {
        await this.persistence.quarantineMatch(this.id,"Tournament table registration failed");
        throw error;
      }
    }).catch((error: unknown) => {
      this.initializationError = error instanceof Error ? error : new Error("V2 对局初始化持久化失败");
      this.operational("error", "match.initialization_persistence_failed", { error: this.initializationError.message });
    });
  }

  private judgePause=false;

  broadcastBoard(){
    return publicBoardV2(this.kernel.projectObserver(this.state,"public",this.kernel.hash(this.state)));
  }

  judge(paused:boolean,commit:()=>Promise<void>){
    const op=this.processing.then(async()=>{
      if(this.ended||this.frozenReason||this.shuttingDown)throw Error("table unavailable");
      await commit();
      this.judgePause=paused;
      if(paused)this.clearRoomTimers();
      this.syncClock();
      const hash=this.kernel.hash(this.state);
      for(const seat of [0,1] as const){
        if(!paused&&!this.players[seat].connection)this.ensureDisconnectTimer(seat);
        this.sendState(seat,[],hash);
      }
    });
    this.processing=op.catch(()=>{});
    return op;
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

  get observerCount(): number {
    return this.spectators().names.length;
  }

  get snapshot(): GameStateV2 {
    return this.kernel.checkpoint(this.state);
  }

  feedbackPoints(userId: string) {
    if (this.findSeat(userId) === null) return null;
    // Journal order survives reconnect and excludes failed commands.
    const batches = this.journal.map(entry =>
      this.processedCommands.get(persistedCommandKeyV2(entry.actor, entry.commandId))!.events);
    return feedbackContext(this.state.match, batches);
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

  private async onClockExpired(running: PlayerIndex) {
    if (this.state.flow.kind !== "SETUP_ORDER") return this.finish(running === 0 ? 1 : 0, "action_timeout");
    const connection = this.players[running].connection;
    if (!connection || this.shuttingDown) return;
    const id = randomUUID();
    // One durable command through the same serialized path as a manual choice.
    await this.processCommand(running, connection, {
      protocolVersion: PROTOCOL_VERSION_V2, matchId: this.id, expectedRevision: this.state.revision,
      commandId: id, requestId: id, command: { type: "CHOOSE_ORDER", order: "first" },
    });
  }

  private syncClock(enabled = true) {
    if (this.actionTimer) clearTimeout(this.actionTimer);
    this.actionTimer = null;
    this.clock.sync(this.state, enabled && !this.judgePause && !this.shuttingDown && !this.ended && !this.frozenReason
      && this.players.every(player => player.connection !== null));
    const { running, actionRemainingMs } = this.clock.read();
    if (running === null || actionRemainingMs === undefined) return;
    const timer = setTimeout(() => {
      // Serialize with command persistence. A command already in the queue can
      // legitimately hand priority to the opponent before this callback runs.
      this.processing = this.processing.then(async () => {
        if (this.actionTimer !== timer) return;
        if (this.clock.read().actionRemainingMs !== 0) return this.syncClock();
        await this.onClockExpired(running);
      });
    }, actionRemainingMs);
    timer.unref();
    this.actionTimer = timer;
  }

  async sendInitial(previousMatchId?: string): Promise<boolean> {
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
      return false;
    }
    const stateHash = this.kernel.hash(this.state);
    this.syncClock();
    for (const seat of [0, 1] as const) {
      this.sendTo(seat, {
        type: "MATCH_FOUND_V2",
        eventId:this.eventId,
        clock: this.clock.read(),
        ...(previousMatchId ? { previousMatchId } : {}),
        protocolVersion: PROTOCOL_VERSION_V2,
        matchId: this.id,
        seat,
        opponentName: this.players[1 - seat].name,
        ...playerSnapshotV2(this.kernel, this.state, stateHash, seat),
      });
    }
    return true;
  }

  enqueueCommand(
    seat: PlayerIndex,
    connection: ConnectionBindingV2,
    envelope: GameCommandEnvelopeV2Message,
  ): void {
    // Check at admission as well, even when a delayed event loop has not yet
    // dispatched the timeout. Commands received before expiry keep their order.
    const expired = this.clock.read().actionRemainingMs === 0 ? this.actionTimer : null;
    this.processing = this.processing.then(async () => {
      if (expired && expired === this.actionTimer) {
        const { running } = this.clock.read();
        if (running !== null) return this.onClockExpired(running);
      }
      const startedAt = performance.now();
      this.lastCollectionMs=undefined;
      const revisionBefore = this.state.revision;
      try {
        await this.processCommand(seat, connection, envelope);
      } finally {
        this.operational("info", "match.command_completed", {
          commandId: envelope.commandId,
          accepted: this.state.revision > revisionBefore,
          collectionMs:this.lastCollectionMs,
          durationMs: Number((performance.now() - startedAt).toFixed(3)),
          revision: this.state.revision,
        });
      }
    });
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
    // A socket can close while a previous command is still being persisted.
    if (!this.connections.isOpen(connection)) {
      if (previous?.connectionId === connection.connectionId) this.disconnect(seat, previous);
      return;
    }
    if (this.ended || this.shuttingDown) {
      this.sendToConnection(connection, {
        type: "ERROR_V2",
        protocolVersion: PROTOCOL_VERSION_V2,
        code: "RESUME_DENIED",
        message: "没有可恢复的 V2 对局",
        requestId,
      });
      return;
    }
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
    this.clearDisconnectTimer(seat);
    this.syncClock();
    const stateHash = this.kernel.hash(this.state);
    this.sendTo(seat, {
      type: "RESUME_OK_V2",
      eventId:this.eventId,
      clock: this.clock.read(),
      protocolVersion: PROTOCOL_VERSION_V2,
      requestId,
      matchId: this.id,
      seat,
      opponentName: this.players[1 - seat].name,
      ...playerSnapshotV2(this.kernel, this.state, stateHash, seat),
    });
    if (this.observers.size) this.sendTo(seat,this.spectators());
    const opponent = seat === 0 ? 1 : 0;
    if (this.players[opponent].connection) {
      this.sendTo(opponent, {
        type: "OPPONENT_CONNECTION_V2",
        clock: this.clock.read(),
        protocolVersion: PROTOCOL_VERSION_V2,
        matchId: this.id,
        connected: true,
      });
    } else {
      const graceDeadline = this.ensureDisconnectTimer(opponent);
      this.sendTo(seat, {
        type: "OPPONENT_CONNECTION_V2",
        clock: this.clock.read(),
        protocolVersion: PROTOCOL_VERSION_V2,
        matchId: this.id,
        connected: false,
        graceDeadline,
        graceRemainingMs: Math.max(0, graceDeadline - Date.now()),
      });
    }
  }

  disconnect(seat: PlayerIndex, connection: ConnectionBindingV2): void {
    if (this.shuttingDown || !this.sameConnection(this.players[seat].connection, connection) || this.ended) return;
    this.disconnected=true;
    // A socket close after the budget is exhausted cannot convert a loss into
    // disconnect grace. A previously queued commit may still change priority.
    const { running, actionRemainingMs } = this.clock.read();
    if (this.state.flow.kind !== "SETUP_ORDER" && running !== null && actionRemainingMs === 0) {
      const revision = this.state.revision;
      this.processing = this.processing.then(() => {
        if (revision === this.state.revision && !this.shuttingDown) {
          return this.finish(running === 0 ? 1 : 0, "action_timeout");
        }
      });
    }
    this.players[seat].connection = null;
    this.syncClock();
    const graceDeadline = this.ensureDisconnectTimer(seat);
    this.sendTo(seat === 0 ? 1 : 0, {
      type: "OPPONENT_CONNECTION_V2",
      clock: this.clock.read(),
      protocolVersion: PROTOCOL_VERSION_V2,
      matchId: this.id,
      connected: false,
      graceDeadline,
      graceRemainingMs: Math.max(0, graceDeadline - Date.now()),
    });
  }

  surrender(seat: PlayerIndex, connection: ConnectionBindingV2): void {
    this.processing = this.processing.then(async () => {
      if (!this.judgePause && this.sameConnection(this.players[seat].connection, connection) && !this.ended) {
        await this.finish(seat === 0 ? 1 : 0, "surrender");
      }
    });
  }

  observe(connection: ConnectionBindingV2, viewpoint: "public" | "referee", requestId: string,
      identity: {account:string; name:string; avatar?:string} = {account:connection.connectionId,name:"Viewer"}): void {
    this.observers.set(connection.connectionId, { connection, viewpoint, ...identity });
    const stateHash = this.kernel.hash(this.state);
    this.sendToConnection(connection, {
      type: "OBSERVE_OK_V2",
      protocolVersion: PROTOCOL_VERSION_V2,
      requestId,
      matchId: this.id,
      ...observerSnapshotV2(this.kernel, this.state, stateHash, viewpoint),
    });
    this.notifyViewers();
  }

  removeObserver(connectionId: string): void {
    if (this.observers.delete(connectionId)) this.notifyViewers();
  }

  publicAvatars():[string|null,string|null]{
    return [this.state.players[0].appearance?.avatar??null,this.state.players[1].appearance?.avatar??null];
  }

  private spectators() {
    // Deduplicate tabs; never expose the account or collection.
    const distinct = new Map<string,{name:string;avatar?:string}>();
    for (const {account,name,avatar} of this.observers.values()) distinct.set(account,{name,avatar});
    const people=[...distinct.values()];
    return {type:"SPECTATORS_V2", protocolVersion:PROTOCOL_VERSION_V2, matchId:this.id,
      names:people.map(p=>p.name), ...(people.some(p=>p.avatar)&&{avatars:people.map(p=>p.avatar??null)})} as const;
  }

  private notifyViewers() {
    const message = this.spectators();
    this.sendTo(0,message);
    this.sendTo(1,message);
    for (const {connection} of this.observers.values()) this.sendToConnection(connection,message);
  }

  async prepareForShutdown(): Promise<void> {
    this.shuttingDown = true;
    this.syncClock(false);
    this.clearRoomTimers();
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
    if(this.judgePause)return this.reject(seat,envelope,"MATCH_FROZEN","本桌已由裁判暂停");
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
    this.syncClock(false);
    const collectStart=performance.now();
    this.tracker.accept(this.state,result.state,result.events,envelope.command);
    this.lastCollectionMs=Number((performance.now()-collectStart).toFixed(4));
    const nextJournal = [...this.journal, journalEntry];
    const terminal = result.state.status === "finished"
      ? this.buildFinalization(result.state, result.stateHash, nextJournal, result.state.winner, "game_rule")
      : undefined;
    try {
      this.trace("persistence", envelope.commandId);
      const receipt: PersistedCommandResultV2 = {
        commandId: envelope.commandId,
        command: envelope.command,
        expectedRevision: envelope.expectedRevision,
        accepted: true,
        stateHash: result.stateHash,
        matchId: this.id,
        seat,
        actorUserId: this.players[seat].userId,
        revision: result.state.revision,
        events: result.events,
      };
      const outcome = await this.persistence.appendEvent({
        ...receipt,
        actor: seat,
        state: result.state,
        checkpoint: (this.journal.length + 1) % MATCH_RECOVERY_CONTRACT_V2.checkpointInterval === 0
          ? {
              matchId: this.id,
              revision: result.state.revision,
              study: structuredClone(this.tracker.data),
              snapshotVersion: MATCH_RECOVERY_CONTRACT_V2.snapshotVersion,
              stateHash: result.stateHash,
              state: result.state,
            }
          : undefined,
        terminal,
      });
      if (!sameReceipt(receipt, outcome.result)) {
        this.freeze(`命令 ${envelope.commandId} 的持久化结果与内核结果冲突`, seat);
        this.reject(seat, envelope, "PERSISTENCE_CONFLICT", this.frozenReason!);
        return;
      }
      this.processedCommands.set(commandKey, structuredClone(outcome.result));
    } catch (error) {
      this.operational("error", "match.command_persistence_failed", { commandId: envelope.commandId, error: error instanceof Error ? error.message : "unknown" });
      this.freeze("持久化结果不确定，对局已安全冻结，等待恢复核验", seat);
      this.reject(seat, envelope, "PERSISTENCE_FAILED", this.frozenReason ?? "对局已安全冻结");
      return;
    }

    this.trace("commit", envelope.commandId);
    this.state = result.state;
    this.syncClock();
    this.journal.push(journalEntry);
    this.trace("projection", envelope.commandId);
    for (const targetSeat of [0, 1] as const) {
      this.sendState(
        targetSeat,
        result.events,
        result.stateHash,
        targetSeat === seat ? envelope.commandId : undefined,
      );
    }
    this.sendObserverState(result.events, result.stateHash);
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
      clock: this.clock.read(),
      protocolVersion: PROTOCOL_VERSION_V2,
      requestId: envelope.requestId,
      matchId: this.id,
      commandId: envelope.commandId,
      ...playerUpdateV2(this.kernel, this.state, stateHash, seat, []),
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
      if (!sameReceipt(record, persisted)) {
        this.freeze(`命令 ${envelope.commandId} 的拒绝结果与持久化记录冲突`, seat);
        this.reject(seat, envelope, "PERSISTENCE_CONFLICT", this.frozenReason!);
        return;
      }
      this.processedCommands.set(
        persistedCommandKeyV2(seat, envelope.commandId),
        structuredClone(persisted),
      );
      this.reject(seat, envelope, persisted.code ?? code, persisted.message ?? message);
    } catch (error) {
      this.operational("error", "match.rejection_persistence_failed", { commandId: envelope.commandId, error: error instanceof Error ? error.message : "unknown" });
      this.freeze("命令结果持久化状态不确定，对局已安全冻结", seat);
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
      clock: this.clock.read(),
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
    events: GameEventV2[],
    stateHash: string,
    acceptedCommandId?: string,
  ): void {
    const connection = this.players[seat].connection;
    if (!connection || !this.connections.isOpen(connection)) return;
    this.connections.send(connection, {
      type: "STATE_UPDATED_V2",
      clock: this.clock.read(),
      protocolVersion: PROTOCOL_VERSION_V2,
      matchId: this.id,
      ...playerUpdateV2(this.kernel, this.state, stateHash, seat, events),
      acceptedCommandId,
    });
  }

  private sendTo(seat: PlayerIndex, message: ServerMessageV2): void {
    this.sendToConnection(this.players[seat].connection, message);
  }

  private sendObserverState(events: GameEventV2[], stateHash: string): void {
    if (!this.observers.size) return;
    // One payload per permission level, scoped only to this committed revision.
    const messages = new Map<"public" | "referee", ServerMessageV2>();
    for (const observer of this.observers.values()) {
      if (!this.connections.isOpen(observer.connection)) continue;
      let message = messages.get(observer.viewpoint);
      if (!message) {
        message = {
          type: "OBSERVED_STATE_UPDATED_V2",
          protocolVersion: PROTOCOL_VERSION_V2,
          matchId: this.id,
          ...observerUpdateV2(this.kernel, this.state, stateHash, observer.viewpoint, events),
        };
        messages.set(observer.viewpoint, message);
      }
      this.connections.send(observer.connection, message);
    }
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

  private freeze(reason: string, rejectedSeat?: PlayerIndex): void {
    this.frozenReason = reason;
    this.syncClock(false);
    for (const seat of [0, 1] as const) {
      if (seat === rejectedSeat) continue;
      this.sendTo(seat, {
        type: "ERROR_V2", protocolVersion: PROTOCOL_VERSION_V2, matchId: this.id, clock: this.clock.read(),
        code: "PERSISTENCE_FAILED", message: "对局保存尚未确认，已暂停",
      });
    }
    this.operational("error", "match.frozen", { reason });
  }

  private operational(level: OperationalLevelV2, event: string, context: OperationalContextV2 = {}): void {
    this.onOperationalEvent?.(level, event, { matchId: this.id, ...context });
  }

  private clearDisconnectTimer(seat: PlayerIndex): void {
    const grace = this.disconnectGrace[seat];
    if (grace) clearTimeout(grace.timer);
    this.disconnectGrace[seat] = null;
  }

  private clearRoomTimers(): void {
    this.clearDisconnectTimer(0);
    this.clearDisconnectTimer(1);
    if (this.recoveryTimer) clearTimeout(this.recoveryTimer);
    this.recoveryTimer = null;
  }

  private ensureDisconnectTimer(seat: PlayerIndex): number {
    if(this.judgePause)return Date.now()+this.disconnectGraceMs;
    const existing = this.disconnectGrace[seat];
    if (existing) return existing.deadline;
    const deadline = Date.now() + this.disconnectGraceMs;
    const timer = setTimeout(() => {
      // A resume already queued before expiry cancels this particular absence.
      this.processing = this.processing.then(() => {
        if (this.disconnectGrace[seat]?.timer !== timer || this.players[seat].connection) return;
        this.disconnectGrace[seat] = null;
        return this.finish(seat === 0 ? 1 : 0, "disconnect_timeout");
      });
    }, this.disconnectGraceMs);
    timer.unref();
    this.disconnectGrace[seat] = { timer, deadline };
    return deadline;
  }

  private async finish(
    winner: PlayerIndex | null,
    reason: Exclude<MatchFinishReasonV2, "game_rule">,
  ): Promise<void> {
    if (this.ended || this.frozenReason || this.initializationError) return;
    this.syncClock(false);
    const stateHash = this.kernel.hash(this.state);
    const finalization = this.buildFinalization(
      this.state,
      stateHash,
      this.journal,
      winner,
      reason,
    );
    // A lost receipt can follow a successful transaction. The same fact (including
    // its original finishedAt) is idempotent in both persistence adapters.
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        await this.persistence.finalizeMatch(finalization);
      } catch (error) {
        this.operational(attempt === 1 ? "warn" : "error", "match.finalization_persistence_failed", {
          error: error instanceof Error ? error.message : "unknown",
        });
        if (attempt === 1) continue;
        const message = "对局结果未能确认，房间已冻结，等待恢复核验";
        this.freeze(message);
        return;
      }
      this.completeFinalization(finalization);
      return;
    }
  }

  private buildFinalization(
    state: GameStateV2,
    stateHash: string,
    journal: AcceptedJournalEntryV2[],
    winner: PlayerIndex | null,
    reason: MatchFinishReasonV2,
  ): FinalizeMatchRecordV2 {
    const result=buildFinalizeMatchRecordV2({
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
      rankedDecks: this.rankedDecks,
    });
    Object.assign(result.fact,{study:structuredClone(this.tracker.data)},
      this.disconnected===undefined?{}:{disconnected:this.disconnected},this.waitMs?{waitMs:this.waitMs}:{});
    result.outbox.fact=structuredClone(result.fact);
    return result;
  }

  private completeFinalization(record: FinalizeMatchRecordV2): void {
    if (this.ended) return;
    this.ended = true;
    this.clearRoomTimers();
    for (const seat of [0, 1] as const) {
      this.sendTo(seat, {
        type: "MATCH_ENDED_V2",
        clock: this.clock.read(),
        protocolVersion: PROTOCOL_VERSION_V2,
        matchId: this.id,
        winner: record.winnerSeat,
        reason: record.reason,
      });
    }
    for (const observer of this.observers.values()) {
      this.sendToConnection(observer.connection, {
        type: "MATCH_ENDED_V2",
        protocolVersion: PROTOCOL_VERSION_V2,
        matchId: this.id,
        winner: record.winnerSeat,
        reason: record.reason,
      });
    }
    this.observers.clear();
    if(record.fact.study)this.operational("info","match.study_completed",{
      bytes:Buffer.byteLength(JSON.stringify(record.fact.study)),complete:!record.fact.study.incomplete,
    });
    this.onFinished?.(this.id, record.fact);
  }
}
