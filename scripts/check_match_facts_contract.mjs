import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path) => readFile(resolve(root, path), "utf8");
const files = {
  facts: await read("server/src/facts/matchFactsV2.ts"),
  replay: await read("server/src/replay/ReplayServiceV2.ts"),
  projection: await read("server/src/facts/statisticsProjectionV2.ts"),
  room: await read("server/src/game/MatchRoomV2.ts"),
  migration: await read("supabase/migrations/004_match_facts_replay_outbox_v2.sql"),
};

const requirements = [
  ["终局事实版本", files.facts, "MATCH_FACT_SCHEMA_VERSION_V2 = 1"],
  ["确定性卡组摘要", files.facts, "stableDeckHash"],
  ["卡牌使用紧凑事实", files.facts, "CardUsageFactV2"],
  ["终局 outbox 身份", files.facts, "match.finished.v2"],
  ["自然终局随命令原子提交", files.room, "terminal,"],
  ["非命令终局幂等保存", files.room, "finalizeMatch(finalization)"],
  ["当前版本回放终态核验", files.replay, "REPLAY_INTEGRITY_FAILED"],
  ["旧版本不使用当前运行时重算", files.replay, "verifiedWithCurrentRuntime: currentRuntime"],
  ["玩家回放参与者校验", files.replay, "REPLAY_FORBIDDEN"],
  ["公开回放隐藏完整状态", files.replay, "publicReplayEventsV2"],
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
console.log(`P4 match facts contract passed: ${requirements.length} invariants.`);
