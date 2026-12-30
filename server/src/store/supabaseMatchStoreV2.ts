import {databaseWallets} from "../rewards/store.js";
import { SupabaseIssues } from "./issueStore.js";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type {
  CommandPersistenceOutcomeV2,
  MatchCreationRecordV2,
  MatchEventRecordV2,
  MatchRecoveryRecordV2,
  MatchStoreV2,
  PersistedCommandResultV2,
  RejectedCommandRecordV2,
} from "./matchStoreV2.js";
import { MATCH_RECOVERY_CONTRACT_V2 } from "../recovery/recoveryContractV2.js";
import type { FinalizeMatchRecordV2, MatchFactV2 } from "../facts/matchFactsV2.js";
import type { MatchFactPageQueryV2, MatchReplayArchiveV2, PendingMatchOutboxV2, PersistenceOperationalSnapshotV2 } from "../ports/matchPersistencePortV2.js";

export class SupabaseMatchStoreV2 implements MatchStoreV2 {
  readonly rewards:import("../rewards/store.js").RewardStore;
  readonly tournaments:import("../tournament/event.js").EventStore={
    list:async player=>{
      const query=this.client.from("tournaments").select("document").order("updated",{ascending:false});
      const {data,error}=await (player?query.contains("document",{players:[{id:player}]}):query);
      if(error||!data||data.length>=1000)throw Error("event store unavailable");
      return data.map(row=>row.document);
    },
    readNotices:async(player,ids,mark=[])=>{
      if(mark.length){
        const {error}=await this.client.from("event_receipts_v2").upsert(mark.map(notice=>({player,notice})),{ignoreDuplicates:true});
        if(error)throw error;
      }
      if(!ids.length)return new Set<string>();
      const {data,error}=await this.client.from("event_receipts_v2").select("notice").eq("player",player).in("notice",ids);
      if(error)throw error;
      return new Set<string>(data.map(row=>row.notice));
    },
    save:async p=>{
      const {data,error}=await this.client.rpc("save_event_v2",{p});
      if(error)throw error;
      return data===true;
    }
  };
  readonly reviews:import("../matchmaking/rankReview.js").RankReviews={
    list:async ids=>{
      if(ids && !ids.length)return [];
      const query=this.client.from("ranked_review").select("*");
      const {data,error}=await (ids?query.in("match_id",ids).order("version",{ascending:false})
        :query.order("created_at",{ascending:false}).limit(60));
      if(error || !data || data.length>=1000)throw Error("rank review unavailable");
      return data;
    },
    append:async row=>{
      const {error}=await this.client.from("ranked_review").insert(row);
      if(error)throw error;
    }
  };
  readonly issues: SupabaseIssues;
  private readonly client: SupabaseClient;

