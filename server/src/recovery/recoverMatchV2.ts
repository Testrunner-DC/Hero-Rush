import { StudyTracker, type CardStudy } from "../facts/cardStudy.js";
import type { CardDatabase, CreateGameInputV2, GameStateV2 } from "@hero-rush/game-core";
import { isDeepStrictEqual } from "node:util";
import type { KernelPortV2 } from "../ports/kernelPortV2.js";
import type {
  MatchCreationRecordV2,
  MatchRecoveryRecordV2,
  PersistedCommandResultV2,
} from "../ports/matchPersistencePortV2.js";
import {
  MATCH_RECOVERY_CONTRACT_V2,
  MatchRecoveryErrorV2,
} from "./recoveryContractV2.js";

export interface RecoveredMatchV2 {
  study?: CardStudy;
  input: CreateGameInputV2;
  state: GameStateV2;
  journal: Array<{
    actor: 0 | 1;
    commandId: string;
    expectedRevision: number;
    command: PersistedCommandResultV2["command"];
    stateHash: string;
  }>;
  processedCommands: PersistedCommandResultV2[];
}

export function persistedCommandKeyV2(seat: 0 | 1, commandId: string): string {
  return `${seat}:${commandId}`;
}

/** The stored creation inputs must still describe the same seats and runtime. */
export function validateCreationV2(creation: MatchCreationRecordV2): void {
  validateVersions(creation);
  const { initialState, matchId, setup, players } = creation;
  if (setup.engineVersion !== initialState.match.engineVersion) {
    throw new MatchRecoveryErrorV2("UNSUPPORTED_ENGINE_VERSION", `${matchId} 创建参数与初态的引擎版本不一致`);
  }
  if (setup.cardDataVersion !== initialState.match.cardDataVersion) {
    throw new MatchRecoveryErrorV2("UNSUPPORTED_CARD_DATA_VERSION", `${matchId} 创建参数与初态的卡牌版本不一致`);
  }
  if (setup.matchId !== matchId || initialState.match.matchId !== matchId || initialState.revision !== 0
    || setup.seed !== creation.seed || players.length !== 2 || setup.players.length !== 2 || players[0].userId === players[1].userId
    || players.some((player, seat) => !player.userId || player.name !== setup.players[seat].name
      || !isDeepStrictEqual(player.mainDeck, setup.players[seat].mainDeck)
      || !isDeepStrictEqual(player.rushDeck, setup.players[seat].rushDeck))) {
    throw new MatchRecoveryErrorV2("CHECKPOINT_MATCH_MISMATCH", `${matchId} 创建参数与席位或初态不一致`);
  }
}

