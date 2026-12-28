import { randomUUID } from "node:crypto";
import { WebSocket } from "ws";
import {
  allowedCommandTypesV2,
  projectBattleViewV2,
  applyAtomicOperationsV2,
  createSandboxGameV2,
  executeAuthoritativeCommandV2,
  hashStateV2,
  projectSandboxBattleViewV2,
  validateAtomicOperationsV2,
  validateStateInvariantsV2,
  type AtomicOperationV2,
  type CardDatabase,
  type GameEventV2,
  type GameStateV2,
  type OpeningOrderV2,
} from "@hero-rush/game-core";
import { playerEventsV2 } from "../access/receiverEventsV2.js";
import { choosePracticeCommand, type PracticeLevel } from "./practiceOpponentV2.js";
import { MATCH_RECOVERY_CONTRACT_V2 } from "../recovery/recoveryContractV2.js";
import {
  EVENT_SCHEMA_VERSION_V2,
  PROTOCOL_VERSION_V2,
  STATE_SCHEMA_VERSION_V2,
  type ClientMessageV2,
  type ServerMessageV2,
} from "@hero-rush/protocol";

type SandboxCommandMessage = Extract<ClientMessageV2, { type: "SANDBOX_COMMAND_V2" }>;

export interface SandboxJournalEntryV2 {
  revision: number;
  commandId: string;
  kind: "GAME" | "ATOMIC" | "FINISH_MULLIGAN";
  label: string;
  accepted: boolean;
  code?: string;
  events: unknown[];
  trace?: unknown[];
  timestamp: number;
}

const HISTORY_LIMIT = 16;
const JOURNAL_LIMIT = 50;
interface PracticePosition {
  state: GameStateV2;
  journal: SandboxJournalEntryV2[];
}

interface SandboxPlayerInput {
  name: string;
  deck: string[];
  rushDeck: string[];
}

/** One-owner practice room with either seat-limited or manual projection. All mutations happen in this server object. */
export class SandboxRoomV2 {
  readonly id = randomUUID();
  readonly ownerUserId: string;
  private opponent?: PracticeLevel;
  private readonly practiceSeed: string;
  private ws: WebSocket | null;
  private state: GameStateV2;
  private readonly processedCommands = new Set<string>();
  private journal: SandboxJournalEntryV2[] = [];
  private readonly undo: PracticePosition[] = [];
  private readonly redo: PracticePosition[] = [];
  private checkpoints: (PracticePosition | null)[] = [null, null, null];
  private processing: Promise<void> = Promise.resolve();

  constructor(options: {
    ownerUserId: string;
    ws: WebSocket;
    catalog: CardDatabase;
    opponent?: PracticeLevel;
    seed: string;
    openingOrder?: OpeningOrderV2;
    players: [SandboxPlayerInput, SandboxPlayerInput];
  }) {
    this.ownerUserId = options.ownerUserId;
    this.opponent = options.opponent;
    this.practiceSeed = options.seed;
    this.ws = options.ws;
    this.state = createSandboxGameV2({
      matchId: this.id,
      seed: options.seed,
      openingOrder: options.openingOrder,
      cardDefinitions: options.catalog.cards,
      cardDataVersion: MATCH_RECOVERY_CONTRACT_V2.cardDataVersion,
      engineVersion: MATCH_RECOVERY_CONTRACT_V2.engineVersion,
      players: options.players.map((player) => ({
        name: player.name,
        mainDeck: player.deck,
        rushDeck: player.rushDeck,
      })) as [{ name: string; mainDeck: string[]; rushDeck: string[] }, { name: string; mainDeck: string[]; rushDeck: string[] }],
    });
  }

  private presentation(state: GameStateV2, hash: string, manual = false) {
    if (!this.opponent || manual) return { view: projectSandboxBattleViewV2(state, hash), opponent: undefined };
    return {
      view: projectBattleViewV2(state, 0, hash),
      opponent: { level: this.opponent, acting: allowedCommandTypesV2(state, 1).length > 0 },
    };
  }

