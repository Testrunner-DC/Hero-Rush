import { MemoryIssues } from "./issueStore.js";
import { isDeepStrictEqual } from "node:util";
import { MATCH_RECOVERY_CONTRACT_V2 } from "../recovery/recoveryContractV2.js";
import type {
  FinalizeMatchRecordV2,
  MatchFactV2,
  MatchOutboxEventV2,
} from "../facts/matchFactsV2.js";
import type {
  CommandPersistenceOutcomeV2,
  MatchCheckpointRecordV2,
  MatchCreationRecordV2,
  MatchEventRecordV2,
  MatchPersistencePortV2,
  MatchFactPageQueryV2,
  MatchReplayArchiveV2,
  PendingMatchOutboxV2,
  MatchRecoveryRecordV2,
  PersistedCommandResultV2,
  RejectedCommandRecordV2,
  PersistenceOperationalSnapshotV2,
} from "../ports/matchPersistencePortV2.js";

export type {
  CommandPersistenceOutcomeV2,
  MatchCreationRecordV2,
  MatchEventRecordV2,
  MatchPersistencePortV2,
  MatchRecoveryRecordV2,
  MatchReplayArchiveV2,
  PendingMatchOutboxV2,
  PersistedCommandResultV2,
  RejectedCommandRecordV2,
} from "../ports/matchPersistencePortV2.js";
/** @deprecated Use MatchPersistencePortV2. */
export type MatchStoreV2 = MatchPersistencePortV2;

import {memoryWallets} from "../rewards/store.js";
import {memoryEvents} from "../tournament/event.js";
export class InMemoryMatchStoreV2 implements MatchPersistencePortV2 {
  readonly rewards=memoryWallets();
  readonly tournaments=memoryEvents();
  private readonly decisions:import("../matchmaking/rankReview.js").Decision[]=[];
  readonly reviews:import("../matchmaking/rankReview.js").RankReviews={
    list:async ids=>structuredClone(ids?this.decisions.filter(d=>ids.includes(d.match_id)):this.decisions.slice(0,60)),
    append:async row=>{
      if(this.decisions.some(d=>d.match_id===row.match_id && d.version===row.version))throw Error("stale review");
      this.decisions.unshift(structuredClone(row));
    }
  };
  readonly issues = new MemoryIssues();
  readonly matches = new Map<string, MatchCreationRecordV2>();
  readonly events = new Map<string, MatchEventRecordV2[]>();
  readonly commandResults = new Map<string, PersistedCommandResultV2[]>();
  readonly checkpoints = new Map<string, MatchCheckpointRecordV2[]>();
  readonly quarantined = new Map<string, string>();
  readonly updatedAt = new Map<string, number>();
  readonly finished = new Map<string, FinalizeMatchRecordV2>();
  readonly facts = new Map<string, MatchFactV2>();
  readonly outbox = new Map<string, { event: MatchOutboxEventV2; attempts: number; processed: boolean }>();

  async createMatch(record: MatchCreationRecordV2): Promise<void> {
    this.matches.set(record.matchId, structuredClone(record));
    this.events.set(record.matchId, []);
    this.commandResults.set(record.matchId, []);
    this.checkpoints.set(record.matchId, [{
      matchId: record.matchId,
      revision: record.initialState.revision,
      snapshotVersion: record.recoveryVersions.snapshotVersion,
      stateHash: record.initialStateHash,
      state: structuredClone(record.initialState),
    }]);
    this.updatedAt.set(record.matchId, Date.now());
  }

