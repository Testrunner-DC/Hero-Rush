import { feedbackContext, type MatchIssue, type ArchiveFilter, publicBoardV2, type ReplayBoardFrameV2 } from "@hero-rush/protocol";
import {
  type BattleViewV2,
  type CardDatabase,
  type GameStateV2,
  type PlayerIndex,
} from "@hero-rush/game-core";
import type { KernelPortV2 } from "../ports/kernelPortV2.js";
import { GameCoreKernelPortV2 } from "../ports/kernelPortV2.js";
import type { MatchPersistencePortV2, MatchReplayArchiveV2 } from "../ports/matchPersistencePortV2.js";
import { rebuildGameV2WithEvents, validateCommandHistoryV2, validateCreationV2 } from "../recovery/recoverMatchV2.js";
import { MATCH_RECOVERY_CONTRACT_V2 } from "../recovery/recoveryContractV2.js";
import type { MatchFactV2 } from "../facts/matchFactsV2.js";
import { dressEvent,publicReplayEventsV2, type ReceiverEventV2 } from "../access/receiverEventsV2.js";

export type ReplayViewerV2 =
  | { kind: "public" }
  | { kind: "player"; userId: string }
  | { kind: "referee" }
  | { kind: "admin" };

export interface PublicReplaySummaryV2 {
  matchId: string;
  mode: MatchFactV2["mode"];
  players: Array<{ seat: PlayerIndex; displayName: string; firstPlayer: boolean }>;
  winnerSeat: PlayerIndex | null;
  finishReason: MatchFactV2["finishReason"];
  turnCount: number;
  finalRevision: number;
  rulesetVersion: string;
  engineVersion: string;
  cardDataVersion: string;
  finishedAt: string;
}

export interface ReplayListPageV2 {
  items: Array<PublicReplaySummaryV2 & {
    viewerSeat: PlayerIndex | null;
    viewerDeckKey?: string;
    replayStatus: "available" | "unavailable" | "unsupported";
  }>;
  nextBefore: string | null;
}

export interface ReplayDocumentV2 {
  practiceDeck?: { deck:string[]; rushDeck:string[] };
  replaySchemaVersion: 1;
  fact: PublicReplaySummaryV2;
  events: ReceiverEventV2[][];
  finalView: PublicReplaySummaryV2 | BattleViewV2 | GameStateV2;
  viewpoint: "public" | "player" | "referee" | "admin";
  frames?: ReplayBoardFrameV2[];
}

export class ReplayAccessErrorV2 extends Error {
  constructor(readonly code: "INVALID_REPLAY_CURSOR" | "REPLAY_NOT_FOUND" | "REPLAY_FORBIDDEN" | "REPLAY_INTEGRITY_FAILED", message: string) {
    super(message);
    this.name = "ReplayAccessErrorV2";
  }
}

// A timestamp and match ID together define a stable page boundary.
function parseCursor(raw: string) {
  const match = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z)~([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})$/.exec(raw);
  if (!match || !Number.isFinite(Date.parse(match[1])) || new Date(match[1]).toISOString() !== match[1]) {
    throw new ReplayAccessErrorV2("INVALID_REPLAY_CURSOR", "无效的回放分页位置");
  }
  return { finishedAt: match[1], matchId: match[2] };
}

export class ReplayServiceV2 {
  constructor(
    private readonly persistence: MatchPersistencePortV2,
    private readonly catalog: CardDatabase,
    private readonly kernel: KernelPortV2 = new GameCoreKernelPortV2(),
  ) {}

