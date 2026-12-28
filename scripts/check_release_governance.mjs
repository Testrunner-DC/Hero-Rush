import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const read = (path) => readFile(resolve(root, path), "utf8");
const [pkgText, workflow, deploy, smoke, admin, manifest, budgets, runbook] = await Promise.all([
  read("package.json"),
  read(".github/workflows/deploy-production.yml"),
  read("server/deploy-release.sh"),
  read("scripts/smoke-production-v2.mjs"),
  read("server/src/admin/adminApi.ts"),
  read("scripts/create_release_manifest.mjs"),
  read("contracts/performance-budgets.v2.json"),
  read("docs/PRODUCTION_RECOVERY_AND_ROLLBACK_V2.md"),
]);
const pkg = JSON.parse(pkgText);
const checks = [
  [pkg.scripts["verify:focused"] && pkg.scripts["verify:batch"] && pkg.scripts["verify:release"], "缺少 Focused/Batch/Release 统一入口"],
  [pkg.scripts.test === "npm run verify:batch", "根级 test 未绑定 Batch 语义"],
  [pkg.scripts["test:application"] === "vitest run --maxWorkers=4 --exclude packages/game-core/**", "应用测试必须限制并发并排除已单独执行的 game-core"],
  [workflow.includes("npm run verify:release") && !workflow.includes("npm test -w hero-rush-server"), "CI 与本地 Release 语义仍不一致"],
  [deploy.includes("create_release_manifest.mjs") && deploy.includes("--commit \"$sha\"") && deploy.includes("--asset-manifest"), "服务器未绑定提交与卡图版本生成发布清单"],
  [admin.includes("release: options.releaseIdentity"), "健康探针未公开发布身份"],
  [smoke.includes("payload.release.commitSha !== expectedCommit") && smoke.includes("cardAssetVersion"), "线上冒烟未核验提交和卡图身份"],
  [manifest.includes("hashDirectory") && manifest.includes("manifestSha256") && manifest.includes("sourceTreeDirty"), "发布清单未绑定制品哈希或工作树状态"],
  [JSON.parse(budgets).schemaVersion === 1 && manifest.includes("cardCatalogSourceSha256"), "性能/卡牌发布契约缺少版本"],
  [!/(supabase\s+db\s+(?:push|reset)|psql\b)/i.test(deploy), "程序部署器不得自动迁移或回滚数据"],
  [runbook.includes("程序回滚") && runbook.includes("数据恢复") && runbook.includes("维护状态") && runbook.includes("演练记录"), "恢复运行手册未分离程序、数据和维护状态"],
];
const failures = checks.filter(([ok]) => !ok).map(([, message]) => message);
if (failures.length) {
  console.error(`P7 release governance failed:\n- ${failures.join("\n- ")}`);
  process.exit(2);
}
console.log(`P7 release governance passed: ${checks.length} invariants.`);