export function recoverMatchV2(
  record: MatchRecoveryRecordV2,
  catalog: CardDatabase,
  kernel: KernelPortV2,
): RecoveredMatchV2 {
  validateCreationV2(record.creation);
  const matchId = record.creation.matchId;
  const input: CreateGameInputV2 = {
    ...structuredClone(record.creation.setup),
    cardDefinitions: catalog.cards,
  };
  const initialCheckpoint = record.checkpoints.find((checkpoint) => checkpoint.revision === 0);
  if (
    !initialCheckpoint
    || initialCheckpoint.stateHash !== record.creation.initialStateHash
    || kernel.hash(record.creation.initialState) !== record.creation.initialStateHash
    || kernel.hash(initialCheckpoint.state) !== initialCheckpoint.stateHash
  ) {
    throw new MatchRecoveryErrorV2("CHECKPOINT_HASH_MISMATCH", `${matchId} 初始检查点缺失或哈希不一致`);
  }
  const checkpointRevisions = new Set<number>();
  for (const item of record.checkpoints) {
    if (checkpointRevisions.has(item.revision)) {
      throw new MatchRecoveryErrorV2("JOURNAL_SEQUENCE_CONFLICT", `${matchId} 存在重复检查点 revision ${item.revision}`);
    }
    checkpointRevisions.add(item.revision);
  }
  const checkpoints = [...record.checkpoints]
    .filter((checkpoint) => checkpoint.revision <= record.currentRevision)
    .sort((left, right) => right.revision - left.revision);
  const checkpoint = checkpoints[0];
  if (!checkpoint) {
    throw new MatchRecoveryErrorV2("MISSING_CHECKPOINT", `${matchId} 没有可用检查点`);
  }
  if (checkpoint.snapshotVersion !== MATCH_RECOVERY_CONTRACT_V2.snapshotVersion) {
    throw new MatchRecoveryErrorV2(
      "UNSUPPORTED_SNAPSHOT_VERSION",
      `${matchId} 检查点版本 ${checkpoint.snapshotVersion} 不受支持`,
    );
  }
  if (checkpoint.matchId !== matchId || checkpoint.state.match.matchId !== matchId) {
    throw new MatchRecoveryErrorV2("CHECKPOINT_MATCH_MISMATCH", `${matchId} 检查点对局标识不一致`);
  }
  if (checkpoint.state.revision !== checkpoint.revision) {
    throw new MatchRecoveryErrorV2("JOURNAL_SEQUENCE_CONFLICT", `${matchId} 检查点 revision 不一致`);
  }
  if (
    checkpoint.state.match.rulesetVersion !== MATCH_RECOVERY_CONTRACT_V2.rulesetVersion
    || checkpoint.state.match.engineVersion !== MATCH_RECOVERY_CONTRACT_V2.engineVersion
    || checkpoint.state.match.cardDataVersion !== MATCH_RECOVERY_CONTRACT_V2.cardDataVersion
  ) {
    throw new MatchRecoveryErrorV2("UNSUPPORTED_ENGINE_VERSION", `${matchId} 检查点运行时版本不受支持`);
  }
  if (kernel.hash(checkpoint.state) !== checkpoint.stateHash) {
    throw new MatchRecoveryErrorV2("CHECKPOINT_HASH_MISMATCH", `${matchId} 检查点哈希不一致`);
  }

  const { accepted, stateHashesByRevision } = validateCommandHistoryV2(record.creation, record.commandResults, record.currentRevision);
  if (stateHashesByRevision.get(checkpoint.revision) !== checkpoint.stateHash) {
    throw new MatchRecoveryErrorV2(
      "JOURNAL_HASH_MISMATCH",
      `${matchId} 检查点与同 revision 的 Journal 哈希不一致`,
    );
  }
  const replay = accepted.filter((result) => result.revision > checkpoint.revision);
  if (replay.length > MATCH_RECOVERY_CONTRACT_V2.maxReplayCommands) {
    throw new MatchRecoveryErrorV2(
      "REPLAY_LIMIT_EXCEEDED",
      `${matchId} 检查点后命令数 ${replay.length} 超过上限`,
    );
  }

  const tracker=new StudyTracker(checkpoint.revision,checkpoint.study);
  const state = rebuildGameV2WithEvents(structuredClone(checkpoint.state), replay, kernel, undefined, tracker);
  if (
    state.revision !== record.currentRevision
    || kernel.hash(state) !== record.currentStateHash
    || state.status !== record.status
  ) {
    throw new MatchRecoveryErrorV2(
      "CURRENT_STATE_MISMATCH",
      `${matchId} 恢复终态与元数据不一致`,
    );
  }

  return {
    input,
    state,
    journal: accepted.map((entry) => ({
      actor: entry.seat,
      commandId: entry.commandId,
      expectedRevision: entry.expectedRevision,
      command: structuredClone(entry.command),
      stateHash: entry.stateHash,
    })),
    study:tracker.data,
    processedCommands: structuredClone(record.commandResults),
  };
}

/** Recovery and replay share the same journal checks before execution. */
export function validateCommandHistoryV2(
  creation: MatchCreationRecordV2,
  results: readonly PersistedCommandResultV2[],
  currentRevision: number,
) {
  const { matchId } = creation;
  const commandKeys = new Set<string>();
  for (const result of results) {
    if (
      result.matchId !== matchId
      || (result.seat !== 0 && result.seat !== 1)
      || result.actorUserId !== creation.players[result.seat]?.userId
      || typeof result.accepted !== "boolean" || !Array.isArray(result.events)
      || result.events.some(event => !event || typeof event.type !== "string")
    ) {
      throw new MatchRecoveryErrorV2("JOURNAL_COMMAND_CONFLICT", `${matchId} 命令结果身份或对局标识不一致`);
    }
    const key = persistedCommandKeyV2(result.seat, result.commandId);
    if (commandKeys.has(key)) {
      throw new MatchRecoveryErrorV2("JOURNAL_COMMAND_CONFLICT", `${matchId} 存在重复命令结果 ${key}`);
    }
    commandKeys.add(key);
  }

  const accepted = results
    .filter((result) => result.accepted)
    .sort((left, right) => left.revision - right.revision);
  const stateHashesByRevision = new Map<number, string>([[
    creation.initialState.revision,
    creation.initialStateHash,
  ]]);
  let expectedRevision = creation.initialState.revision;
  for (const entry of accepted) {
    if (entry.expectedRevision !== expectedRevision || entry.revision <= expectedRevision) {
      throw new MatchRecoveryErrorV2(
        "JOURNAL_TRUNCATED",
        `${matchId} Journal 在 revision ${expectedRevision} 不连续（记录 revision=${entry.revision}, expected=${entry.expectedRevision}）`,
      );
    }
    stateHashesByRevision.set(entry.revision, entry.stateHash);
    expectedRevision = entry.revision;
  }
  if (expectedRevision !== currentRevision) {
    throw new MatchRecoveryErrorV2(
      "JOURNAL_TRUNCATED",
      `${matchId} Journal 终点 ${expectedRevision} 与当前 revision ${currentRevision} 不一致`,
    );
  }
  for (const result of results) {
    if (!result.accepted && stateHashesByRevision.get(result.revision) !== result.stateHash) {
      throw new MatchRecoveryErrorV2(
        "JOURNAL_HASH_MISMATCH",
        `${matchId} 拒绝命令 ${result.commandId} 的状态哈希不一致`,
      );
    }
  }
  return { accepted, stateHashesByRevision };
}

