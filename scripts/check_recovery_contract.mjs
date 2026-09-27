import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const files = {
  contract: await readFile(resolve(root, "server/src/recovery/recoveryContractV2.ts"), "utf8"),
  recovery: await readFile(resolve(root, "server/src/recovery/recoverMatchV2.ts"), "utf8"),
  room: await readFile(resolve(root, "server/src/game/MatchRoomV2.ts"), "utf8"),
  coordinator: await readFile(resolve(root, "server/src/matchmaking/MatchCoordinatorV2.ts"), "utf8"),
  server: await readFile(resolve(root, "server/src/index.ts"), "utf8"),
  migration: await readFile(resolve(root, "supabase/migrations/003_match_recovery_v2.sql"), "utf8"),
};

const requirements = [
  ["版本化恢复契约", files.contract, "contractVersion: 1"],
  ["Journal 版本", files.contract, "journalVersion: 1"],
  ["周期检查点", files.contract, "checkpointInterval: 10"],
  ["恢复重放上限", files.contract, "maxReplayCommands: 500"],
  ["活动记录恢复窗口", files.contract, "recoveryWindowMs: 12 * 60 * 60_000"],
  ["检查点哈希校验", files.recovery, "CHECKPOINT_HASH_MISMATCH"],
  ["Journal 截断隔离", files.recovery, "JOURNAL_TRUNCATED"],
  ["事件等价校验", files.recovery, "JOURNAL_EVENT_MISMATCH"],
  ["命令结果持久化", files.room, "recordRejectedCommand"],
  ["不确定写入安全冻结", files.room, "MATCH_FROZEN"],
  ["启动恢复", files.server, "restoreRecoverableMatches"],
  ["损坏对局隔离", files.coordinator, "quarantineMatch"],
  ["持久化命令结果表", files.migration, "CREATE TABLE IF NOT EXISTS match_command_results"],
  ["初始检查点原子事务", files.migration, "create_match_v2"],
  ["接受命令原子事务", files.migration, "commit_match_command_v2"],
  ["拒绝命令结果事务", files.migration, "record_rejected_match_command_v2"],
  ["稳定恢复令牌密钥", files.server, "BATTLE_RESUME_TOKEN_SECRET"],
  ["正式环境禁止内存持久化降级", files.server, "禁止降级为内存持久化"],
];

const missing = requirements.filter(([, source, token]) => !source.includes(token));
if (files.server.includes("resumeIdentities = new Map")) {
  missing.push(["禁止仅内存恢复身份", files.server, "remove resumeIdentities"]);
}

if (missing.length > 0) {
  console.error(`P3 recovery contract violations: ${missing.length}`);
  for (const [label] of missing) console.error(`- ${label}`);
  process.exitCode = 2;
} else {
  console.log(`P3 recovery contract passed: ${requirements.length} recovery invariants.`);
}
