import type { IncomingMessage, ServerResponse } from "node:http";
import {
  ATOMIC_OPERATION_CATALOG_V2,
  CARD_IMPLEMENTATIONS_V2,
  ENGINE_VERSION_V2,
  RULESET_VERSION_V2,
  effectRegistrySnapshotV2,
  type CardDatabase,
} from "@hero-rush/game-core";
import type { MatchCoordinatorV2 } from "../matchmaking/MatchCoordinatorV2.js";
import { AdminAuthService } from "./adminAuth.js";
import type { ReleaseIdentityV2 } from "../release/releaseIdentityV2.js";
import type { OperationalTelemetryV2 } from "../operations/telemetryV2.js";
import type { IdentityVerifierV2 } from "../auth/supabaseAuth.js";
import type { MatchPersistencePortV2 } from "../ports/matchPersistencePortV2.js";
import { ReplayAccessErrorV2, ReplayServiceV2 } from "../replay/ReplayServiceV2.js";
import { ReceiverAccessPolicyV2 } from "../access/receiverPolicyV2.js";

interface AdminApiOptions {
  coordinatorV2: MatchCoordinatorV2;
  battleV2Enabled: boolean;
  allowedOrigins: ReadonlySet<string>;
  releaseIdentity: ReleaseIdentityV2;
  telemetry: OperationalTelemetryV2;
  identityVerifier: IdentityVerifierV2;
  persistence: MatchPersistencePortV2;
  catalog: CardDatabase;
  receiverPolicy?: ReceiverAccessPolicyV2;
}

const attempts = new Map<string, { count: number; resetAt: number }>();

function json(response: ServerResponse, status: number, value: unknown): void {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  response.end(JSON.stringify(value));
}

async function readJson(request: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > 8 * 1024) throw new Error("请求内容过大");
    chunks.push(buffer);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}") as Record<string, unknown>;
}

function allowOrigin(request: IncomingMessage, response: ServerResponse, allowedOrigins: ReadonlySet<string>): boolean {
  const origin = request.headers.origin;
  if (!origin) return true;
  if (allowedOrigins.size > 0 && !allowedOrigins.has(origin)) return false;
  response.setHeader("Access-Control-Allow-Origin", origin);
  response.setHeader("Vary", "Origin");
  response.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
  response.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  return true;
}