  async appendEvent(record: MatchEventRecordV2): Promise<CommandPersistenceOutcomeV2> {
    const result: PersistedCommandResultV2 = {
      matchId: record.matchId,
      seat: record.seat,
      actorUserId: record.actorUserId,
      commandId: record.commandId,
      expectedRevision: record.expectedRevision,
      command: structuredClone(record.command),
      accepted: true,
      revision: record.revision,
      stateHash: record.stateHash,
      events: structuredClone(record.events),
    };
    const duplicate = this.findDuplicate(result);
    if (duplicate) return { kind: "duplicate", result: duplicate };
    const journal = this.events.get(record.matchId) ?? [];
    journal.push(structuredClone(record));
    this.events.set(record.matchId, journal);
    const results = this.commandResults.get(record.matchId) ?? [];
    results.push(structuredClone(result));
    this.commandResults.set(record.matchId, results);
    if (record.checkpoint) {
      const checkpoints = this.checkpoints.get(record.matchId) ?? [];
      checkpoints.push(structuredClone(record.checkpoint));
      this.checkpoints.set(record.matchId, checkpoints);
    }
    if (record.terminal) this.storeFinalization(record.terminal);
    this.updatedAt.set(record.matchId, Date.now());
    return { kind: "stored", result };
  }

  async recordRejectedCommand(record: RejectedCommandRecordV2): Promise<CommandPersistenceOutcomeV2> {
    const duplicate = this.findDuplicate(record);
    if (duplicate) return { kind: "duplicate", result: duplicate };
    const results = this.commandResults.get(record.matchId) ?? [];
    results.push(structuredClone(record));
    this.commandResults.set(record.matchId, results);
    this.updatedAt.set(record.matchId, Date.now());
    return { kind: "stored", result: structuredClone(record) };
  }

  async loadRecoverableMatches(): Promise<MatchRecoveryRecordV2[]> {
    const recoverable: MatchRecoveryRecordV2[] = [];
    for (const [matchId, creation] of this.matches) {
      if (this.finished.has(matchId) || this.quarantined.has(matchId)) continue;
      const accepted = this.events.get(matchId) ?? [];
      const latest = accepted.at(-1);
      if (latest?.state.status === "finished") continue;
      recoverable.push({
        creation: structuredClone(creation),
        status: latest?.state.status === "playing" ? "playing" : "setup",
        currentRevision: latest?.revision ?? creation.initialState.revision,
        currentStateHash: latest?.stateHash ?? creation.initialStateHash,
        recoveryDeadline: (this.updatedAt.get(matchId) ?? Date.now()) + MATCH_RECOVERY_CONTRACT_V2.recoveryWindowMs,
        commandResults: structuredClone(this.commandResults.get(matchId) ?? []),
        checkpoints: structuredClone(this.checkpoints.get(matchId) ?? []),
      });
    }
    return recoverable;
  }

  async quarantineMatch(matchId: string, reason: string): Promise<void> {
    this.quarantined.set(matchId, reason);
  }

  async finalizeMatch(record: FinalizeMatchRecordV2): Promise<"stored" | "duplicate"> {
    const existing = this.facts.get(record.matchId);
    if (existing) {
      if (!isDeepStrictEqual(existing, record.fact)) throw new Error(`MATCH_TERMINAL_FACT_CONFLICT:${record.matchId}`);
      return "duplicate";
    }
    this.storeFinalization(record);
    return "stored";
  }

  async loadReplay(matchId: string): Promise<MatchReplayArchiveV2 | null> {
    const creation = this.matches.get(matchId);
    const finalization = this.finished.get(matchId);
    const fact = this.facts.get(matchId);
    if (!creation || !finalization || !fact) return null;
    return structuredClone({
      creation,
      commandResults: this.commandResults.get(matchId) ?? [],
      checkpoints: this.checkpoints.get(matchId) ?? [],
      finalState: finalization.finalState,
      finalStateHash: finalization.finalStateHash,
      fact,
    });
  }

  async availableReplayIds(matchIds: readonly string[]): Promise<ReadonlySet<string>> {
    return new Set(matchIds.filter(id => this.matches.has(id) && this.finished.has(id) && this.facts.has(id)));
  }

