import {
  CARD_DATA_VERSION_V2,
  ENGINE_VERSION_V2,
  RULESET_VERSION_V2,
  STATE_HASH_CONTRACT_V2,
  STATE_SNAPSHOT_CONTRACT_V2,
} from "@hero-rush/game-core";
import { PROTOCOL_VERSION_V2 } from "@hero-rush/protocol";

export const MATCH_RECOVERY_CONTRACT_V2 = {
  contractVersion: 1,
  journalVersion: 1,
  snapshotVersion: STATE_SNAPSHOT_CONTRACT_V2.version,
  stateHashVersion: STATE_HASH_CONTRACT_V2.version,
  protocolVersion: PROTOCOL_VERSION_V2,
  rulesetVersion: RULESET_VERSION_V2,
  engineVersion: ENGINE_VERSION_V2,
  cardDataVersion: CARD_DATA_VERSION_V2,
  checkpointInterval: 10,
  maxReplayCommands: 500,
  targetRecoveryMs: 250,
  recoveryWindowMs: 12 * 60 * 60_000,
} as const;

export interface MatchRecoveryVersionsV2 {
  contractVersion: number;
  journalVersion: number;
  snapshotVersion: number;
  stateHashVersion: number;
}

export const CURRENT_MATCH_RECOVERY_VERSIONS_V2: MatchRecoveryVersionsV2 = {
  contractVersion: MATCH_RECOVERY_CONTRACT_V2.contractVersion,
  journalVersion: MATCH_RECOVERY_CONTRACT_V2.journalVersion,
  snapshotVersion: MATCH_RECOVERY_CONTRACT_V2.snapshotVersion,
  stateHashVersion: MATCH_RECOVERY_CONTRACT_V2.stateHashVersion,
};

export type MatchRecoveryErrorCodeV2 =
  | "UNSUPPORTED_RECOVERY_CONTRACT"
  | "UNSUPPORTED_JOURNAL_VERSION"
  | "UNSUPPORTED_SNAPSHOT_VERSION"
  | "UNSUPPORTED_STATE_HASH_VERSION"
  | "UNSUPPORTED_RULESET_VERSION"
  | "UNSUPPORTED_ENGINE_VERSION"
  | "UNSUPPORTED_CARD_DATA_VERSION"
  | "MISSING_CHECKPOINT"
  | "CHECKPOINT_HASH_MISMATCH"
  | "CHECKPOINT_MATCH_MISMATCH"
  | "JOURNAL_TRUNCATED"
  | "JOURNAL_SEQUENCE_CONFLICT"
  | "JOURNAL_COMMAND_CONFLICT"
  | "JOURNAL_EVENT_MISMATCH"
  | "JOURNAL_HASH_MISMATCH"
  | "REPLAY_LIMIT_EXCEEDED"
  | "CURRENT_STATE_MISMATCH";

export class MatchRecoveryErrorV2 extends Error {
  constructor(
    readonly code: MatchRecoveryErrorCodeV2,
    message: string,
  ) {
    super(message);
    this.name = "MatchRecoveryErrorV2";
  }
}
