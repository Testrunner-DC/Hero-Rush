import type { ArchiveFilter } from "@hero-rush/protocol";
import type { IssueStore } from "./issueStore.js";
import type {
  AcceptedJournalEntryV2,
  CreateGameInputV2,
  GameEventV2,
  GameStateV2,
} from "@hero-rush/game-core";
import type { MatchRecoveryVersionsV2 } from "../recovery/recoveryContractV2.js";
import type {
  FinalizeMatchRecordV2,
  MatchFactV2,
  MatchOutboxEventV2,
} from "../facts/matchFactsV2.js";

export interface PersistedCommandResultV2 {
  matchId: string;
  seat: 0 | 1;
  actorUserId: string;
  commandId: string;
  expectedRevision: number;
  command: AcceptedJournalEntryV2["command"];
  accepted: boolean;
  revision: number;
  stateHash: string;
  events: GameEventV2[];
  code?: string;
  message?: string;
}

export interface MatchCheckpointRecordV2 {
  study?: import("../facts/cardStudy.js").CardStudy;
  matchId: string;
  revision: number;
  snapshotVersion: number;
  stateHash: string;
  state: GameStateV2;
}

export interface MatchCreationRecordV2 {
  matchId: string;
  mode: "casual" | "ranked" | "private";
  seed: string;
  players: [
    { userId: string; name: string; mainDeck: string[]; rushDeck: string[] },
    { userId: string; name: string; mainDeck: string[]; rushDeck: string[] },
  ];
  setup: Omit<CreateGameInputV2, "cardDefinitions">;
  initialState: GameStateV2;
  recoveryVersions: MatchRecoveryVersionsV2;
  initialStateHash: string;
}

export interface MatchEventRecordV2 extends AcceptedJournalEntryV2 {
  matchId: string;
  actorUserId: string;
  revision: number;
  events: GameEventV2[];
  state: GameStateV2;
  stateHash: string;
  seat: 0 | 1;
  checkpoint?: MatchCheckpointRecordV2;
  terminal?: FinalizeMatchRecordV2;
}

export interface RejectedCommandRecordV2 extends PersistedCommandResultV2 {
  accepted: false;
  code: string;
  message: string;
}

export interface CommandPersistenceOutcomeV2 {
  kind: "stored" | "duplicate";
  result: PersistedCommandResultV2;
}

export interface MatchRecoveryRecordV2 {
  creation: MatchCreationRecordV2;
  status: "setup" | "playing";
  currentRevision: number;
  currentStateHash: string;
  recoveryDeadline: number;
  commandResults: PersistedCommandResultV2[];
  checkpoints: MatchCheckpointRecordV2[];
}

export interface MatchReplayArchiveV2 {
  creation: MatchCreationRecordV2;
  commandResults: PersistedCommandResultV2[];
  checkpoints: MatchCheckpointRecordV2[];
  finalState: GameStateV2;
  finalStateHash: string;
  fact: MatchFactV2;
}

export interface PendingMatchOutboxV2 {
  event: MatchOutboxEventV2;
  attempts: number;
}

export interface PersistenceOperationalSnapshotV2 {
  pendingOutbox: number;
  quarantinedMatches: number;
  oldestPendingOutboxAgeMs: number | null;
}

export interface MatchFactPageQueryV2 {
  archive?: ArchiveFilter;
  rankedSeason?: { start: string; end: string; after?: { finishedAt: string; matchId: string } };
  userId?: string;
  limit: number;
  before?: { finishedAt: string; matchId: string };
}

export interface MatchPersistencePortV2 {
  readonly rewards: import("../rewards/store.js").RewardStore;
  readonly tournaments: import("../tournament/event.js").EventStore;
  readonly reviews: import("../matchmaking/rankReview.js").RankReviews;
  readonly issues: IssueStore;
  createMatch(record: MatchCreationRecordV2): Promise<void>;
  appendEvent(record: MatchEventRecordV2): Promise<CommandPersistenceOutcomeV2>;
  recordRejectedCommand(record: RejectedCommandRecordV2): Promise<CommandPersistenceOutcomeV2>;
  loadRecoverableMatches(): Promise<MatchRecoveryRecordV2[]>;
  quarantineMatch(matchId: string, reason: string): Promise<void>;
  finalizeMatch(record: FinalizeMatchRecordV2): Promise<"stored" | "duplicate">;
  loadReplay(matchId: string): Promise<MatchReplayArchiveV2 | null>;
  availableReplayIds(matchIds: readonly string[]): Promise<ReadonlySet<string>>;
  loadMatchFacts(page?: MatchFactPageQueryV2): Promise<MatchFactV2[]>;
  loadPendingOutbox(limit: number): Promise<PendingMatchOutboxV2[]>;
  markOutboxProcessed(eventId: string): Promise<void>;
  inspectOperationalState(): Promise<PersistenceOperationalSnapshotV2>;
}
