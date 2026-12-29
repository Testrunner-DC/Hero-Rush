import type { ReplayBoardFrameV2 } from "@hero-rush/protocol";
import { battleV2HttpOrigin } from "./battleV2Http";

export interface ReplaySummaryV2 {
  matchId: string;
  mode: "casual" | "ranked" | "private";
  players: Array<{ seat: 0 | 1; displayName: string; firstPlayer: boolean }>;
  winnerSeat: 0 | 1 | null;
  finishReason: "game_rule" | "surrender" | "disconnect_timeout" | "recovery_timeout" | "action_timeout";
  turnCount: number;
  finalRevision: number;
  rulesetVersion: string;
  engineVersion: string;
  cardDataVersion: string;
  finishedAt: string;
  viewerSeat: 0 | 1 | null;
  viewerDeckKey?: string;
}

export interface ReplayListPageV2 {
  items: ReplayHistoryItemV2[];
  nextBefore: string | null;
}

export interface ReplayHistoryItemV2 extends ReplaySummaryV2 {
  replayStatus: "available" | "unavailable" | "unsupported";
}

export interface ReplayDocumentV2 {
  practiceDeck?: { deck:string[]; rushDeck:string[] };
  replaySchemaVersion: 1;
  fact: ReplaySummaryV2;
  events: Array<Array<Record<string, unknown>>>;
  frames?: ReplayBoardFrameV2[];
  finalView: unknown;
  viewpoint: "public" | "player" | "referee" | "admin";
}

async function request<T>(path: string, accessToken: string): Promise<T> {
  const response = await fetch(`${battleV2HttpOrigin()}${path}`, {
    redirect: "error",
    headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json" },
  });
  const body = await response.json().catch(() => ({})) as T & { error?: string };
  if (!response.ok) throw new Error(response.status === 403 ? "REPLAY_FORBIDDEN"
    : response.status === 404 ? "REPLAY_NOT_FOUND" : response.status === 409 ? "REPLAY_INTEGRITY_FAILED" : "REPLAY_UNAVAILABLE");
  return body;
}

export function loadMyReplays(accessToken: string, before?: string): Promise<ReplayListPageV2> {
  const query = new URLSearchParams({ limit: "20" });
  if (before) query.set("before", before);
  return request(`/api/replays?${query}`, accessToken);
}

export function loadReplay(matchId: string, accessToken: string): Promise<ReplayDocumentV2> {
  return request(`/api/replays/${encodeURIComponent(matchId)}`, accessToken);
}
