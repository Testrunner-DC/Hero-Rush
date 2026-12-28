import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const [api, page, store, routes] = await Promise.all([
  readFile(resolve(root, "server/src/admin/adminApi.ts"), "utf8"),
  readFile(resolve(root, "src/pages/ReplayPage.tsx"), "utf8"),
  readFile(resolve(root, "server/src/store/supabaseMatchStoreV2.ts"), "utf8"),
  readFile(resolve(root, "src/app/AppRoutes.tsx"), "utf8"),
]);
const result = spawnSync(process.execPath, [
  resolve(root, "node_modules/vitest/vitest.mjs"), "run", "--passWithNoTests=false",
  "server/test/replay-api-v2.test.ts", "server/test/replay-page-storage-v2.test.ts",
  "server/test/match-facts-replay-v2.test.ts", "server/test/match-recovery-v2.test.ts",
  "src/__tests__/replayTimeline.test.tsx",
], { cwd: root, stdio: "inherit" });
if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status ?? 1);
const checks = [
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