export function rebuildGameV2WithEvents(
  initial: GameStateV2,
  replay: readonly PersistedCommandResultV2[],
  kernel: KernelPortV2,
  onVerifiedStep?: (state: GameStateV2, hash: string) => void,
  tracker?: StudyTracker,
): GameStateV2 {
  const matchId = initial.match.matchId;
  let state = initial;
  for (const entry of replay) {
    if (entry.expectedRevision !== state.revision) {
      throw new MatchRecoveryErrorV2(
        "JOURNAL_TRUNCATED",
        `${matchId} 在 revision ${state.revision} 后缺少连续命令`,
      );
    }
    const result = kernel.execute(state, {
      actor: entry.seat,
      commandId: entry.commandId,
      expectedRevision: entry.expectedRevision,
      command: entry.command,
    });
    if (!result.ok || result.state.revision !== entry.revision) {
      throw new MatchRecoveryErrorV2(
        "JOURNAL_SEQUENCE_CONFLICT",
        `${matchId} 命令 ${entry.commandId} 无法在记录 revision 上重放`,
      );
    }
    if (!isDeepStrictEqual(result.events, entry.events)) {
      throw new MatchRecoveryErrorV2(
        "JOURNAL_EVENT_MISMATCH",
        `${matchId} 命令 ${entry.commandId} 的权威事件不一致`,
      );
    }
    if (result.stateHash !== entry.stateHash) {
      throw new MatchRecoveryErrorV2(
        "JOURNAL_HASH_MISMATCH",
        `${matchId} 命令 ${entry.commandId} 的状态哈希不一致`,
      );
    }
    tracker?.accept(state,result.state,result.events,entry.command);
    state = result.state;
    onVerifiedStep?.(state, result.stateHash);
  }

  return state;
}

function validateVersions(creation: MatchCreationRecordV2): void {
  const { recoveryVersions, initialState } = creation;
  const checks: Array<[boolean, ConstructorParameters<typeof MatchRecoveryErrorV2>[0], string]> = [
    [recoveryVersions.contractVersion === MATCH_RECOVERY_CONTRACT_V2.contractVersion, "UNSUPPORTED_RECOVERY_CONTRACT", `恢复契约版本 ${recoveryVersions.contractVersion}`],
    [recoveryVersions.journalVersion === MATCH_RECOVERY_CONTRACT_V2.journalVersion, "UNSUPPORTED_JOURNAL_VERSION", `Journal 版本 ${recoveryVersions.journalVersion}`],
    [recoveryVersions.snapshotVersion === MATCH_RECOVERY_CONTRACT_V2.snapshotVersion, "UNSUPPORTED_SNAPSHOT_VERSION", `快照版本 ${recoveryVersions.snapshotVersion}`],
    [recoveryVersions.stateHashVersion === MATCH_RECOVERY_CONTRACT_V2.stateHashVersion, "UNSUPPORTED_STATE_HASH_VERSION", `哈希版本 ${recoveryVersions.stateHashVersion}`],
    [initialState.match.rulesetVersion === MATCH_RECOVERY_CONTRACT_V2.rulesetVersion, "UNSUPPORTED_RULESET_VERSION", `规则版本 ${initialState.match.rulesetVersion}`],
    [initialState.match.engineVersion === MATCH_RECOVERY_CONTRACT_V2.engineVersion, "UNSUPPORTED_ENGINE_VERSION", `引擎版本 ${initialState.match.engineVersion}`],
    [initialState.match.cardDataVersion === MATCH_RECOVERY_CONTRACT_V2.cardDataVersion, "UNSUPPORTED_CARD_DATA_VERSION", `卡牌数据版本 ${initialState.match.cardDataVersion}`],
  ];
  const failed = checks.find(([valid]) => !valid);
  if (failed) throw new MatchRecoveryErrorV2(failed[1], `${creation.matchId} 不支持 ${failed[2]}`);
}