  private checkpointInfo(positions = this.checkpoints) {
    return {
      checkpointTurn: positions[0]?.state.turnNumber,
      checkpointTurns: positions.map(position => position?.state.turnNumber ?? null),
    };
  }

  sendCreated(requestId: string, recovered = false): void {
    this.sendPosition(requestId, recovered, this.state, this.journal, this.undo.length, this.redo.length);
  }

  private sendPosition(requestId: string, recovered: boolean, state: GameStateV2,
    journal: SandboxJournalEntryV2[], undo: number, redo: number, manual = false): void {
    const stateHash = hashStateV2(state);
    const { view, opponent } = this.presentation(state, stateHash, manual);
    this.send({
      type: "SANDBOX_CREATED_V2",
      practiceSeed: this.practiceSeed,
      protocolVersion: PROTOCOL_VERSION_V2,
      requestId,
      matchId: this.id,
      revision: state.revision,
      stateHash,
      stateSchemaVersion: STATE_SCHEMA_VERSION_V2,
      eventSchemaVersion: EVENT_SCHEMA_VERSION_V2,
      state: view,
      invariantIssues: validateStateInvariantsV2(state),
      recovered,
      sandboxHistory: { opponent, undo, redo, ...this.checkpointInfo() },
      journal,
    });
  }

  enqueue(message: SandboxCommandMessage): void {
    this.processing = this.processing.then(() => {
      try {
        this.execute(message);
      } catch (error) {
        console.error(`[SandboxV2 ${this.id}] 命令执行异常`, error);
        this.reject(message, "SANDBOX_COMMAND_FAILED", "本次沙盒操作未提交，可按当前状态重试");
      }
    }).catch((error) => {
      // A failed transport must not leave the queue rejected for a reconnecting owner.
      console.error(`[SandboxV2 ${this.id}] 发送命令拒绝消息失败`, error);
    });
  }

  async whenIdle(): Promise<void> {
    await this.processing;
  }

  async resume(ws: WebSocket, requestId: string): Promise<void> {
    await this.whenIdle();
    const previous = this.ws;
    if (previous && previous !== ws && previous.readyState === WebSocket.OPEN) {
      previous.close(4001, "同一账号已在新连接恢复 V2 沙盒");
    }
    this.ws = ws;
    this.sendCreated(requestId, true);
  }

  disconnect(ws: WebSocket): boolean {
    if (this.ws !== ws) return false;
    this.ws = null;
    return true;
  }

