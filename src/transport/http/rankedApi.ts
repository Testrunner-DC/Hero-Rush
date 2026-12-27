import { battleV2HttpOrigin } from "./battleV2Http";

export interface Standing {
  rank: number;
  name: string;
  points: number;
  wins: number;
  losses: number;
  draws: number;
  delta: number;
}
export interface RankedTable {
  season: string;
  players: number;
  me: Standing;
  leaders: Standing[];
}

export async function loadRankings(token: string, signal: AbortSignal): Promise<RankedTable> {
  const response = await fetch(battleV2HttpOrigin() + "/api/ranked", {
    signal, redirect: "error", headers: { Authorization: "Bearer " + token, Accept: "application/json" },
  });
  if (!response.ok) throw new Error("RANKED_UNAVAILABLE");
  return response.json();
}
