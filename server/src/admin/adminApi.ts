import {seasonOverview} from "../matchmaking/seasonPlan.js";
import {accessAt} from "./sitePolicy.js";
import { cardReport } from "../operations/cardAnalytics.js";
import { InvalidStudy } from "../operations/studyScope.js";
import {TournamentService} from "../tournament/service.js";
import {EventError,type Actor,type Intent} from "../tournament/event.js";
import type { AccessControls } from "./accountControls.js";
import { review } from "../matchmaking/rankReview.js";
import { operationSample } from "../operations/matchAnalytics.js";
import { randomUUID } from "node:crypto";
import { isIP } from "node:net";
import { IssueArchiveUnavailable } from "../ports/issueStore.js";
import { issueFilter, changeIssue, myIssues } from "../replay/issueWorkflow.js";
import { ReviewSandboxes } from "./reviewSandbox.js";
import { feedbackContext } from "@hero-rush/protocol";
import type { ResumeTokenCodecV2 } from "../auth/resumeTokenV2.js";
import { archiveFilter, FeedbackError, submitFeedback, submitGeneralFeedback } from "../replay/feedback.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import {
  ATOMIC_OPERATION_CATALOG_V2,
  CARD_IMPLEMENTATIONS_V2,
  CARD_DATA_VERSION_V2,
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

import {parseIntent,ShopConflict,type Wardrobe} from "../rewards/shop.js";
import { RewardConflict,type RewardService } from "../rewards/service.js";
interface AdminApiOptions {
  adminAuth?: AdminAuthService;
  rewards?:RewardService;
  onWardrobe?:(owner:string,shop:Wardrobe)=>void;
  controls: AccessControls;
  coordinatorV2: MatchCoordinatorV2;
  battleV2Enabled: boolean;
  allowedOrigins: ReadonlySet<string>;
  releaseIdentity: ReleaseIdentityV2;
  telemetry: OperationalTelemetryV2;
  identityVerifier: IdentityVerifierV2;
  resumeTokens: ResumeTokenCodecV2;
  feedbackGuests: ResumeTokenCodecV2;
  persistence: MatchPersistencePortV2;
  catalog: CardDatabase;
  receiverPolicy?: ReceiverAccessPolicyV2;
}

const attempts = new Map<string, { count: number; resetAt: number }>();

function json(response: ServerResponse, status: number, value: unknown): void {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  response.end(JSON.stringify(value));
}

