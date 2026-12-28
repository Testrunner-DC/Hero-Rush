import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path) => readFile(resolve(root, path), "utf8");
const files = {
  projection: await read("server/src/facts/statisticsProjectionV2.ts"),
  migration: await read("supabase/migrations/004_match_facts_replay_outbox_v2.sql"),
};

// Exercise the transaction and replay contracts through ports. Keep static
// checks only for the database migration and the separate statistics module.
const result = spawnSync(process.execPath, [
  resolve(root, "node_modules/vitest/vitest.mjs"), "run", "--passWithNoTests=false",
  "server/test/match-facts-replay-v2.test.ts", "server/test/match-room-v2.test.ts",
  "server/test/mind-resonance-recovery-v2.test.ts",
], { cwd: root, stdio: "inherit" });
if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status ?? 1);

const requirements = [
  ["统计投影仅消费终局事实", files.projection, "rebuildStatisticsProjectionV2"],
  ["事实与录像分表", files.migration, "CREATE TABLE IF NOT EXISTS match_facts_v2"],
  ["outbox 幂等键", files.migration, "UNIQUE (aggregate_id, topic)"],
  ["录像删除不删除统计事实", files.migration, "prune_match_replay_v2"],
  ["并发 outbox 领取", files.migration, "FOR UPDATE SKIP LOCKED"],
];

const failures = requirements.filter(([, source, token]) => !source.includes(token));
if (failures.length) {
  console.error(`P4 match facts contract violations: ${failures.length}`);
  for (const [label] of failures) console.error(`- ${label}`);
  process.exit(2);
}
console.log(`P4 match facts contract passed: delivery, persistence, replay and ${requirements.length} static checks.`);
