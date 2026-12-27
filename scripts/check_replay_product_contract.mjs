import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const [service, api, page, store, routes, recovery] = await Promise.all([
  readFile(resolve(root, "server/src/replay/ReplayServiceV2.ts"), "utf8"),
  readFile(resolve(root, "server/src/admin/adminApi.ts"), "utf8"),
  readFile(resolve(root, "src/pages/ReplayPage.tsx"), "utf8"),
  readFile(resolve(root, "server/src/store/supabaseMatchStoreV2.ts"), "utf8"),
  readFile(resolve(root, "src/app/AppRoutes.tsx"), "utf8"),
  readFile(resolve(root, "server/src/recovery/recoverMatchV2.ts"), "utf8"),
]);
const checks = [
  ["列表按参与用户过滤", service.includes("fact.players.some((player) => player.userId === viewer.userId)")],
  ["列表使用有界分页", service.includes("Math.min(50") && service.includes("nextBefore")],
  ["数据库按参与者和结束时间分页", store.includes('query.contains("fact", { players: [{ userId }] })')
    && store.includes('order("match_id", { ascending: false }).limit(limit)') && service.includes("parseCursor(before)")],
  ["详情验证玩家席位", service.includes("REPLAY_FORBIDDEN") && service.includes("playerSeat")],
  ["当前版本重建核验终态", service.includes("rebuildGameV2WithEvents") && service.includes("REPLAY_INTEGRITY_FAILED")],
  ["恢复与回放逐命令核验事件和哈希", recovery.includes("JOURNAL_EVENT_MISMATCH") && recovery.includes("JOURNAL_HASH_MISMATCH")
    && recovery.includes("isDeepStrictEqual(result.events, entry.events)")],
  ["历史版本不调用当前运行时", service.includes("if (currentRuntime)")],
  ["玩家 API 要求认证", api.includes("authenticatePlayer") && api.includes("/api/replays")],
  ["管理员回放走独立会话", api.includes("adminReplayMatch") && api.includes('{ kind: "admin" }')],
  ["录像允许独立裁剪", store.includes("Replay payloads may be pruned independently")],
  ["玩家页面只消费 HTTP 回放", page.includes("loadMyReplays") && page.includes("loadReplay")],
  ["回放路由要求登录", routes.includes('path="/replays"') && routes.includes("isAuthenticated")],
];
const failed = checks.filter(([, ok]) => !ok);
for (const [name, ok] of checks) console.log(`${ok ? "PASS" : "FAIL"} ${name}`);
if (failed.length) {
  console.error(`Replay product contract failed: ${failed.map(([name]) => name).join("；")}`);
  process.exitCode = 2;
} else console.log(`Replay product contract passed: ${checks.length}/${checks.length}`);
