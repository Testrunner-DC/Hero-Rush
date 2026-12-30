import { createHash } from "node:crypto";
import type { RankedDeckClassificationV2 } from "../matchmaking/rankedArchetypesV2.js";
import type {
  AcceptedJournalEntryV2,
  GameStateV2,
  PlayerIndex,
} from "@hero-rush/game-core";

export const MATCH_FACT_SCHEMA_VERSION_V2 = 1 as const;
export const MATCH_OUTBOX_SCHEMA_VERSION_V2 = 1 as const;

export type MatchFinishReasonV2 =
  | "game_rule"
  | "surrender"
  | "disconnect_timeout"
  | "action_timeout"
  | "recovery_timeout";

export interface MatchFactPlayerV2 {
  seat: PlayerIndex;
  userId: string;
  displayName: string;
  firstPlayer: boolean;
  deckSnapshot: { mainDeck: string[]; rushDeck: string[] };
  deckHash: string;
  rankedDeck?: RankedDeckClassificationV2 | null;
}

export interface CardUsageFactV2 {
  seat: PlayerIndex;
  cardNo: string;
  action: "deploy" | "summon" | "move" | "attack" | "effect" | "keyword";
  count: number;
}

export interface MatchFactV2 {
  waitMs?: number[];
  disconnected?: boolean;
  study?: import("./cardStudy.js").CardStudy;
  observed?: {seat:PlayerIndex;no:string;kind:"placed"|"effect"}[];
  schemaVersion: typeof MATCH_FACT_SCHEMA_VERSION_V2;
  matchId: string;
  mode: "casual" | "ranked" | "private";
  rulesetVersion: string;
  engineVersion: string;
  cardDataVersion: string;
  players: [MatchFactPlayerV2, MatchFactPlayerV2];
  winnerSeat: PlayerIndex | null;
  finishReason: MatchFinishReasonV2;
  finalRevision: number;
  finalStateHash: string;
  turnCount: number;
  acceptedCommandCount: number;
  cardUsage: CardUsageFactV2[];
  finishedAt: string;
}

export interface MatchOutboxEventV2 {
  schemaVersion: typeof MATCH_OUTBOX_SCHEMA_VERSION_V2;
  eventId: string;
  topic: "match.finished.v2";
  aggregateId: string;
  fact: MatchFactV2;
  createdAt: string;
}

export interface FinalizeMatchRecordV2 {
  matchId: string;
  winnerSeat: PlayerIndex | null;
  reason: MatchFinishReasonV2;
  finalState: GameStateV2;
  finalStateHash: string;
  fact: MatchFactV2;
  outbox: MatchOutboxEventV2;
}

export interface MatchFactBuildInputV2 {
  matchId: string;
  mode: MatchFactV2["mode"];
  players: [
    { userId: string; name: string; mainDeck: string[]; rushDeck: string[] },
    { userId: string; name: string; mainDeck: string[]; rushDeck: string[] },
  ];
  state: GameStateV2;
  stateHash: string;
  journal: AcceptedJournalEntryV2[];
  winnerSeat: PlayerIndex | null;
  reason: MatchFinishReasonV2;
  finishedAt?: string;
  rankedDecks?: readonly [RankedDeckClassificationV2 | null, RankedDeckClassificationV2 | null];
}

export function buildMatchFactV2(input: MatchFactBuildInputV2): MatchFactV2 {
  const usage = new Map<string, CardUsageFactV2>();
  for (const entry of input.journal) {
    const reference = commandCardReference(entry.command);
    if (!reference) continue;
    const cardNo = input.state.cards[reference.cardId]?.cardNo;
    if (!cardNo) continue;
    const key = `${entry.actor}:${cardNo}:${reference.action}`;
    const current = usage.get(key);
    if (current) current.count += 1;
    else usage.set(key, { seat: entry.actor, cardNo, action: reference.action, count: 1 });
  }
  const finishedAt = input.finishedAt ?? new Date().toISOString();
  return {
    schemaVersion: MATCH_FACT_SCHEMA_VERSION_V2,
    matchId: input.matchId,
    mode: input.mode,
    rulesetVersion: input.state.match.rulesetVersion,
    engineVersion: input.state.match.engineVersion,
    cardDataVersion: input.state.match.cardDataVersion,
    players: input.players.map((player, seat) => ({
      seat: seat as PlayerIndex,
      userId: player.userId,
      displayName: player.name,
      firstPlayer: input.state.firstPlayer === seat,
      deckSnapshot: { mainDeck: [...player.mainDeck], rushDeck: [...player.rushDeck] },
      deckHash: stableDeckHash(player.mainDeck, player.rushDeck),
      ...(input.rankedDecks ? { rankedDeck: input.rankedDecks[seat] } : {}),
    })) as [MatchFactPlayerV2, MatchFactPlayerV2],
    winnerSeat: input.winnerSeat,
    finishReason: input.reason,
    finalRevision: input.state.revision,
    finalStateHash: input.stateHash,
    turnCount: input.state.turnNumber,
    acceptedCommandCount: input.journal.length,
    cardUsage: [...usage.values()].sort((left, right) =>
      left.seat - right.seat || left.cardNo.localeCompare(right.cardNo) || left.action.localeCompare(right.action)),
    finishedAt,
  };
}

export function buildFinalizeMatchRecordV2(input: MatchFactBuildInputV2): FinalizeMatchRecordV2 {
  const fact = buildMatchFactV2(input);
  return {
    matchId: input.matchId,
    winnerSeat: input.winnerSeat,
    reason: input.reason,
    finalState: structuredClone(input.state),
    finalStateHash: input.stateHash,
    fact,
    outbox: {
      schemaVersion: MATCH_OUTBOX_SCHEMA_VERSION_V2,
      eventId: `match.finished.v2:${input.matchId}`,
      topic: "match.finished.v2",
      aggregateId: input.matchId,
      fact: structuredClone(fact),
      createdAt: fact.finishedAt,
    },
  };
}

export function stableDeckHash(mainDeck: readonly string[], rushDeck: readonly string[]): string {
  return createHash("sha256")
    .update(JSON.stringify({ mainDeck: [...mainDeck].sort(), rushDeck: [...rushDeck].sort() }))
    .digest("hex");
}

function commandCardReference(command: AcceptedJournalEntryV2["command"]): {
  cardId: string;
  action: CardUsageFactV2["action"];
} | null {
  switch (command.type) {
    case "DEPLOY_BASE": return { cardId: command.cardId, action: "deploy" };
    case "SUMMON_CHARACTER": return { cardId: command.cardId, action: "summon" };
    case "MOVE_BATTLE_BASE": return { cardId: command.cardId, action: "move" };
    case "DECLARE_ATTACK": return { cardId: command.attackerId, action: "attack" };
    case "ACTIVATE_EFFECT": return { cardId: command.sourceCardId, action: "effect" };
    case "ACTIVATE_KEYWORD": return { cardId: command.sourceCardId, action: "keyword" };
    default: return null;
  }
}