  constructor(url: string, serviceRoleKey: string) {
    this.client = createClient(url, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    this.issues = new SupabaseIssues(this.client);
    this.rewards=databaseWallets(this.client);
  }

  async createMatch(record: MatchCreationRecordV2): Promise<void> {
    const { error } = await this.client.rpc("create_match_v2", {
      p_match_id: record.matchId,
      p_mode: record.mode,
      p_seed: record.seed,
      p_ruleset_version: record.initialState.match.rulesetVersion,
      p_card_data_version: record.initialState.match.cardDataVersion,
      p_engine_version: record.initialState.match.engineVersion,
      p_recovery_contract_version: record.recoveryVersions.contractVersion,
      p_journal_version: record.recoveryVersions.journalVersion,
      p_snapshot_version: record.recoveryVersions.snapshotVersion,
      p_state_hash_version: record.recoveryVersions.stateHashVersion,
      p_setup: record.setup,
      p_initial_state: record.initialState,
      p_initial_state_hash: record.initialStateHash,
      p_players: record.players.map((player, seat) => ({
        seat,
        user_id: player.userId.startsWith("guest:") ? null : player.userId,
        guest_id: player.userId.startsWith("guest:") ? player.userId : null,
        display_name: player.name,
        deck_snapshot: { deck: player.mainDeck, rushDeck: player.rushDeck },
      })),
    });
    if (error) throw error;
  }

  async appendEvent(record: MatchEventRecordV2): Promise<CommandPersistenceOutcomeV2> {
    const { data, error } = await this.client.rpc("commit_match_command_v2", {
      p_match_id: record.matchId,
      p_seat: record.seat,
      p_actor_user_id: record.actorUserId.startsWith("guest:") ? null : record.actorUserId,
      p_actor_guest_id: record.actorUserId.startsWith("guest:") ? record.actorUserId : null,
      p_command_id: record.commandId,
      p_expected_revision: record.expectedRevision,
      p_revision: record.revision,
      p_command: record.command,
      p_events: record.events,
      p_state_hash: record.stateHash,
      p_status: record.state.status,
      p_checkpoint: record.checkpoint ? { ...record.checkpoint.state, study:record.checkpoint.study } : null,
      p_checkpoint_version: record.checkpoint?.snapshotVersion ?? null,
      p_terminal: record.terminal ?? null,
    });
    if (error) throw error;
    return parsePersistenceOutcome(data);
  }

  async recordRejectedCommand(record: RejectedCommandRecordV2): Promise<CommandPersistenceOutcomeV2> {
    const { data, error } = await this.client.rpc("record_rejected_match_command_v2", {
      p_match_id: record.matchId,
      p_seat: record.seat,
      p_actor_user_id: record.actorUserId.startsWith("guest:") ? null : record.actorUserId,
      p_actor_guest_id: record.actorUserId.startsWith("guest:") ? record.actorUserId : null,
      p_command_id: record.commandId,
      p_expected_revision: record.expectedRevision,
      p_revision: record.revision,
      p_command: record.command,
      p_state_hash: record.stateHash,
      p_code: record.code,
      p_message: record.message,
    });
    if (error) throw error;
    return parsePersistenceOutcome(data);
  }

  async loadRecoverableMatches(): Promise<MatchRecoveryRecordV2[]> {
    const { data: matches, error: matchesError } = await this.client
      .from("matches")
      .select("*")
      .in("status", ["setup", "playing"])
      .eq("recovery_status", "active");
    if (matchesError) throw matchesError;
    const records: MatchRecoveryRecordV2[] = [];
    for (const match of matches ?? []) {
      const [{ data: players, error: playersError }, { data: results, error: resultsError }, { data: snapshots, error: snapshotsError }] = await Promise.all([
        this.client.from("match_players").select("*").eq("match_id", match.id).order("seat"),
        this.client.from("match_command_results").select("*").eq("match_id", match.id).order("created_at"),
        this.client.from("match_snapshots").select("*").eq("match_id", match.id).order("seq"),
      ]);
      if (playersError) throw playersError;
      if (resultsError) throw resultsError;
      if (snapshotsError) throw snapshotsError;
      const orderedPlayers = players ?? [];
      const initialSnapshot = (snapshots ?? []).find((snapshot) => Number(snapshot.seq) === 0);
      if (orderedPlayers.length !== 2 || !initialSnapshot || !match.setup || !match.current_state_hash) {
        throw new Error(`RECOVERY_RECORD_INCOMPLETE:${match.id}`);
      }
      records.push({
        creation: {
          matchId: match.id,
          mode: match.mode,
          seed: match.seed,
          players: orderedPlayers.map((player) => ({
            userId: player.user_id ?? player.guest_id,
            name: player.display_name,
            mainDeck: player.deck_snapshot.deck,
            rushDeck: player.deck_snapshot.rushDeck,
          })) as MatchCreationRecordV2["players"],
          setup: match.setup,
          initialState: initialSnapshot.state,
          recoveryVersions: {
            contractVersion: match.recovery_contract_version,
            journalVersion: match.journal_version,
            snapshotVersion: match.snapshot_version,
            stateHashVersion: match.state_hash_version,
          },
          initialStateHash: initialSnapshot.state_hash,
        },
        status: match.status,
        currentRevision: Number(match.current_seq),
        currentStateHash: match.current_state_hash,
        recoveryDeadline: Date.parse(match.updated_at) + MATCH_RECOVERY_CONTRACT_V2.recoveryWindowMs,
        commandResults: (results ?? []).map(commandResultFromRow),
        checkpoints: (snapshots ?? []).map((snapshot) => ({
          matchId: match.id,
          revision: Number(snapshot.seq),
          snapshotVersion: snapshot.snapshot_version,
          stateHash: snapshot.state_hash,
          ...checkpointPayload(snapshot.state),
        })),
      });
    }
    return records;
  }

  async quarantineMatch(matchId: string, reason: string): Promise<void> {
    const { error } = await this.client.from("matches").update({
      recovery_status: "quarantined",
      recovery_error: reason.slice(0, 2000),
      status: "aborted",
    }).eq("id", matchId);
    if (error) throw error;
  }

  async finalizeMatch(record: FinalizeMatchRecordV2): Promise<"stored" | "duplicate"> {
    const { data, error } = await this.client.rpc("finalize_match_v2", { p_terminal: record });
    if (error) throw error;
    const value = Array.isArray(data) ? data[0] : data;
    if (value !== "stored" && value !== "duplicate") throw new Error("FINALIZE_RPC_INVALID_RESPONSE");
    return value;
  }

  async loadReplay(matchId: string): Promise<MatchReplayArchiveV2 | null> {
    const { data: match, error: matchError } = await this.client
      .from("matches")
      .select("*")
      .eq("id", matchId)
      .maybeSingle();
    if (matchError) throw matchError;
    if (!match || match.status !== "finished") return null;
    const [playersResult, commandsResult, snapshotsResult, factResult] = await Promise.all([
      this.client.from("match_players").select("*").eq("match_id", matchId).order("seat"),
      this.client.from("match_command_results").select("*").eq("match_id", matchId).order("created_at"),
      this.client.from("match_snapshots").select("*").eq("match_id", matchId).order("seq"),
      this.client.from("match_facts_v2").select("fact").eq("match_id", matchId).maybeSingle(),
    ]);
    const firstError = playersResult.error ?? commandsResult.error ?? snapshotsResult.error ?? factResult.error;
    if (firstError) throw firstError;
    const players = playersResult.data ?? [];
    const snapshots = snapshotsResult.data ?? [];
    const initialSnapshot = snapshots.find((snapshot) => Number(snapshot.seq) === 0);
    if (!factResult.data?.fact) {
      throw new Error(`REPLAY_RECORD_INCOMPLETE:${matchId}`);
    }
    // Replay payloads may be pruned independently after their durable terminal fact exists.
    if (players.length !== 2 || !initialSnapshot || !match.setup || !match.final_state) return null;
    return {
      creation: creationRecordFromRows(match, players, initialSnapshot),
      commandResults: (commandsResult.data ?? []).map(commandResultFromRow),
      checkpoints: snapshots.map((snapshot) => checkpointFromRow(matchId, snapshot)),
      finalState: match.final_state,
      finalStateHash: match.current_state_hash,
      fact: factResult.data.fact as MatchFactV2,
    };
  }

  async availableReplayIds(matchIds: readonly string[]): Promise<ReadonlySet<string>> {
    if (!matchIds.length) return new Set();
    const { data, error } = await this.client.from("matches").select("id").in("id", matchIds)
      .eq("status", "finished").not("setup", "is", null).not("final_state", "is", null);
    if (error) throw error;
    return new Set((data ?? []).map(row => row.id));
  }

  async loadMatchFacts(page?: MatchFactPageQueryV2): Promise<MatchFactV2[]> {
    let query = this.client.from("match_facts_v2").select("fact");
    if (page) {
      const { before, limit, userId, archive } = page;
      if (archive?.matchId) query = query.eq("match_id", archive.matchId);
      if (archive?.player) query = query.contains("fact", { players: [{ displayName: archive.player }] });
      if (archive?.mode) query = query.eq("fact->>mode", archive.mode);
      if (archive?.engineVersion) query = query.eq("fact->>engineVersion", archive.engineVersion);
      if (archive?.from) query = query.gte("finished_at", archive.from);
      if (archive?.to) query = query.lt("finished_at", archive.to);
      if (page.rankedSeason) query = query.eq("fact->>mode", "ranked")
        .gte("finished_at", page.rankedSeason.start).lt("finished_at", page.rankedSeason.end);
      if (page.rankedSeason?.after) {
        const { finishedAt, matchId } = page.rankedSeason.after;
        query = query.or(`finished_at.gt.${finishedAt},and(finished_at.eq.${finishedAt},match_id.gt.${matchId})`);
      }
      if (userId !== undefined) query = query.contains("fact", { players: [{ userId }] });
      if (before) {
        const { finishedAt, matchId } = before;
        query = query.or(`finished_at.lt.${finishedAt},and(finished_at.eq.${finishedAt},match_id.lt.${matchId})`);
      }
      // Ratings are folded in chronological order. Replay pages always start with the newest match.
      query = page.rankedSeason
        ? query.order("finished_at", { ascending: true }).order("match_id", { ascending: true }).limit(limit)
        : query.order("finished_at", { ascending: false }).order("match_id", { ascending: false }).limit(limit);
    } else query = query.order("finished_at");
    const { data, error } = await query;
    if (error) throw error;
    return (data ?? []).map((row) => row.fact as MatchFactV2);
  }

  async loadPendingOutbox(limit: number): Promise<PendingMatchOutboxV2[]> {
    const { data, error } = await this.client.rpc("claim_match_outbox_v2", { p_limit: limit });
    if (error) throw error;
    return (data ?? []).map((row: any) => ({ event: row.payload, attempts: row.attempts }));
  }

  async markOutboxProcessed(eventId: string): Promise<void> {
    const { error } = await this.client.rpc("complete_match_outbox_v2", { p_event_id: eventId });
    if (error) throw error;
  }

  async inspectOperationalState(): Promise<PersistenceOperationalSnapshotV2> {
    const [outbox, quarantined] = await Promise.all([
      this.client.from("match_outbox_v2").select("created_at", { count: "exact" }).is("processed_at", null).order("created_at").limit(1),
      this.client.from("matches").select("id", { count: "exact", head: true }).eq("recovery_status", "quarantined"),
    ]);
    const firstError = outbox.error ?? quarantined.error;
    if (firstError) throw firstError;
    const oldest = outbox.data?.[0]?.created_at ? Date.parse(outbox.data[0].created_at) : null;
    return {
      pendingOutbox: outbox.count ?? 0,
      quarantinedMatches: quarantined.count ?? 0,
      oldestPendingOutboxAgeMs: oldest === null ? null : Math.max(0, Date.now() - oldest),
    };
  }
}

function creationRecordFromRows(match: any, players: any[], initialSnapshot: any): MatchCreationRecordV2 {
  return {
    matchId: match.id,
    mode: match.mode,
    seed: match.seed,
    players: players.map((player) => ({
      userId: player.user_id ?? player.guest_id,
      name: player.display_name,
      mainDeck: player.deck_snapshot.deck,
      rushDeck: player.deck_snapshot.rushDeck,
    })) as MatchCreationRecordV2["players"],
    setup: match.setup,
    initialState: initialSnapshot.state,
    recoveryVersions: {
      contractVersion: match.recovery_contract_version,
      journalVersion: match.journal_version,
      snapshotVersion: match.snapshot_version,
      stateHashVersion: match.state_hash_version,
    },
    initialStateHash: initialSnapshot.state_hash,
  };
}

function checkpointFromRow(matchId: string, snapshot: any) {
  return {
    matchId,
    revision: Number(snapshot.seq),
    snapshotVersion: snapshot.snapshot_version,
    stateHash: snapshot.state_hash,
    ...checkpointPayload(snapshot.state),
  };
}

function commandResultFromRow(row: any): PersistedCommandResultV2 {
  return {
    matchId: row.match_id,
    seat: row.seat,
    actorUserId: row.actor_user_id ?? row.actor_guest_id,
    commandId: row.command_id,
    expectedRevision: Number(row.expected_revision),
    command: row.command,
    accepted: row.accepted,
    revision: Number(row.result_revision),
    stateHash: row.state_hash,
    events: row.events ?? [],
    code: row.code ?? undefined,
    message: row.message ?? undefined,
  };
}

function parsePersistenceOutcome(data: unknown): CommandPersistenceOutcomeV2 {
  const value = (Array.isArray(data) ? data[0] : data) as any;
  if (!value || (value.kind !== "stored" && value.kind !== "duplicate") || !value.result) {
    throw new Error("PERSISTENCE_RPC_INVALID_RESPONSE");
  }
  return { kind: value.kind, result: commandResultFromRow(value.result) };
}
function checkpointPayload(snapshot: import("../ports/matchPersistencePortV2.js").MatchCheckpointRecordV2["state"] & Pick<import("../ports/matchPersistencePortV2.js").MatchCheckpointRecordV2,"study">) {
  const {study, ...state}=snapshot;
  return study ? {state, study} : {state};
}