  private execute(message: SandboxCommandMessage): void {
    if (message.matchId !== this.id) {
      this.reject(message, "MATCH_MISMATCH", "命令不属于当前沙盒");
      return;
    }
    if (this.processedCommands.has(message.commandId)) {
      this.accept(message, this.state, [], []);
      return;
    }
    if (message.expectedRevision !== this.state.revision) {
      this.reject(message, "REVISION_MISMATCH", `沙盒修订已推进到 ${this.state.revision}`);
      return;
    }

    if (message.payload.kind === "HISTORY") {
      const { direction, slot = 0 } = message.payload;
      if (direction === "save") {
        // Every subsequent mutation starts on a clone. Pin references only,
        // independently of the bounded undo stack and without changing the board.
        const positions = this.checkpoints.slice();
        positions[slot] = { state: this.state, journal: this.journal };
        this.accept(message, this.state, [], [], undefined, positions);
        this.checkpoints = positions;
        this.processedCommands.add(message.commandId);
        return;
      }
      const restore = direction === "restore";
      const back = direction === "undo";
      const source = back ? this.undo : this.redo;
      const destination = back ? this.redo : this.undo;
      const position = restore ? this.checkpoints[slot] : source[source.length - 1];
      if (!position) {
        this.reject(message, "HISTORY_UNAVAILABLE", "当前没有可恢复的练习步骤");
        return;
      }
      // Never reuse a revision. Commands still in flight from the abandoned
      // position must fail, even after navigating to the same step twice.
      const next = { ...position.state, revision: this.state.revision + 1 };
      const delta = back ? -1 : 1;
      this.sendPosition(message.requestId, true, next, position.journal,
        Math.min(HISTORY_LIMIT, this.undo.length + delta), restore ? 0 : this.redo.length - delta);
      if (restore) this.recordBranch();
      else {
        source.pop();
        destination.push({ state: this.state, journal: this.journal });
      }
      this.state = next;
      this.journal = position.journal;
      this.processedCommands.add(message.commandId);
      return;
    }

    if (message.payload.kind === "TAKE_OVER") {
      if (!this.opponent) return this.reject(message, "NO_OPPONENT", "当前已为手动练习");
      const next = { ...this.state, revision: this.state.revision + 1 };
      this.sendPosition(message.requestId, true, next, this.journal, this.undo.length, this.redo.length, true);
      this.opponent = undefined;
      this.state = next;
      this.processedCommands.add(message.commandId);
      return;
    }
    let payload = message.payload;
    if (payload.kind === "OPPONENT_STEP") {
      if (!this.opponent || !allowedCommandTypesV2(this.state, 1).length) {
        return this.reject(message, "NOT_OPPONENT_TURN", "当前不能由陪练行动");
      }
      const seat = projectBattleViewV2(this.state, 1, hashStateV2(this.state));
      const command = choosePracticeCommand(seat, this.opponent);
      if (!command) return this.reject(message, "OPPONENT_PAUSED", "请接管练习");
      payload = { kind: "GAME", actor: 1, command };
    } else if (this.opponent && (payload.kind !== "GAME" || payload.actor !== 0)) {
      return this.reject(message, "MANUAL_ONLY", "接管后可操作双方");
    }

    // Stage even multi-command setup transitions on a private copy. Projection
    // evaluates legal actions and can fail after an otherwise successful command.
    let candidate = structuredClone(this.state);
    let events: GameEventV2[] = [];
    let trace: unknown[] = [];
    if (payload.kind === "GAME") {
      const result = executeAuthoritativeCommandV2(candidate, {
        actor: payload.actor,
        commandId: message.commandId,
        expectedRevision: message.expectedRevision,
        command: payload.command,
      });
      if (!result.ok) {
        if (this.opponent && payload.actor === 1) return this.reject(message, "OPPONENT_PAUSED", "请接管练习");
        this.reject(message, result.code, result.message);
        return;
      }
      candidate = result.state;
      events = result.events;
    } else if (payload.kind === "ATOMIC") {
      if (candidate.flow.kind === "SETUP_ORDER") return this.reject(message, "INVALID_FLOW", "请先决定先后手");
      const operations = payload.operations as AtomicOperationV2[];
      const issues = validateAtomicOperationsV2(candidate, operations);
      if (issues.length > 0) {
        this.reject(message, "INVALID_ATOMIC_OPERATION", issues.join("；"));
        return;
      }
      const result = applyAtomicOperationsV2(candidate, operations);
      // Exhausting a deck can end the game before the requested count is reached.
      const failed = result.trace.find(step => !step.succeeded && !step.emittedEvents.includes("GAME_WON"));
      if (failed) {
        const reason = failed.validationIssues.join("；") || "操作条件不满足";
        this.reject(message, "INVALID_ATOMIC_OPERATION", `原子 ${failed.index + 1}（${failed.kind}）失败，整批未提交。原因为${reason}`);
        return;
      }
      candidate = { ...result.state, revision: this.state.revision + 1 };
      events = result.events;
      trace = result.trace;
    } else {
      if (candidate.decision?.kind !== "MULLIGAN") {
        this.reject(message, "HISTORY_UNAVAILABLE", "当前不在调度阶段");
        return;
      }
      while (candidate.decision?.kind === "MULLIGAN") {
        const actor = candidate.decision.actor;
        const result = executeAuthoritativeCommandV2(candidate, {
          actor,
          commandId: `${message.commandId}:${actor}:${candidate.revision}`,
          expectedRevision: candidate.revision,
          command: { type: "SUBMIT_MULLIGAN", cardIds: [] },
        });
        if (!result.ok) {
          this.reject(message, result.code, result.message);
          return;
        }
        candidate = result.state;
        events.push(...result.events);
      }
    }

    const invariantIssues = validateStateInvariantsV2(candidate);
    if (invariantIssues.length) {
      this.reject(message, "STATE_INVARIANT_VIOLATION", invariantIssues.join("；"));
      return;
    }
    // Store the same filtered events that the owner saw at the time. Replaying
    // the journal after a reconnect must not re-expose previous private choices.
    const delivered = this.opponent ? playerEventsV2(events, 0, candidate) : events;
    const entry: SandboxJournalEntryV2 = {
      revision: candidate.revision,
      commandId: message.commandId,
      kind: payload.kind,
      label: this.commandLabel(payload),
      accepted: true,
      events: structuredClone(delivered),
      trace: trace.length ? structuredClone(trace) : undefined,
      timestamp: Date.now(),
    };
    // The socket queues its reply synchronously. Nothing asynchronous can see a
    // partially committed state, and a projection or encoding error rolls back.
    this.accept(message, candidate, delivered, trace, { undo: Math.min(HISTORY_LIMIT, this.undo.length + 1), redo: 0 });
    // Candidate execution only mutates a clone, so retained states and recent
    // journal entries can be shared without cloning the full deck again.
    this.recordBranch();
    this.state = candidate;
    this.processedCommands.add(message.commandId);
    this.journal = [...this.journal.slice(1 - JOURNAL_LIMIT), entry];
  }

