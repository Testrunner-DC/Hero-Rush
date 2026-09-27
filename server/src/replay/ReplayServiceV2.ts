import {
  rebuildGameV2,
  type BattleViewV2,
  type CardDatabase,
  type GameEventV2,
  type GameStateV2,
  type PlayerIndex,
} from "@hero-rush/game-core";
import type { KernelPortV2 } from "../ports/kernelPortV2.js";
import { GameCoreKernelPortV2 } from "../ports/kernelPortV2.js";
import type { MatchPersistencePortV2 } from "../ports/matchPersistencePortV2.js";
import { MATCH_RECOVERY_CONTRACT_V2 } from "../recovery/recoveryContractV2.js";
import { publicReplayEventsV2, type MatchFactV2 } from "../facts/matchFactsV2.js";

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
}

export interface ReplayDocumentV2 {
  replaySchemaVersion: 1;
  fact: PublicReplaySummaryV2;
  events: GameEventV2[][];
  finalView: PublicReplaySummaryV2 | BattleViewV2 | GameStateV2;
  viewpoint: "public" | "player" | "referee" | "admin";
  verifiedWithCurrentRuntime: boolean;
}

export class ReplayAccessErrorV2 extends Error {
  constructor(readonly code: "REPLAY_NOT_FOUND" | "REPLAY_FORBIDDEN" | "REPLAY_INTEGRITY_FAILED", message: string) {
    super(message);
    this.name = "ReplayAccessErrorV2";
  }
}

export class ReplayServiceV2 {
  constructor(
    private readonly persistence: MatchPersistencePortV2,
    private readonly catalog: CardDatabase,
    private readonly kernel: KernelPortV2 = new GameCoreKernelPortV2(),
  ) {}

  async load(matchId: string, viewer: ReplayViewerV2): Promise<ReplayDocumentV2> {
    const archive = await this.persistence.loadReplay(matchId);
    if (!archive) throw new ReplayAccessErrorV2("REPLAY_NOT_FOUND", "录像不存在或已按保留策略删除");
    const playerSeat = viewer.kind === "player"
      ? archive.fact.players.find((player) => player.userId === viewer.userId)?.seat ?? null
      : null;
    if (viewer.kind === "player" && playerSeat === null) {
      throw new ReplayAccessErrorV2("REPLAY_FORBIDDEN", "只有对局参与者可以使用玩家视角");
    }
    if (this.kernel.hash(archive.finalState) !== archive.finalStateHash) {
      throw new ReplayAccessErrorV2("REPLAY_INTEGRITY_FAILED", "已确认终态与状态哈希不一致");
    }

    const accepted = archive.commandResults
      .filter((result) => result.accepted)
      .sort((left, right) => left.revision - right.revision);
    const currentRuntime = archive.fact.rulesetVersion === MATCH_RECOVERY_CONTRACT_V2.rulesetVersion
      && archive.fact.engineVersion === MATCH_RECOVERY_CONTRACT_V2.engineVersion
      && archive.fact.cardDataVersion === MATCH_RECOVERY_CONTRACT_V2.cardDataVersion;
    if (currentRuntime) {
      const rebuilt = rebuildGameV2({
        ...structuredClone(archive.creation.setup),
        cardDefinitions: this.catalog.cards,
      }, accepted.map((result) => ({
        actor: result.seat,
        commandId: result.commandId,
        expectedRevision: result.expectedRevision,
        command: structuredClone(result.command),
        stateHash: result.stateHash,
      })));
      if (this.kernel.hash(rebuilt) !== archive.finalStateHash) {
        throw new ReplayAccessErrorV2("REPLAY_INTEGRITY_FAILED", "当前版本回放终态与已确认终态不一致");
      }
    }

    const summary = publicSummary(archive.fact);
    const privileged = viewer.kind === "referee" || viewer.kind === "admin";
    const events = accepted.map((result) => privileged
      ? structuredClone(result.events)
      : publicReplayEventsV2(result.events));
    const finalView = privileged
      ? structuredClone(archive.finalState)
      : playerSeat !== null
        ? this.kernel.project(archive.finalState, playerSeat, archive.finalStateHash)
        : summary;
    return {
      replaySchemaVersion: 1,
      fact: summary,
      events,
      finalView,
      viewpoint: viewer.kind,
      verifiedWithCurrentRuntime: currentRuntime,
    };
  }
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
  };
}
