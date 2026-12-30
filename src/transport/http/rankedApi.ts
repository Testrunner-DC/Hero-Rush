import { battleV2HttpOrigin } from "./battleV2Http";

export async function loadNews(token:string,signal:AbortSignal):Promise<import("@hero-rush/protocol").RankedFeed>{
  const response=await fetch(battleV2HttpOrigin()+"/api/ranked?broadcasts=1",{
    signal,redirect:"error",cache:"no-store",headers:{Authorization:"Bearer "+token},
  });
  if(!response.ok)throw Error("RANKED_UNAVAILABLE");
  return response.json();
}
export interface Standing {
  tier?:string;
  remaining?:number;
  rank: number;
  name: string;
  points: number;
  wins: number;
  losses: number;
  draws: number;
  delta: number;
}
export interface RankedTable {
  window:import("@hero-rush/protocol").SeasonWindow;
  serverTime:number;
  nextStart?:string|null;
  history:{id:string;name:string}[];
  settings:import("@hero-rush/protocol").SeasonRules;
  award?:{id:string;label:string}|null;
  season: string;
  players: number;
  me: Standing;
  leaders: Standing[];
  environment: RankedEnvironment;
  attributes: Record<string, { name: string; color: string }>;
}

export interface RankedEnvironment {
  matches: number;
  totalAppearances: number;
  classifiedAppearances: number;
  minimumDecided: number;
  rows: {
    id: string;
    name: Record<"en" | "zh" | "th", string>;
    colorVariants: { colors: number[]; appearances: number }[];
    appearances: number;
    decided: number;
    playRate: number;
    winRate: number | null;
  }[];
}

export type ReviewRow={action:"appeal"|"hold"|"restore"|"void"|"confirm";version:number;state:"hold"|"void"|"valid";
  created_at:string;actor?:string;reason?:string;match_id:string};
export async function rankAppeal(token:string,input:object):Promise<ReviewRow[]>{
  const result=await fetch(battleV2HttpOrigin()+"/api/ranked/appeal",{method:"POST",redirect:"error",
    headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify(input)});
  if(!result.ok)throw Error();
  return result.json();
}
export async function loadRankings(token: string, signal: AbortSignal, period=""): Promise<RankedTable> {
  const response = await fetch(battleV2HttpOrigin() + "/api/ranked"+(period?"?period="+encodeURIComponent(period):""), {
    signal, redirect: "error", headers: { Authorization: "Bearer " + token, Accept: "application/json" },
  });
  if (!response.ok) throw new Error("RANKED_UNAVAILABLE");
  const serverTime=Date.parse(response.headers.get("Date")??"");
  return {...await response.json(),serverTime:Number.isFinite(serverTime)?serverTime:Date.now()};
}