  async list(viewer: ReplayViewerV2, limit = 20, before?: string, archive?: ArchiveFilter): Promise<ReplayListPageV2> {
    if (viewer.kind === "public") throw new ReplayAccessErrorV2("REPLAY_FORBIDDEN", "请登录后查看对局记录");
    const boundedLimit = Number.isFinite(limit) ? Math.max(1, Math.min(50, Math.trunc(limit))) : 20;
    const facts = (await this.persistence.loadMatchFacts({
      archive: viewer.kind === "admin" ? archive : undefined,
      userId: viewer.kind === "player" ? viewer.userId : undefined,
      limit: boundedLimit + 1,
      before: before === undefined ? undefined : parseCursor(before),
    })).filter((fact) => viewer.kind !== "player" || fact.players.some((player) => player.userId === viewer.userId));
    const selected = facts.slice(0, boundedLimit);
    const compatible = new Set(selected.filter(supportsReplay).map(fact => fact.matchId));
    const available = await this.persistence.availableReplayIds([...compatible]);
    const last = selected.at(-1);
    return {
      items: selected.map((fact) => {
        const self = viewer.kind === "player" ? fact.players.find(p => p.userId === viewer.userId) : undefined;
        return {
          ...publicSummary(fact), viewerSeat: self?.seat ?? null, viewerDeckKey: self?.deckHash,
          replayStatus: available.has(fact.matchId) ? "available" : compatible.has(fact.matchId) ? "unavailable" : "unsupported",
        };
      }),
      nextBefore: facts.length > boundedLimit && last ? last.finishedAt + "~" + last.matchId : null,
    };
  }

  async load(matchId: string, viewer: ReplayViewerV2, format: "viewer" | "timeline" | "feedback" = "viewer"): Promise<ReplayDocumentV2> {
    const archive = await this.persistence.loadReplay(matchId);
    if (!archive) throw new ReplayAccessErrorV2("REPLAY_NOT_FOUND", "录像不存在或已按保留策略删除");
    const seat = viewer.kind === "player" && Array.isArray(archive.creation?.players)
      ? archive.creation.players.findIndex(player => player?.userId === viewer.userId)
      : -1;
    const playerSeat = seat === 0 || seat === 1 ? seat : null;
    if (viewer.kind === "player" && playerSeat === null) {
      throw new ReplayAccessErrorV2("REPLAY_FORBIDDEN", "只有对局参与者可以使用玩家视角");
    }
    const { accepted, frames } = this.verifyArchive(matchId, archive, viewer.kind !== "public" && format !== "feedback");

    const summary = publicSummary(archive.fact);
    const privileged = format === "viewer" && (viewer.kind === "referee" || viewer.kind === "admin");
    const events = accepted.map((result) => privileged
      ? structuredClone(result.events)
      : publicReplayEventsV2(result.events.map(e=>dressEvent(e,archive.finalState))));
    const finalView = privileged
      ? structuredClone(archive.finalState)
      : playerSeat !== null && format === "viewer"
        ? this.kernel.project(archive.finalState, playerSeat, archive.finalStateHash)
        : summary;
    return {
      replaySchemaVersion: 1,
      fact: summary,
      events,
      finalView,
      viewpoint: viewer.kind,
      ...(playerSeat!==null && format==="viewer" ? {practiceDeck:{
        deck:[...archive.creation.players[playerSeat].mainDeck],
        rushDeck:[...archive.creation.players[playerSeat].rushDeck],
      }} : {}),
      ...(frames ? { frames } : {}),
    };
  }

  async retryPosition(ticket: MatchIssue) {
    const archive = await this.persistence.loadReplay(ticket.matchId);
    if (!archive) throw new ReplayAccessErrorV2("REPLAY_NOT_FOUND", "对局尚未归档或录像已清理");
    if (!supportsReplay(archive.fact)) throw new ReplayAccessErrorV2("REPLAY_INTEGRITY_FAILED", "当前引擎不支持该录像版本");
    const { accepted, position } = this.verifyArchive(ticket.matchId, archive, false, Math.max(0, ticket.step - 1));
    const { points, engineVersion, rulesetVersion, cardDataVersion } = feedbackContext(archive.fact, accepted.map(entry => entry.events));
    if (!position || engineVersion !== ticket.engineVersion || rulesetVersion !== ticket.rulesetVersion
      || cardDataVersion !== ticket.cardDataVersion || !points.some(point => point.step === ticket.step
        && point.event === ticket.event && point.type === ticket.type && point.turn === ticket.turn))
      throw new ReplayAccessErrorV2("REPLAY_INTEGRITY_FAILED", "工单与录像步骤不一致");
    return { state: position, setup: archive.creation.setup };
  }

