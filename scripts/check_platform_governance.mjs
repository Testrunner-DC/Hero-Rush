import { readFile, readdir } from "node:fs/promises";
import { extname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const read = (path) => readFile(resolve(root, path), "utf8");
const files = {
  generator: await read("scripts/generate_card_catalog_contract.mjs"),
  manifest: await read("packages/game-core/src/v2/contracts/card-catalog.generated.v2.json"),
  assets: await read("src/lib/cardAssets.ts"),
  deckValidation: await read("server/src/matchmaking/deckValidationV2.ts"),
  command: await read("src/transport/supabase/platformCommand.ts"),
  reads: await read("src/transport/readCoordinator.ts"),
  migration: await read("supabase/migrations/005_platform_write_governance_v1.sql"),
};

async function walk(directory) {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await walk(path));
    else if ([".ts", ".tsx"].includes(extname(entry.name))) files.push(path);
  }
  return files;
}
const sourceFiles = (await walk(resolve(root, "src"))).filter((path) => !path.includes(`${join("src", "__tests__")}`));
const bypasses = [];
for (const path of sourceFiles) {
  const source = await readFile(path, "utf8");
  if (/\.from\([^)]*\)\s*(?:\n|\r|.){0,120}\.(?:insert|update|delete|upsert)\(/m.test(source)) bypasses.push(relative(root, path));
}

const requirements = [
  [files.generator.includes('source: "public/cards.json"') && files.manifest.includes('"schemaVersion": 1'), "卡牌目录必须由唯一源生成"],
  [files.manifest.includes('"ruleCardId"') && files.manifest.includes('"printId"') && files.manifest.includes('"assetId"') && files.manifest.includes('"productId"'), "规则/印刷/资产/产品身份必须分离"],
  [files.assets.includes("contentHash") && files.assets.includes("detailWebp") && files.assets.includes("placeholder"), "资产必须内容寻址、多尺寸并可降级"],
  [files.deckValidation.includes("selection.deck.length !== 50") && files.deckValidation.includes("validateDeckCardPoolV2"), "正式卡组必须由服务端完整重验"],
  [files.command.includes("expectedVersion") && files.command.includes("不会自动重试"), "平台写命令必须携带版本且禁止通用自动重试"],
  [files.migration.includes("platform_command_receipts_v1") && files.migration.includes("PLATFORM_COMMAND_CONFLICT"), "平台写命令必须数据库幂等"],
  [files.migration.includes("auth.uid()") && files.migration.includes("PLATFORM_SCOPE_INVALID"), "平台写命令必须绑定权限与作用域"],
  [files.migration.includes("platform_write_audit_v1") && files.migration.includes("before_version") && files.migration.includes("after_version"), "平台写入必须审计版本变化"],
  [files.reads.includes("inFlight") && files.reads.includes("timeoutMs") && files.reads.includes("Math.min"), "读取协调器必须合并并发、超时和有限重试"],
  [bypasses.length === 0, `业务代码绕过平台写命令：${bypasses.join(", ")}`],
];
const failures = requirements.filter(([ok]) => !ok).map(([, message]) => message);
if (failures.length) {
  console.error(`P6 platform governance violations: ${failures.length}\n- ${failures.join("\n- ")}`);
  process.exit(2);
}
console.log(`P6 platform governance passed: ${requirements.length} invariants across ${sourceFiles.length} files.`);