async function readJson(request: IncomingMessage,limit=8*1024): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > limit) throw new Error("请求内容过大");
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
  const auth = options.adminAuth ?? new AdminAuthService();
  const resets = new Map<string,{until:number;n:number}>();
  const issues = options.persistence.issues;
  const feedbackRequests = new Map<string, number>();
  const feedbackGuests = new Map<string, number>();
  let resetFeedbackAt = 0;
  const takeFeedbackRequest = (counts: Map<string, number>, key: string, limit: number) => {
    const now = Date.now();
    if (now >= resetFeedbackAt) {
      feedbackRequests.clear();
      feedbackGuests.clear();
      resetFeedbackAt = now + 60_000;
    }
    const used = counts.get(key) ?? 0;
    if (used >= limit || (!used && counts.size >= 4096)) return false;
    counts.set(key, used + 1);
    return true;
  };
  const reportIdentity = async (request: IncomingMessage, resume?: string, includeSiteGuests = false) => resume
    ? options.resumeTokens.verify(resume) ?? (includeSiteGuests ? options.feedbackGuests.verify(resume) : null)
    : authenticatePlayer(request, options.identityVerifier);
  const cardNumbers = new Set(options.catalog.cards.map(card => card.card_no));
  const replay = new ReplayServiceV2(options.persistence, options.catalog);
  const receiverPolicy = options.receiverPolicy ?? new ReceiverAccessPolicyV2();
  const tournaments=new TournamentService(options.persistence,options.coordinatorV2,options.catalog,()=>receiverPolicy.publicEnabled);
  async function tournament(req:IncomingMessage,res:ServerResponse,actor:Actor){
    try{
      const b=await readJson(req) as unknown as Intent;
      const premium=!actor.staff&&b.action==="join"&&await options.controls.port?.premium(actor.id);
      const owned=!actor.staff&&b.action==="join"?(await options.rewards?.wardrobe(actor.id))?.owned:undefined;
      json(res,200,await tournaments.handle(actor,b,premium,owned));
    }catch(e){json(res,409,{error:e instanceof EventError?e.message:"赛事服务暂不可用，请刷新确认"});}
  }
  const reviews = new ReviewSandboxes(auth, issues, replay, options.catalog);
  const handle = async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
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
    if (url.pathname === "/api/access" && request.method === "GET") {
      return json(response,200,accessAt(options.controls.policy));
    }
    if (request.method === "POST" && ["/api/recovery/issue","/api/recovery/reset"].includes(url.pathname)) {
      const remote = request.socket.remoteAddress ?? "local";
      const now = Date.now();
      for (const [key, item] of resets) if (item.until <= now) resets.delete(key);
      const limit = resets.get(remote) ?? {until:now+60000,n:0};
      if (++limit.n>10 || resets.size>4096) return json(response,429,{error:"操作过于频繁，请稍后重试"});
      resets.set(remote,limit);
      if (!options.controls.port) return json(response,503,{error:"当前环境未启用账号恢复"});
      try {
        const body = await readJson(request);
        if (url.pathname.endsWith("/issue")) {
          const player = await authenticatePlayer(request,options.identityVerifier);
          if (!player) return json(response,401,{error:"请重新登录"});
          return json(response,200,await options.controls.issue(player.userId,body.password));
        }
        return json(response,200,await options.controls.redeem(body.token,body.password));
      } catch {
        return json(response,400,{error:url.pathname.endsWith("/issue")?"无法验证当前密码或账号服务不可用":"恢复凭证无效、已过期或无法重设密码"});
      }
    }
    if(request.method==="POST"&&url.pathname==="/api/rewards"){
      const user=await authenticatePlayer(request,options.identityVerifier);
      if(!user)return json(response,401,{error:"login"});
      if(!options.rewards)return json(response,503,{error:"disabled"});
      const body=await readJson(request).catch(()=>null);
      if(!body||typeof body!=="object")return json(response,400,{error:"input"});
      const {action,offset=0,requestId,slot,version,match}=body;
      if(action==="buy"||action==="equip"){
        try{
          const result=await options.rewards.sync(user.userId,undefined,0,parseIntent(body));
          if(result.shop)options.onWardrobe?.(user.userId,result.shop);
          return json(response,200,result);
        }catch(e){return json(response,e instanceof ShopConflict||e instanceof RewardConflict?409:503,{error:"refresh"});}
      }
      const fields=action==="swap"?["action","slot","version","requestId"]:action==="open"?["action","offset","match"]:["action"];
      if(Object.keys(body).some(k=>!fields.includes(k))||typeof offset!=="number"||!Number.isSafeInteger(offset)||offset<0||offset>30000||offset%30||
        (match!==undefined&&(typeof match!=="string"||!match||match.length>128)))
        return json(response,400,{error:"input"});
      try{
        if(action==="enroll"){
          const loginAward=await options.rewards.enroll(user.userId);
          return json(response,200,{ok:true,loginAward});
        }
        if(action==="open")return json(response,200,await options.rewards.open(user.userId,offset,match));
        if(action==="swap"&&typeof requestId==="string"&&/^[a-zA-Z0-9-]{8,64}$/.test(requestId)&&
          typeof slot==="string"&&slot.length<50&&typeof version==="number"&&Number.isSafeInteger(version))
          return json(response,200,await options.rewards.sync(user.userId,{slot,requestId,version}));
        return json(response,400,{error:"input"});
      }catch(e){return json(response,e instanceof RewardConflict?409:503,{error:e instanceof RewardConflict?"refresh":"unavailable"});}
    }
    if(request.method==="POST"&&url.pathname==="/api/tournaments"){
      const user=await authenticatePlayer(request,options.identityVerifier);
      if(!user)return json(response,401,{error:"请先登录"});
      return tournament(request,response,{staff:false,id:user.userId,name:user.displayName||user.userId.slice(0,8)});
    }
    if(request.method==="GET" && url.pathname==="/api/print-access"){
      const player=await authenticatePlayer(request,options.identityVerifier);
      if(!player)return json(response,401,{error:"请先登录"});
      return json(response,200,{shop:await options.rewards?.wardrobe(player.userId),canUsePremiumVariants:await options.controls.port?.premium(player.userId)??false});
    }
    if(request.method==="POST" && url.pathname==="/api/ranked/appeal"){
      const player=await authenticatePlayer(request,options.identityVerifier);
      if(!player)return json(response,401,{error:"请先登录"});
      try{return json(response,200,await review(options.persistence,player.userId,false,await readJson(request)));}
      catch{return json(response,409,{error:"无法申诉，请检查对局与处理状态"});}
    }
    if (request.method === "GET" && url.pathname === "/api/ranked") {
      const identity = await authenticatePlayer(request, options.identityVerifier);
      if (!identity) return json(response, 401, { error: "AUTH_REQUIRED" });
      try {
        if(url.searchParams.has("broadcasts"))return json(response,200,await options.coordinatorV2.rankings.feed(options.controls.policy.broadcast));
        const period=url.searchParams.get("period");
        const history=options.coordinatorV2.rankings.history();
        if(period)return json(response,200,{...await options.coordinatorV2.rankings.period(period,identity.userId),history,attributes:options.catalog.attributes});
        const standings = await options.coordinatorV2.rankings.standings();
        return json(response, 200, { ...standings.board(identity.userId), nextStart:options.coordinatorV2.rankings.nextStart(standings.season), history, attributes: options.catalog.attributes });
      } catch {
        return json(response, 503, { error: "RANKED_UNAVAILABLE" });
      }
    }
    if (request.method === "GET" && url.pathname === "/api/my-issues") {
      const resume = request.headers.authorization?.match(/^Resume (\S+)$/)?.[1];
      const identity = await reportIdentity(request, resume, true);
      if (!identity || (resume && identity.authenticated)) return json(response, 401, { error: "AUTH_REQUIRED" });
      try { return json(response, 200, await myIssues(issues, identity.userId, issueFilter(url.searchParams))); }
      catch (error) { return respondReplayError(response, error); }
    }
    if (request.method === "POST" && url.pathname === "/api/feedback/guest") {
      const remote = request.socket.remoteAddress ?? "unknown";
      const forwarded = request.headers["x-forwarded-for"];
      const peer = /^(?:127\.0\.0\.1|::1|::ffff:127\.0\.0\.1)$/.test(remote) && typeof forwarded === "string"
        ? forwarded.split(",").at(-1)?.trim() : undefined;
      if (!takeFeedbackRequest(feedbackGuests, peer && isIP(peer) ? peer : remote, 15)) return json(response, 429, { error: "FEEDBACK_LIMIT" });
      // Feedback visitors do not depend on whether anonymous multiplayer is enabled.
      const identity = { userId: `guest:feedback:${randomUUID()}`, authenticated: false };
      return json(response, 200, { resumeToken: options.feedbackGuests.issue(identity) });
    }
    if (request.method === "POST" && url.pathname === "/api/feedback") {
      const resume = request.headers.authorization?.match(/^Resume (\S+)$/)?.[1];
      const identity = await reportIdentity(request, resume, true);
      if (!identity || (resume && identity.authenticated)) return json(response, 401, { error: "AUTH_REQUIRED" });
      if (!takeFeedbackRequest(feedbackRequests, identity.userId, 30)) return json(response, 429, { error: "FEEDBACK_LIMIT" });
      try {
        const body = await readJson(request).catch(() => { throw new FeedbackError(400); });
        return json(response, 200, await submitGeneralFeedback(issues, identity.userId, body));
      } catch (error) { return respondReplayError(response, error); }
    }
    const feedback = url.pathname.match(/^\/api\/feedback\/([a-zA-Z0-9_-]{1,160})$/);
    if (feedback && (request.method === "GET" || request.method === "POST")) {
      const matchId = feedback[1];
      const resume = request.headers.authorization?.match(/^Resume (\S+)$/)?.[1];
      const identity = await reportIdentity(request, resume);
      if (!identity) return json(response, 401, { error: "AUTH_REQUIRED" });
      const { userId } = identity;
      if (!takeFeedbackRequest(feedbackRequests, userId, 30)) return json(response, 429, { error: "FEEDBACK_LIMIT" });
      const room = options.coordinatorV2.getMatch(matchId);
      try {
        let context = room?.feedbackPoints(userId);
        if (room && !context) return json(response, 403, { error: "NOT_PARTICIPANT" });
        if (!context) {
          // Resume credentials never grant staff privileges or access to raw archives.
          const viewer = resume ? { kind: "player" as const, userId } : receiverPolicy.replayViewer(userId)!;
          const doc = await replay.load(matchId, viewer, "feedback");
          if (viewer.kind === "referee") await issues.recordRead({ matchId, role: "referee", viewer: userId, readAt: new Date().toISOString() });
          context = feedbackContext(doc.fact, doc.events);
        }
        if (request.method === "GET") return json(response, 200, context);
        const body = await readJson(request).catch(() => { throw new FeedbackError(400); });
        return json(response, 200, await submitFeedback(issues, userId, context, body, cardNumbers));
      } catch (error) { return respondReplayError(response, error); }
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
        const doc = await replay.load(decodeURIComponent(replayMatch[1]), viewer!);
        if (viewer?.kind === "referee") await issues.recordRead({
          matchId: doc.fact.matchId, role: "referee", viewer: identity.userId, readAt: new Date().toISOString(),
        });
        json(response, 200, doc);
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
        options.telemetry.event("info","admin.login",{actor:result.username});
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
    const role = session.role;
    const can = (...roles:typeof session.role[]) => role === "owner" || roles.includes(role);
    const path = url.pathname;
    const gate = (role==="owner"&&path==="/api/admin/rewards") || path === "/api/admin/overview" ||
      ((path==="/api/admin/analytics"||path.startsWith("/api/admin/analytics/")) && can("operations")) ||
      (path==="/api/admin/tournaments" && can("referee")) ||
      (path==="/api/admin/ranked" && can("referee")) ||
      (path === "/api/admin/accounts" && can("support")) ||
      (["/api/admin/operations","/api/admin/seasons","/api/admin/maintenance","/api/admin/audit"].includes(path) && can("operations")) ||
      (["/api/admin/replays","/api/admin/issues"].some(p => path === p || path.startsWith(p + "/")) && can("referee"));
    if (!gate) {
      options.telemetry.event("warn","admin.denied",{actor:session.username,role});
      return json(response,403,{error:"此角色无操作权限"});
    }
    const controls = options.controls;
    if(path==="/api/admin/seasons"){
      const coordinator=options.coordinatorV2;
      const inspect=async()=>{
        const now=new Date();
        const played=await coordinator.rankings.played(coordinator.rankings.bounds(now));
        return seasonOverview(controls.policy,coordinator.rankedTraffic(),played,now);
      };
      try{
        if(request.method==="POST"){
          const body=await readJson(request,1024*1024);
          const apply=async()=>{
            try{await controls.changeSeason(session.username,body,inspect,options.catalog);}
            finally{coordinator.rankings.configure(controls.policy.seasons);}
          };
          if(body.action==="current")await coordinator.editCurrentSeason(apply);
          else await apply();
        }else if(request.method!=="GET")return json(response,405,{error:"GET / POST"});
        return json(response,200,await inspect());
      }catch(error){
        const code=error instanceof Error?error.message:"";
        if(["STALE_POLICY","LOCKED","CUTOVER","BUSY"].includes(code))return json(response,409,{error:code});
        return json(response,400,{error:["INVALID_WINDOW","INVALID_RESTRICTION"].includes(code)?code:"请核对赛季配置和版本"});
      }
    }
    if(path==="/api/admin/tournaments"&&request.method==="POST"){
      return tournament(request,response,{staff:true,id:"admin:"+session.username,name:session.username});
    }
    const report=path.match(/^\/api\/admin\/analytics\/(global|cards)(?:\/([A-Za-z0-9-]+))?$/);
    if(report && request.method==="GET"){
      const controller=new AbortController();
      response.once("close",()=>controller.abort());
      try{
        if(report[1]==="global"&&report[2])throw new InvalidStudy();
        const data=await cardReport(options.persistence,options.catalog,url.searchParams,report[2]??report[1],role==="owner",controller.signal);
        if(role==="owner"&&data.detail?.evidence.length)await controls.record(session.username,"查询单卡证据",report[2],data.snapshot.slice(0,16));
        return json(response,200,data);
      }catch(e){
        if(controller.signal.aborted)return;
        return json(response,e instanceof InvalidStudy?400:503,{error:"请检查筛选范围，导出前请刷新数据"});
      }
    }
    if(path==="/api/admin/rewards"&&request.method==="POST"&&role==="owner"){
      try{
        const {user}=await readJson(request);
        if(typeof user!=="string"||!user||user.length>100)throw Error();
        await controls.record(session.username,"查询奖励",user,"只读核查");
        const store=options.persistence.rewards;
        const wallet=await store.load(user);
        if(!wallet)return json(response,200,null);
        if(wallet.schema!==1||wallet.catalog!==CARD_DATA_VERSION_V2)throw Error();
        const history=(await store.history(user,0)).slice(0,30).map(({slot,id,delta,balance,at})=>({slot,id,delta,balance,at}));
        return json(response,200,{balance:wallet.balance,earned:wallet.earned,history,
          inconsistent:history.some((r,i)=>r.balance!==(i?history[i-1].balance-history[i-1].delta:wallet.balance)),
          tasks:wallet.items.filter(i=>!i.replacedAt&&(i.end===null||i.end>Date.now())).map(({slot,id,current,credited})=>({slot,id,current,credited}))});
      }catch{return json(response,400,{error:"请检查用户 ID"});}
    }
    if(path==="/api/admin/analytics" && request.method==="GET"){
      try{return json(response,200,await operationSample(options.persistence,options.catalog));}
      catch{return json(response,503,{error:"统计暂不可用"});}
    }
    if(path==="/api/admin/ranked"){
      try{
        if(request.method==="GET") return json(response,200,await options.persistence.reviews.list());
        if(request.method!=="POST")return json(response,405,{error:"请求无效"});
        const body=await readJson(request);
        const rows=await review(options.persistence,session.username,true,body);
        if(body.action!=="read"){
          options.coordinatorV2.rankings.invalidate();
          void options.rewards?.reviewed(String(body.matchId)).catch(()=>console.warn("Reward review deferred"));
        }
        return json(response,200,rows);
      }catch{return json(response,409,{error:"请核对排位对局号、原因和处理版本"});}
    }
    if (request.method === "GET" && path === "/api/admin/audit") return json(response,200,await controls.history());
    if(path==="/api/admin/maintenance" && request.method==="GET")return json(response,200,controls.policy);
    if (path === "/api/admin/accounts" || path === "/api/admin/maintenance") {
      try {
        if (request.method !== "POST") return json(response,405,{error:"只接受 POST"});
        const input = await readJson(request);
        if (path.endsWith("/accounts") && input.action === "lookup") {
          if (!controls.port) return json(response,503,{error:"当前环境未配置账号数据库"});
          if (typeof input.username !== "string" || !/^[a-z0-9][a-z0-9_-]{2,23}$/i.test(input.username)) throw Error();
          await controls.record(session.username,"查询账号",input.username,"精确查询");
          return json(response,200,await controls.port.lookup(input.username));
        }
        if(path.endsWith("/accounts") && input.action==="print"){
          if(role!=="owner")return json(response,403,{error:"仅主管理员可管理异画"});
          return json(response,200,await controls.change(session.username,"print",input));
        }
        if (path.endsWith("/accounts") && input.action !== "restrict") return json(response,400,{error:"请选择账号操作"});
        return json(response,200,await controls.change(session.username,path.endsWith("/accounts")?"restriction":"maintenance",input));
      } catch { return json(response,400,{error:"操作失败，请核对账号、原因和最新状态"}); }
    }
    if (request.method === "GET" && url.pathname === "/api/admin/overview") {
      const summary=url.searchParams.has("summary");
      const backlog=summary&&can("referee")?await issues.search({status:"open"}).then(rows=>rows.length).catch(()=>null):null;
      const health=summary&&can("operations")?await options.persistence.inspectOperationalState().catch(()=>null):null;
      const rules=can("effects")&&!url.searchParams.has("summary");
      json(response, 200, {
        username: session.username, expiresAt:session.expiresAt,
        ...(summary?{backlog,health}:{}),
        role, notice:controls.notice, persistent:Boolean(controls.port),
        service: {
          battleV2Enabled: options.battleV2Enabled,
          rulesetVersion: RULESET_VERSION_V2,
          engineVersion: ENGINE_VERSION_V2,
          release: options.releaseIdentity,
          ...options.coordinatorV2.getStats(),
        },
        effects: {
          atoms: rules ? ATOMIC_OPERATION_CATALOG_V2 : [],
          registeredEffects: rules ? effectRegistrySnapshotV2() : [],
          implementedCards: rules ? CARD_IMPLEMENTATIONS_V2 : [],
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
    const ticket=request.method==="POST"&&path.match(/^\/api\/admin\/replays\/([a-f0-9-]+)\/issue$/);
    if(ticket){
      if(role!=="owner")return json(response,403,{error:"仅主管理员可从档案新建工单"});
      try{
        const body=await readJson(request).catch(()=>{throw new FeedbackError(400);});
        const doc=await replay.load(ticket[1],{kind:"admin"},"feedback");
        await issues.recordRead({matchId:ticket[1],role:"admin",viewer:session.username,readAt:new Date().toISOString()});
        return json(response,200,await submitFeedback(issues,"admin:"+session.username,feedbackContext(doc.fact,doc.events),body,cardNumbers));
      }catch(error){return respondReplayError(response,error);}
    }
    const edit = request.method === "POST" && url.pathname.match(/^\/api\/admin\/issues\/([a-f0-9-]+)(\/review)?$/);
    if (edit) {
      try {
        const body = await readJson(request).catch(() => { throw new FeedbackError(400); });
        if (edit[2]) return json(response, 200, await reviews.issue(request.headers.authorization!, edit[1], body?.connection));
        return json(response, 200, await changeIssue(issues, edit[1], session.username, body));
      } catch (error) { return respondReplayError(response, error); }
    }
    if (request.method === "GET" && (url.pathname === "/api/admin/replays" || url.pathname === "/api/admin/issues")) {
      try {
        if (url.pathname === "/api/admin/issues") return json(response, 200, await issues.search(issueFilter(url.searchParams)));
        const filter = archiveFilter(url.searchParams);
        return json(response, 200, await replay.list({ kind: "admin" }, 20, url.searchParams.get("before") ?? undefined, filter));
      } catch (error) { return respondReplayError(response, error); }
    }
    const adminReplayMatch = request.method === "GET" ? url.pathname.match(/^\/api\/admin\/replays\/([^/]+)$/) : null;
    if (adminReplayMatch) {
      try {
        const doc = await replay.load(decodeURIComponent(adminReplayMatch[1]), { kind: "admin" }, url.searchParams.get("view") === "timeline" ? "timeline" : "viewer");
        await issues.recordRead({ matchId: doc.fact.matchId, role: "admin", viewer: session.username, readAt: new Date().toISOString() });
        json(response, 200, doc);
      } catch (error) {
        respondReplayError(response, error);
      }
      return;
    }
    json(response, 404, { error: "管理接口不存在" });
  };
  return { handle, reviews };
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
  if (error instanceof IssueArchiveUnavailable) return json(response, 409, { error: "关联录像已清理或不可用，工单变更未保存" });
  if (error instanceof FeedbackError) return json(response, error.status, { error: error.status === 409 ? "工单已变更或合并冲突，请刷新后重试" : error.status === 404 ? "未找到工单" : "请检查查询条件或工单操作" });
  if (error instanceof ReplayAccessErrorV2) {
    const status = error.code === "INVALID_REPLAY_CURSOR" ? 400
      : error.code === "REPLAY_FORBIDDEN" ? 403 : error.code === "REPLAY_NOT_FOUND" ? 404 : 409;
    json(response, status, { error: error.message, code: error.code });
    return;
  }
  throw error;
}
