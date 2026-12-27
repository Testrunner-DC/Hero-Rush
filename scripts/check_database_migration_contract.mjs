import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const contract = JSON.parse(await readFile(resolve(root, "contracts/production-database.v2.json"), "utf8"));
const checks = [];

for (const migration of contract.migrationSequence) {
  const path = resolve(root, "supabase/migrations", migration);
  const sql = await readFile(path, "utf8");
  checks.push([`迁移存在且非空：${migration}`, sql.trim().length > 100]);
}

const combined = (await Promise.all(contract.migrationSequence.map((migration) => (
  readFile(resolve(root, "supabase/migrations", migration), "utf8")
)))).join("\n");
for (const table of contract.tables) checks.push([`表契约：${table}`, combined.includes(table)]);
for (const routine of contract.routines) checks.push([`函数契约：${routine}`, combined.includes(routine)]);

const [server, runbook, environment] = await Promise.all([
  readFile(resolve(root, "server/src/index.ts"), "utf8"),
  readFile(resolve(root, "docs/PRODUCTION_RECOVERY_AND_ROLLBACK_V2.md"), "utf8"),
  readFile(resolve(root, ".env.example"), "utf8"),
]);
checks.push(["生产禁止内存存储降级", server.includes("禁止降级为内存持久化")]);
checks.push(["真实备份必须先在隔离环境恢复", runbook.includes("恢复到隔离环境")]);
for (const name of contract.requiredEnvironment) {
  checks.push([`环境变量样例：${name}`, environment.includes(`${name}=`)]);
}

const failed = checks.filter(([, ok]) => !ok);
for (const [name, ok] of checks) console.log(`${ok ? "PASS" : "FAIL"} ${name}`);
if (failed.length > 0) {
  console.error(`Database migration contract failed: ${failed.map(([name]) => name).join("；")}`);
  process.exitCode = 2;
} else {
  console.log(`Database migration contract passed: ${checks.length}/${checks.length}`);
}
