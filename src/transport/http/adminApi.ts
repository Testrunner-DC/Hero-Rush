import type { ArchiveFilter, IssueFilter, ManagedIssue, IssueChange } from "@hero-rush/protocol";
import type { ReplayDocumentV2, ReplayListPageV2 } from "./replayApi";
import { previewSession } from "../supabase/config";
import { battleV2HttpOrigin } from "./battleV2Http";

const tokenKey = "hero-rush:admin-session";
let localAdminToken:string|undefined;

export async function openPreviewAdmin(accessToken:string, signal:AbortSignal) {
  if(!previewSession)throw Error("Local preview only");
  const response=await fetch("/__preview/admin/session",{method:"POST",redirect:"error",signal,
    headers:{Authorization:"Bearer "+accessToken}});
  if(!response.ok)throw Error("本地管理会话已过期，请重新登录体验账号。");
  const {token}=await response.json();
  signal.throwIfAborted();
  localAdminToken=token;
  signal.addEventListener("abort",()=>{if(localAdminToken===token)localAdminToken=undefined;},{once:true});
}
export interface AdminOverview {
  expiresAt:number;
  backlog?:number|null;
  health?:AdminOperations["persistence"]|null;
  role: "owner"|"support"|"operations"|"effects"|"referee";
  notice: string;
  persistent: boolean;
  username: string;
  service: { battleV2Enabled: boolean; rulesetVersion: string; engineVersion: string; queuedPlayers: number; privateRooms: number; activeMatches: number; observers: number };
  effects: {
    atoms: Array<{ kind: string; label: string; category: string; description: string; stateCheckAfter: true }>;
    registeredEffects: Array<{ cardNo: string; effectId: string; label: string; activation: string | null; trigger: string | null; ruleRefs: string[]; requiresTargeting: boolean }>;
    implementedCards: Array<{ cardNo: string; ruleRefs: string[]; effectIds: string[]; tests: string[] }>;
  };
}
export interface AdminOperations {
  service: { queuedPlayers: number; privateRooms: number; activeMatches: number; observers: number };
  persistence: { pendingOutbox: number; quarantinedMatches: number; oldestPendingOutboxAgeMs: number | null };
  telemetry: {
    schemaVersion: 1;
    generatedAt: string;
    counters: Record<string, number>;
    gauges: Record<string, number>;
    observations: Record<string, { count: number; sum: number; max: number; average: number }>;
    recentIncidents: Array<{
      timestamp: string;
      level: "info" | "warn" | "error";
      event: string;
      context: Record<string, string | number | boolean | null>;
    }>;
  };
}
async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = localAdminToken ?? sessionStorage.getItem(tokenKey);
  const response = await fetch(`${battleV2HttpOrigin()}${path}`, {
    ...init, redirect: "error",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}), ...init.headers },
  });
  const body = await response.json().catch(() => ({})) as { error?: string } & T;
  if (response.status===401 && token && token===(localAdminToken??sessionStorage.getItem(tokenKey))) {
    localAdminToken=undefined;
    sessionStorage.removeItem(tokenKey);
    window.dispatchEvent(new Event("hra-admin-expired"));
  }
  if (!response.ok) throw new Error(body.error || `管理接口返回 ${response.status}`);
  return body;
}
export async function loginAdmin(username: string, password: string): Promise<void> { const result = await request<{ token: string }>("/api/admin/login", { method: "POST", body: JSON.stringify({ username, password }) }); sessionStorage.setItem(tokenKey, result.token); }
export function hasAdminSession(): boolean { return Boolean(sessionStorage.getItem(tokenKey)); }
export async function loadAdminOverview(summary=false): Promise<AdminOverview> { return request<AdminOverview>("/api/admin/overview"+(summary?"?summary=1":"")); }
export async function loadAdminOperations(): Promise<AdminOperations> { return request<AdminOperations>("/api/admin/operations"); }
export async function logoutAdmin(): Promise<void> { try { await request("/api/admin/logout", { method: "POST" }); } finally { if(localAdminToken)localAdminToken=undefined;else sessionStorage.removeItem(tokenKey); } }

export function accessRequest<T>(path:"seasons"|"audit"|"accounts"|"maintenance"|"ranked"|"analytics"|"tournaments",body?:object) {
  return request<T>("/api/admin/"+path,body ? {method:"POST",body:JSON.stringify(body)} : {});
}
export function searchArchive(filter: ArchiveFilter, before?: string) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(filter)) if (value) query.set(key, value);
  if (before) query.set("before", before);
  return request<ReplayListPageV2>("/api/admin/replays?" + query);
}

export function recentIssues(filter: IssueFilter = {}) {
  const params = new URLSearchParams();
  for (const [key,value] of Object.entries(filter)) if (value) params.set(key, String(value));
  return request<ManagedIssue[]>("/api/admin/issues?" + params);
}

export function changeTicket(id: string, input: IssueChange) {
  return request<ManagedIssue>("/api/admin/issues/" + encodeURIComponent(id), { method: "POST", body: JSON.stringify(input) });
}

export function authorizeReview(id: string, connection: string) {
  return request<{ grant: string }>("/api/admin/issues/" + encodeURIComponent(id) + "/review",
    { method: "POST", body: JSON.stringify({ connection }) });
}

export function reviewMatch(matchId: string) {
  return request<ReplayDocumentV2>("/api/admin/replays/" + encodeURIComponent(matchId) + "?view=timeline");
}
export const loadStudy=(target:string,query:string,signal:AbortSignal)=>
  request<import("@hero-rush/protocol").StudyReport>("/api/admin/analytics/"+target+"?"+query,{signal});
export const inspectRewards=(user:string)=>request<import("@hero-rush/protocol").RewardInspection|null>(
  "/api/admin/rewards",{method:"POST",body:JSON.stringify({user})});
export function createReviewTicket(match:string,input:import("@hero-rush/protocol").FeedbackInput){
  return request<{id:string}>("/api/admin/replays/"+encodeURIComponent(match)+"/issue",{method:"POST",body:JSON.stringify(input)});
}