  async loadMatchFacts(page?: MatchFactPageQueryV2): Promise<MatchFactV2[]> {
    if (!page) return structuredClone([...this.facts.values()]);
    const { before, userId, limit, archive } = page;
    const after = page.rankedSeason?.after;
    const rows = [...this.facts.values()]
      .filter(f => !archive || ((!archive.matchId || f.matchId === archive.matchId)
        && (!archive.mode || f.mode === archive.mode)
        && (!archive.player || f.players.some(player => player.displayName === archive.player))
        && (!archive.engineVersion || f.engineVersion === archive.engineVersion)
        && (!archive.from || f.finishedAt >= archive.from) && (!archive.to || f.finishedAt < archive.to)))
      .filter(f => !page.rankedSeason || (f.mode === "ranked" && f.finishedAt >= page.rankedSeason.start && f.finishedAt < page.rankedSeason.end))
      .filter(f => !after || f.finishedAt > after.finishedAt
        || (f.finishedAt === after.finishedAt && f.matchId > after.matchId))
      .filter(f => userId === undefined || f.players.some(p => p.userId === userId))
      .filter(f => !before || f.finishedAt < before.finishedAt
        || (f.finishedAt === before.finishedAt && f.matchId < before.matchId))
      .sort((a, b) => b.finishedAt.localeCompare(a.finishedAt) || (a.matchId < b.matchId ? 1 : a.matchId > b.matchId ? -1 : 0));
    if (page.rankedSeason) rows.reverse();
    return structuredClone(rows.slice(0, limit));
  }

  async loadPendingOutbox(limit: number): Promise<PendingMatchOutboxV2[]> {
    const pending: PendingMatchOutboxV2[] = [];
    for (const item of this.outbox.values()) {
      if (item.processed) continue;
      item.attempts += 1;
      pending.push({ event: structuredClone(item.event), attempts: item.attempts });
      if (pending.length >= limit) break;
    }
    return pending;
  }

  async markOutboxProcessed(eventId: string): Promise<void> {
    const item = this.outbox.get(eventId);
    if (item) item.processed = true;
  }

  async inspectOperationalState(): Promise<PersistenceOperationalSnapshotV2> {
    const pending = [...this.outbox.values()].filter((item) => !item.processed);
    const oldestCreatedAt = pending.reduce<number | null>((oldest, item) => {
      const createdAt = Date.parse(item.event.createdAt);
      return oldest === null || createdAt < oldest ? createdAt : oldest;
    }, null);
    return {
      pendingOutbox: pending.length,
      quarantinedMatches: this.quarantined.size,
      oldestPendingOutboxAgeMs: oldestCreatedAt === null ? null : Math.max(0, Date.now() - oldestCreatedAt),
    };
  }

  private findDuplicate(candidate: PersistedCommandResultV2): PersistedCommandResultV2 | null {
    const existing = (this.commandResults.get(candidate.matchId) ?? [])
      .find((item) => item.seat === candidate.seat && item.commandId === candidate.commandId);
    if (!existing) return null;
    const sameRequest = existing.actorUserId === candidate.actorUserId
      && existing.expectedRevision === candidate.expectedRevision
      && isDeepStrictEqual(existing.command, candidate.command);
    if (!sameRequest) {
      throw new Error(`PERSISTENCE_CONFLICT:${candidate.matchId}:${candidate.seat}:${candidate.commandId}`);
    }
    return structuredClone(existing);
  }

  private storeFinalization(record: FinalizeMatchRecordV2): void {
    if (this.finished.has(record.matchId)) return;
    this.finished.set(record.matchId, structuredClone(record));
    this.facts.set(record.matchId, structuredClone(record.fact));
    if (!this.outbox.has(record.outbox.eventId)) {
      this.outbox.set(record.outbox.eventId, {
        event: structuredClone(record.outbox),
        attempts: 0,
        processed: false,
      });
    }
    this.updatedAt.set(record.matchId, Date.now());
  }
}