export function createAdminRequestHandler(options: AdminApiOptions) {
  const auth = new AdminAuthService();
  const replay = new ReplayServiceV2(options.persistence, options.catalog);
  const receiverPolicy = options.receiverPolicy ?? new ReceiverAccessPolicyV2();
  return async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
    if (!allowOrigin(request, response, options.allowedOrigins)) {
      json(response, 403, { error: "不允许的来源" });
      return;
    }
    if (request.method === "OPTIONS") {
      response.writeHead(204);
      response.end();
      return;
    }
    const url = new URL(request.url ?? "/", "http://hero-rush.local");
    if (request.method === "GET" && url.pathname === "/api/health") {
      json(response, 200, {
        service: "hero-rush-authoritative-server",
        battleV2Enabled: options.battleV2Enabled,
        rulesetVersion: RULESET_VERSION_V2,
        release: options.releaseIdentity,
        adminConfigured: auth.configured,
      });
      return;
    }
    if (request.method === "GET" && url.pathname === "/api/ranked") {
      const identity = await authenticatePlayer(request, options.identityVerifier);
      if (!identity) return json(response, 401, { error: "AUTH_REQUIRED" });
      try {
        const standings = await options.coordinatorV2.rankings.standings();
        return json(response, 200, { ...standings.board(identity.userId), attributes: options.catalog.attributes });
      } catch {
        return json(response, 503, { error: "RANKED_UNAVAILABLE" });
      }
    }
    if (request.method === "GET" && url.pathname === "/api/replays") {
      const identity = await authenticatePlayer(request, options.identityVerifier);
      if (!identity) {
        json(response, 401, { error: "需要登录后查看对局记录" });
        return;
      }
      const viewer = receiverPolicy.replayViewer(identity.userId);
      const limit = Number.parseInt(url.searchParams.get("limit") ?? "20", 10);
      const before = url.searchParams.get("before") ?? undefined;
      try {
        json(response, 200, await replay.list(viewer!, Number.isFinite(limit) ? limit : 20, before));
      } catch (error) {
        respondReplayError(response, error);
      }
      return;
    }
    const replayMatch = request.method === "GET" ? url.pathname.match(/^\/api\/replays\/([^/]+)$/) : null;
    if (replayMatch) {
      const identity = await authenticatePlayer(request, options.identityVerifier);
      if (!identity) {
        json(response, 401, { error: "需要登录后查看对局录像" });
        return;
      }
      const viewer = receiverPolicy.replayViewer(identity.userId);
      try {
        json(response, 200, await replay.load(decodeURIComponent(replayMatch[1]), viewer!));
      } catch (error) {
        respondReplayError(response, error);
      }
      return;
    }
    if (request.method === "POST" && url.pathname === "/api/admin/login") {
      if (!auth.configured) {
        json(response, 503, { error: "管理员账号尚未配置" });
        return;
      }
      const remote = request.socket.remoteAddress ?? "unknown";
      const attempt = attempts.get(remote);
      if (attempt && attempt.resetAt > Date.now() && attempt.count >= 5) {
        json(response, 429, { error: "登录尝试过多，请稍后再试" });
        return;
      }
      try {
        const body = await readJson(request);
        const result = auth.login(String(body.username ?? ""), String(body.password ?? ""));
        if (!result) {
          const current = attempt && attempt.resetAt > Date.now() ? attempt : { count: 0, resetAt: Date.now() + 5 * 60_000 };
          attempts.set(remote, { ...current, count: current.count + 1 });
          json(response, 401, { error: "管理员名称或密码错误" });
          return;
        }
        attempts.delete(remote);
        json(response, 200, result);
      } catch (error) {
        json(response, 400, { error: error instanceof Error ? error.message : "登录请求无效" });
      }
      return;
    }
    if (!url.pathname.startsWith("/api/admin/")) {
      json(response, 404, { error: "接口不存在" });
      return;
    }
    const session = auth.authorize(request.headers.authorization);
    if (!session) {
      json(response, 401, { error: "管理员会话无效或已过期" });
      return;
    }
    if (request.method === "POST" && url.pathname === "/api/admin/logout") {
      auth.logout(request.headers.authorization);
      json(response, 200, { ok: true });
      return;
    }
    if (request.method === "GET" && url.pathname === "/api/admin/overview") {
      const registry = effectRegistrySnapshotV2();
      json(response, 200, {
        username: session.username,
        service: {
          battleV2Enabled: options.battleV2Enabled,
          rulesetVersion: RULESET_VERSION_V2,
          engineVersion: ENGINE_VERSION_V2,
          release: options.releaseIdentity,
          ...options.coordinatorV2.getStats(),
        },
        effects: {
          atoms: ATOMIC_OPERATION_CATALOG_V2,
          registeredEffects: registry,
          implementedCards: CARD_IMPLEMENTATIONS_V2,
        },
      });
      return;
    }
    if (request.method === "GET" && url.pathname === "/api/admin/operations") {
      const persistence = await options.persistence.inspectOperationalState();
      options.telemetry.setGauge("persistence.pending_outbox", persistence.pendingOutbox);
      options.telemetry.setGauge("persistence.quarantined_matches", persistence.quarantinedMatches);
      if (persistence.oldestPendingOutboxAgeMs !== null) options.telemetry.setGauge("persistence.oldest_pending_outbox_age_ms", persistence.oldestPendingOutboxAgeMs);
      json(response, 200, {
        service: options.coordinatorV2.getStats(),
        persistence,
        telemetry: options.telemetry.snapshot(),
      });
      return;
    }
    const adminReplayMatch = request.method === "GET" ? url.pathname.match(/^\/api\/admin\/replays\/([^/]+)$/) : null;
    if (adminReplayMatch) {
      try {
        json(response, 200, await replay.load(decodeURIComponent(adminReplayMatch[1]), { kind: "admin" }));
      } catch (error) {
        respondReplayError(response, error);
      }
      return;
    }
    json(response, 404, { error: "管理接口不存在" });
  };
}

async function authenticatePlayer(request: IncomingMessage, verifier: IdentityVerifierV2) {
  const token = request.headers.authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return null;
  try {
    const identity = await verifier.verify(token, "http-replay");
    return identity.authenticated ? identity : null;
  } catch {
    return null;
  }
}

function respondReplayError(response: ServerResponse, error: unknown): void {
  if (error instanceof ReplayAccessErrorV2) {
    const status = error.code === "INVALID_REPLAY_CURSOR" ? 400
      : error.code === "REPLAY_FORBIDDEN" ? 403 : error.code === "REPLAY_NOT_FOUND" ? 404 : 409;
    json(response, status, { error: error.message, code: error.code });
    return;
  }
  throw error;
}