  private recordBranch(): void {
    this.undo.push({ state: this.state, journal: this.journal });
    if (this.undo.length > HISTORY_LIMIT) this.undo.shift();
    this.redo.length = 0;
  }

  private commandLabel(payload: SandboxCommandMessage["payload"]): string {
    if (payload.kind === "GAME") return `规则命令 · ${payload.command.type}`;
    if (payload.kind === "ATOMIC") return `GM 原子 · ${payload.operations.map((item) => item.kind).join(" + ")}`.slice(0, 160);
    return "GM · 完成双方调度";
  }

  private accept(message: SandboxCommandMessage, state: GameStateV2, events: ReturnType<typeof playerEventsV2>, trace: unknown[],
    sandboxHistory = { undo: this.undo.length, redo: this.redo.length },
    positions = this.checkpoints): void {
    const stateHash = hashStateV2(state);
    const { view, opponent } = this.presentation(state, stateHash);
    this.send({
      type: "COMMAND_ACCEPTED_V2",
      protocolVersion: PROTOCOL_VERSION_V2,
      requestId: message.requestId,
      matchId: this.id,
      commandId: message.commandId,
      revision: state.revision,
      stateHash,
      stateSchemaVersion: STATE_SCHEMA_VERSION_V2,
      eventSchemaVersion: EVENT_SCHEMA_VERSION_V2,
      events,
      state: view,
      trace,
      invariantIssues: [],
      sandboxHistory: { opponent, ...sandboxHistory, ...this.checkpointInfo(positions) },
    });
  }

  private reject(message: SandboxCommandMessage, code: string, text: string): void {
    this.send({
      type: "COMMAND_REJECTED_V2",
      protocolVersion: PROTOCOL_VERSION_V2,
      requestId: message.requestId,
      matchId: this.id,
      commandId: message.commandId,
      currentRevision: this.state.revision,
      stateHash: hashStateV2(this.state),
      code,
      message: text.slice(0, 500),
    });
    if (!this.opponent && (message.payload.kind === "ATOMIC" || message.payload.kind === "GAME" || message.payload.kind === "FINISH_MULLIGAN")) {
      this.journal = [...this.journal.slice(1 - JOURNAL_LIMIT), {
        revision: this.state.revision, commandId: message.commandId, kind: message.payload.kind,
        label: this.commandLabel(message.payload), accepted: false, code, events: [], timestamp: Date.now(),
      }];
    }
  }

  private send(message: ServerMessageV2): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(message));
  }
}
