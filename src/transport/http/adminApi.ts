import { battleV2HttpOrigin } from "./battleV2Http";

const tokenKey = "hero-rush:admin-session";
export interface AdminOverview {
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
  const token = sessionStorage.getItem(tokenKey);
  const response = await fetch(`${battleV2HttpOrigin()}${path}`, {
    ...init, redirect: "error",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}), ...init.headers },
  });
  const body = await response.json().catch(() => ({})) as { error?: string } & T;
  if (!response.ok) throw new Error(body.error || `管理接口返回 ${response.status}`);
  return body;
}
export async function loginAdmin(username: string, password: string): Promise<void> { const result = await request<{ token: string }>("/api/admin/login", { method: "POST", body: JSON.stringify({ username, password }) }); sessionStorage.setItem(tokenKey, result.token); }
export function hasAdminSession(): boolean { return Boolean(sessionStorage.getItem(tokenKey)); }
export async function loadAdminOverview(): Promise<AdminOverview> { return request<AdminOverview>("/api/admin/overview"); }
export async function loadAdminOperations(): Promise<AdminOperations> { return request<AdminOperations>("/api/admin/operations"); }
export async function logoutAdmin(): Promise<void> { try { await request("/api/admin/logout", { method: "POST" }); } finally { sessionStorage.removeItem(tokenKey); } }
