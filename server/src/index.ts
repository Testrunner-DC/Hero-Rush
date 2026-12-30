import {validateRestrictions} from "./matchmaking/seasonPlan.js";
import {assertProductionOwner} from "./admin/adminAuth.js";
import { AccessControls, configuredAccounts, type AccountPort } from "./admin/accountControls.js";
import { ReplayAccessErrorV2 } from "./replay/ReplayServiceV2.js";
import { randomBytes, randomUUID } from "node:crypto";
import { createServer, type RequestListener } from "node:http";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { WebSocketServer, WebSocket } from "ws";
import {
  ClientMessageV2Schema,
  PROTOCOL_VERSION_V2,
  type ServerMessageV2,
} from "@hero-rush/protocol";
import type { CardDatabase } from "@hero-rush/game-core";
import { SupabaseAuthVerifier, type IdentityVerifierV2 } from "./auth/supabaseAuth.js";
import { ResumeTokenCodecV2 } from "./auth/resumeTokenV2.js";
import { RewardService } from "./rewards/service.js";
import { loadCardCatalog } from "./catalog.js";
import { MatchCoordinatorV2 } from "./matchmaking/MatchCoordinatorV2.js";
import { InMemoryMatchStoreV2, type MatchStoreV2 } from "./store/matchStoreV2.js";
import { SupabaseMatchStoreV2 } from "./store/supabaseMatchStoreV2.js";
import type { ClientSession } from "./types.js";
import { createAdminRequestHandler } from "./admin/adminApi.js";
import { loadLocalEnvironment } from "./config/localEnv.js";
import { WebSocketConnectionPortV2, type ConnectionPortV2 } from "./ports/connectionPortV2.js";
import { loadReleaseIdentityV2 } from "./release/releaseIdentityV2.js";
import { OperationalTelemetryV2 } from "./operations/telemetryV2.js";
import { ReceiverAccessPolicyV2 } from "./access/receiverPolicyV2.js";

export interface GameServerOptions {
  trialArt?:readonly string[];
  previewCredit?:boolean;
  previewAdmin?: import("./admin/adminAuth.js").AdminAuthService;
  rewardEligible?: (userId:string)=>boolean;
  accountPort?: AccountPort;
  port?: number;
  host?: string;
  catalog?: CardDatabase;
  storeV2?: MatchStoreV2;
  connectionPortV2?: ConnectionPortV2;
  disconnectGraceMs?: number;
  enableBattleV2?: boolean;
  resumeTokenSecret?: string;
  telemetry?: OperationalTelemetryV2;
  identityVerifier?: IdentityVerifierV2;
  receiverPolicy?: ReceiverAccessPolicyV2;
  matchmakingPool?: (userId:string)=>string;
  /** Local preview can serve the web app and its hot reload socket on this listener. */
  webHandler?: RequestListener;
}