  private verifyArchive(matchId: string, archive: MatchReplayArchiveV2, includeBoard: boolean, captureStep?: number) {
    const { creation, fact, finalState, finalStateHash } = archive;
    try {
      validateCreationV2(creation);
      const { accepted, stateHashesByRevision } = validateCommandHistoryV2(creation, archive.commandResults, fact.finalRevision);
      // Never let a final fact change the private seat or bypass runtime verification.
      if (creation.matchId !== matchId || fact.matchId !== matchId || fact.mode !== creation.mode
        || !Array.isArray(fact.players) || fact.players.length !== 2 || fact.players.some((player, seat) =>
          player.seat !== seat || player.userId !== creation.players[seat].userId)
        || [creation.initialState.match, finalState.match].some(match =>
          match.matchId !== matchId || match.rulesetVersion !== fact.rulesetVersion
          || match.engineVersion !== fact.engineVersion || match.cardDataVersion !== fact.cardDataVersion)
        || fact.acceptedCommandCount !== accepted.length || finalState.revision !== fact.finalRevision
        || fact.finalStateHash !== finalStateHash || stateHashesByRevision.get(fact.finalRevision) !== finalStateHash
        || this.kernel.hash(creation.initialState) !== creation.initialStateHash
        || this.kernel.hash(finalState) !== finalStateHash) {
        throw new ReplayAccessErrorV2("REPLAY_INTEGRITY_FAILED", "录像的对局信息、席位或终态不一致");
      }
      let frames: ReplayBoardFrameV2[] | undefined;
      const initial = this.kernel.create({ ...creation.setup, cardDefinitions: this.catalog.cards });
      if (this.kernel.hash(initial) !== creation.initialStateHash) {
        throw new ReplayAccessErrorV2("REPLAY_INTEGRITY_FAILED", "回放创建参数与初态不一致");
      }
      // Produce public frames during verification only. No extra replay pass
      // or stored snapshots. Oversize games retain the event-only viewer.
      if (includeBoard && accepted.length <= 512) frames = [];
      let position: GameStateV2 | undefined;
      let index = 0;
      let bytes = 0;
      const capture = (state: GameStateV2, hash: string) => {
        if (index++ === captureStep) position = structuredClone(state);
        if (!frames) return;
        const board = publicBoardV2(this.kernel.projectObserver(state, "public", hash));
        const frame = { step: frames.length, ...board };
        bytes += Buffer.byteLength(JSON.stringify(frame)) + 1;
        if (bytes > 512 * 1024) frames = undefined;
        else frames.push(frame);
      };
      capture(initial, creation.initialStateHash);
      rebuildGameV2WithEvents(initial, accepted, this.kernel, frames || captureStep !== undefined ? capture : undefined);
      return { accepted, frames, position };
    } catch (error) {
      if (error instanceof ReplayAccessErrorV2) throw error;
      // Never expose private command contents or raw recovery errors through the API.
      throw new ReplayAccessErrorV2("REPLAY_INTEGRITY_FAILED", "录像记录不完整或与权威结算不一致");
    }
  }
}

function supportsReplay(fact: MatchFactV2) {
  const { rulesetVersion, engineVersion, cardDataVersion } = MATCH_RECOVERY_CONTRACT_V2;
  return fact.rulesetVersion === rulesetVersion && fact.engineVersion === engineVersion && fact.cardDataVersion === cardDataVersion;
}

function publicSummary(fact: MatchFactV2): PublicReplaySummaryV2 {
  return {
    matchId: fact.matchId,
    mode: fact.mode,
    players: fact.players.map((player) => ({
      seat: player.seat,
      displayName: player.displayName,
      firstPlayer: player.firstPlayer,
    })),
    winnerSeat: fact.winnerSeat,
    finishReason: fact.finishReason,
    turnCount: fact.turnCount,
    finalRevision: fact.finalRevision,
    rulesetVersion: fact.rulesetVersion,
    engineVersion: fact.engineVersion,
    cardDataVersion: fact.cardDataVersion,
    finishedAt: fact.finishedAt,
  };
}