export async function createGameServer(options: GameServerOptions = {}) {
  const telemetry = options.telemetry ?? new OperationalTelemetryV2();
  const receiverPolicy = options.receiverPolicy ?? new ReceiverAccessPolicyV2();
  const battleV2Enabled = options.enableBattleV2 ?? process.env.BATTLE_V2_ENABLED === "true";
  const configuredResumeSecret = options.resumeTokenSecret ?? process.env.BATTLE_RESUME_TOKEN_SECRET;
  const productionBattleV2 = battleV2Enabled && process.env.NODE_ENV === "production";
  if (productionBattleV2 && process.env.BATTLE_V2_ENFORCE_CARD_POOL !== "true") {
    throw new Error("生产环境启用 V2 前必须设置 BATTLE_V2_ENFORCE_CARD_POOL=true");
  }
  if (productionBattleV2 && !configuredResumeSecret) {
    throw new Error("生产环境必须配置 BATTLE_RESUME_TOKEN_SECRET 才能安全恢复连接身份");
  }
  if (
    productionBattleV2
    && !options.storeV2
    && (!(process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL) || !process.env.SUPABASE_SERVICE_ROLE_KEY)
  ) {
    throw new Error("生产环境启用 V2 必须配置 Supabase URL 与 SUPABASE_SERVICE_ROLE_KEY，禁止降级为内存持久化");
  }
  if(productionBattleV2 && !options.storeV2){
    assertProductionOwner();
    if(!(process.env.SUPABASE_ANON_KEY??process.env.VITE_SUPABASE_ANON_KEY))throw Error("生产登录必须配置 Supabase 匿名密钥");
  }
  const catalog = options.catalog ?? await loadCardCatalog();
  const storeV2 = options.storeV2 ?? createStoreV2FromEnvironment();
  const rewards = (process.env.HRA_REWARDS_SHADOW==="true" ||
    (storeV2 instanceof InMemoryMatchStoreV2 && process.env.NODE_ENV!=="production" && process.env.HRA_REWARDS_SHADOW!=="false"))
    ? new RewardService(storeV2,catalog,options.rewardEligible,undefined,
      process.env.NODE_ENV==="production"?undefined:options.trialArt,
      process.env.NODE_ENV!=="production"&&storeV2 instanceof InMemoryMatchStoreV2&&options.previewCredit===true) : undefined;
  const connectionPortV2 = options.connectionPortV2 ?? new WebSocketConnectionPortV2();
  const coordinatorV2 = new MatchCoordinatorV2({
    onSettled:fact=>rewards?.afterMatch(fact),
    catalog,
    store: storeV2,
    connections: connectionPortV2,
    matchmakingPool:options.matchmakingPool,
    disconnectGraceMs: options.disconnectGraceMs,
    onOperationalEvent: (level, event, context) => {
      telemetry.event(level, event, context);
      if(event==="match.study_completed"&&typeof context?.bytes==="number"){
        telemetry.observe("study.bytes",context.bytes);
        if(context.complete===false)telemetry.increment("study.incomplete");
      }
      if (event === "match.command_completed") {
        if(typeof context?.collectionMs==="number")telemetry.observe("study.duration_ms",context.collectionMs);
        if (typeof context?.durationMs === "number") telemetry.observe("commands.duration_ms", context.durationMs);
        telemetry.increment(context?.accepted === true ? "commands.accepted" : "commands.rejected");
      }
    },
    receiverPolicy,
  });
  const controls = new AccessControls(options.accountPort ?? (options.storeV2 ? undefined : configuredAccounts()));
  await controls.load();
  for(const entry of Object.values(controls.policy.seasons.versions))validateRestrictions(entry.rules,catalog);
  coordinatorV2.rankings.configure(controls.policy.seasons);
  const recoverySummary = battleV2Enabled
    ? await coordinatorV2.restoreRecoverableMatches()
    : { restored: 0, quarantined: 0 };
  if(recoverySummary.restored){
    for(const d of await storeV2.tournaments.list())for(const t of d.tables){
      const room=t.match && coordinatorV2.getMatch(t.match);
      if(room){
        room.eventId=d.id;
        if(t.paused)await room.judge(true,async()=>{});
      }
    }
  }
  if (recoverySummary.restored > 0 || recoverySummary.quarantined > 0) {
    telemetry.event(recoverySummary.quarantined > 0 ? "warn" : "info", "recovery.completed", recoverySummary);
  }
  telemetry.increment("recovery.restored", recoverySummary.restored);
  telemetry.increment("recovery.quarantined", recoverySummary.quarantined);
  const auth = options.identityVerifier ?? new SupabaseAuthVerifier();
  const resumeSecret = configuredResumeSecret ?? randomBytes(32).toString("hex");
  const resumeTokens = new ResumeTokenCodecV2(resumeSecret);
  const port = options.port ?? Number.parseInt(process.env.PORT ?? "8081", 10);
  const host = options.host ?? process.env.HOST ?? "0.0.0.0";
  const allowedOrigins = new Set(
    (process.env.ALLOWED_ORIGINS ?? "")
      .split(",")
      .map((origin) => origin.trim())
      .filter(Boolean),
  );
  const releaseIdentity = loadReleaseIdentityV2();
  const clients = new Set<ClientSession>();
  controls.onPrint=(id,premium)=>{
    for(const player of clients)if(player.userId===id)player.premium=premium;
  };
  controls.onChange = id => {
    for (const player of clients) {
      if (id) {
        if (player.userId === id) player.ws.close(1008,"账号状态已变更，请重新登录");
      } else if (player.helloComplete && !player.matchId && !player.observedMatchId) {
        coordinatorV2.handleMessage(player,{type:"QUEUE_LEAVE_V2",protocolVersion:PROTOCOL_VERSION_V2,requestId:"maintenance"});
        if(!coordinatorV2.ownsSandbox(player)&&!reviews.owns(player))
          sendV2(player.ws,{type:"ERROR_V2",protocolVersion:PROTOCOL_VERSION_V2,code:"MAINTENANCE",message:controls.notice});
      }
    }
  };

  const { handle: adminHandler, reviews } = createAdminRequestHandler({
    adminAuth: host==="127.0.0.1" && process.env.NODE_ENV!=="production" && storeV2 instanceof InMemoryMatchStoreV2
      ? options.previewAdmin : undefined,
    rewards,
    onWardrobe:(owner,shop)=>{
      for(const player of clients)if(player.userId===owner){
        const before=player.wardrobe?.equipped.avatar;
        player.wardrobe=shop;
        if(before!==shop.equipped.avatar)coordinatorV2.refreshLook(player);
      }
    },
    controls,
    resumeTokens,
    feedbackGuests: new ResumeTokenCodecV2(`site-feedback:${resumeSecret}`),
    coordinatorV2,
    battleV2Enabled,
    allowedOrigins,
    releaseIdentity,
    telemetry,
    identityVerifier: auth,
    persistence: storeV2,
    catalog,
    receiverPolicy,
  });
  const httpServer = createServer((request, response) => {
    if (options.webHandler && !request.url?.startsWith("/api/")) {
      options.webHandler(request, response);
      return;
    }
    void adminHandler(request, response).catch((error: unknown) => {
      telemetry.event("error", "http.unhandled_error", { error: error instanceof Error ? error.message : "unknown" });
      if (!response.headersSent) response.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
      response.end(JSON.stringify({ error: "服务器内部错误" }));
    });
  });
  const wss = new WebSocketServer({
    ...(options.webHandler ? { noServer: true } : { server: httpServer }),
    maxPayload: 64 * 1024,
  });
  if (options.webHandler) {
    httpServer.on("upgrade", (request, socket, head) => {
      if (request.url?.split("?", 1)[0] !== "/ws/") return;
      wss.handleUpgrade(request, socket, head, (ws) => wss.emit("connection", ws, request));
    });
  }
  const alive = new Set<WebSocket>();

  wss.on("connection", (ws, request) => {
    telemetry.increment("websocket.connections_opened");
    telemetry.setGauge("websocket.active_connections", wss.clients.size);
    const origin = request.headers.origin;
    if (allowedOrigins.size > 0 && origin && !allowedOrigins.has(origin)) {
      ws.close(1008, "不允许的来源");
      return;
    }

    const session: ClientSession = {
      connectionId: randomUUID(),
      ws,
      userId: null,
      authenticated: false,
      helloComplete: false,
    };
    connectionPortV2.attach?.(session.connectionId, ws);
    clients.add(session);
    ws.once("close",()=>clients.delete(session));
    let authenticating = false;
    let rateWindowStartedAt = Date.now();
    let rateCount = 0;
    alive.add(ws);

    ws.on("pong", () => alive.add(ws));
    ws.on("message", async (raw) => {
      const now = Date.now();
      if (now - rateWindowStartedAt >= 10_000) {
        rateWindowStartedAt = now;
        rateCount = 0;
      }
      rateCount += 1;
      if (rateCount > 80) {
        telemetry.increment("websocket.rate_limited");
        ws.close(1008, "消息频率过高");
        return;
      }

      let json: unknown;
      try {
        json = JSON.parse(raw.toString());
      } catch {
        telemetry.increment("websocket.invalid_json");
        sendV2(ws, { type: "ERROR_V2", protocolVersion: PROTOCOL_VERSION_V2, code: "INVALID_JSON", message: "消息不是有效 JSON" });
        return;
      }
      const parsed = ClientMessageV2Schema.safeParse(json);
      if (!parsed.success) {
        telemetry.increment("websocket.invalid_message");
        sendV2(ws, { type: "ERROR_V2", protocolVersion: PROTOCOL_VERSION_V2, code: "INVALID_MESSAGE", message: parsed.error.issues[0]?.message ?? "消息格式无效" });
        return;
      }
      const message = parsed.data;
        if (!battleV2Enabled) {
          sendV2(ws, {
            type: "ERROR_V2",
            protocolVersion: PROTOCOL_VERSION_V2,
            code: "V2_DISABLED",
            message: "V2 对战入口当前未启用",
            requestId: "requestId" in message ? message.requestId : undefined,
          });
          return;
        }
        if (message.type === "PING_V2") {
          sendV2(ws, { type: "PONG_V2", protocolVersion: PROTOCOL_VERSION_V2, timestamp: message.timestamp });
          return;
        }
        if (message.type === "HELLO_V2") {
          if (session.helloComplete || authenticating) {
            sendV2(ws, {
              type: "ERROR_V2",
              protocolVersion: PROTOCOL_VERSION_V2,
              code: "HELLO_ALREADY_COMPLETED",
              message: "连接已经完成身份握手",
            });
            return;
          }
          authenticating = true;
          try {
            // A previous session must never override a new sign-in or restore login after logout.
            const recoveredIdentity = !message.accessToken && message.resumeToken
              ? resumeTokens.verify(message.resumeToken) ?? undefined
              : undefined;
            const identity = recoveredIdentity && !recoveredIdentity.authenticated
              ? recoveredIdentity : await auth.verify(message.accessToken, session.connectionId);
            const resumeToken = resumeTokens.issue(identity);
            session.userId = identity.userId;
            session.premium=identity.authenticated && (await controls.port?.premium(identity.userId).catch(()=>false)??false);
            session.wardrobe=identity.authenticated?await rewards?.wardrobe(identity.userId).catch(()=>undefined):undefined;
            session.authenticated = identity.authenticated;
            session.displayName = ("displayName" in identity && typeof identity.displayName === "string"
              && identity.displayName.trim().slice(0,24)) || "Player";
            session.helloComplete = true;
            session.protocolVersion = 2;
            telemetry.increment("authentication.succeeded");
            sendV2(ws, {
              type: "READY_V2",
              protocolVersion: PROTOCOL_VERSION_V2,
              connectionId: session.connectionId,
              userId: identity.userId,
              authenticated: identity.authenticated,
              resumeToken,
            });
          } catch (error) {
            telemetry.increment("authentication.failed");
            sendV2(ws, {
              type: "ERROR_V2",
              protocolVersion: PROTOCOL_VERSION_V2,
              code: "AUTH_FAILED",
              message: error instanceof Error ? error.message : "身份校验失败",
            });
            ws.close(1008, "身份校验失败");
          } finally {
            authenticating = false;
          }
          return;
        }
        if (!session.helloComplete || !session.userId || session.protocolVersion !== 2) {
          sendV2(ws, {
            type: "ERROR_V2",
            protocolVersion: PROTOCOL_VERSION_V2,
            code: "HELLO_REQUIRED",
            message: "请先完成 HELLO_V2 身份握手",
          });
          return;
        }
        if (message.type === "SANDBOX_REVIEW_V2" || reviews.owns(session)) {
          try { await reviews.route(session, message); }
          catch (error) {
            sendV2(ws, { type: "ERROR_V2", protocolVersion: PROTOCOL_VERSION_V2,
              code: error instanceof ReplayAccessErrorV2 ? error.code : "REVIEW_UNAVAILABLE",
              message: error instanceof ReplayAccessErrorV2 ? error.message : "复现授权失效或服务不可用，请返回后台重试" });
          }
          return;
        }
        if (controls.notice && (message.type === "SANDBOX_CREATE_V2" || message.type === "QUEUE_JOIN_V2" || message.type.startsWith("PRIVATE_ROOM_")
            || (message.type === "REMATCH_V2" && message.action === "ready"))) {
          sendV2(ws,{type:"ERROR_V2",protocolVersion:PROTOCOL_VERSION_V2,code:"MAINTENANCE",message:controls.notice,
            requestId:"requestId" in message ? message.requestId : undefined});
          return;
        }
        coordinatorV2.handleMessage(session, message, ()=>controls.notice);
        return;
    });

    ws.on("close", () => {
      alive.delete(ws);
      telemetry.increment("websocket.connections_closed");
      telemetry.setGauge("websocket.active_connections", Math.max(0, wss.clients.size - 1));
      coordinatorV2.disconnect(session);
      connectionPortV2.detach?.(session.connectionId, ws);
    });
    ws.on("error", (error) => {
      telemetry.event("warn", "websocket.error", { connectionId: session.connectionId, error: error.message });
    });
  });

  await new Promise<void>((resolveListening, reject) => {
    httpServer.once("listening", resolveListening);
    httpServer.once("error", reject);
    httpServer.listen(port, host);
  });

  const heartbeatTimer = setInterval(() => {
    for (const ws of wss.clients) {
      if (!alive.has(ws)) {
        ws.terminate();
        continue;
      }
      alive.delete(ws);
      ws.ping();
    }
  }, 30_000);

  const address = httpServer.address();
  const actualPort = typeof address === "object" && address ? address.port : port;

  return {
    wss,
    httpServer,
    coordinatorV2,
    telemetry,
    battleV2Enabled,
    port: actualPort,
    async close(): Promise<void> {
      clearInterval(heartbeatTimer);
      controls.dispose();
      await coordinatorV2.prepareForShutdown();
      for (const ws of wss.clients) ws.terminate();
      await new Promise<void>((resolveClose) => wss.close(() => resolveClose()));
      if (httpServer.listening) await new Promise<void>((resolveClose) => httpServer.close(() => resolveClose()));
      telemetry.event("info", "server.closed");
    },
  };
}

function createStoreV2FromEnvironment(): MatchStoreV2 {
  const url = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return url && serviceRoleKey
    ? new SupabaseMatchStoreV2(url, serviceRoleKey)
    : new InMemoryMatchStoreV2();
}

function sendV2(ws: WebSocket, message: ServerMessageV2): void {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message));
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1]);
if (isMain) {
  loadLocalEnvironment();
  const server = await createGameServer();
  server.telemetry.event("info", "server.listening", { port: server.port });
  const shutdown = async () => {
    await server.close();
    process.exit(0);
  };
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
}
