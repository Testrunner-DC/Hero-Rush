import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  STATE_HASH_CONTRACT_V2,
  STATE_SNAPSHOT_CONTRACT_V2,
} from "../packages/game-core/dist/index.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const contractPath = resolve(root, "packages/game-core/src/v2/contracts/state-contract.v2.json");
const snapshotRoot = resolve(root, "packages/game-core/src/v2/__tests__/__snapshots__");
const contract = JSON.parse(await readFile(contractPath, "utf8"));
const problems = [];

if (JSON.stringify(contract.stateHash) !== JSON.stringify(STATE_HASH_CONTRACT_V2)) {
  problems.push("状态哈希实现描述与版本化契约不一致");
}
if (JSON.stringify(contract.snapshot) !== JSON.stringify(STATE_SNAPSHOT_CONTRACT_V2)) {
  problems.push("状态快照实现描述与版本化契约不一致");
}
for (const fixture of contract.goldenFixtures) {
  try {
    const snapshot = await readFile(resolve(snapshotRoot, fixture), "utf8");
    if (!snapshot.includes('"stateHashContract"')) problems.push(`黄金快照缺少 stateHashContract：${fixture}`);
    if (!snapshot.includes('"snapshotContract"')) problems.push(`黄金快照缺少 snapshotContract：${fixture}`);
  } catch {
    problems.push(`黄金快照不存在：${fixture}`);
  }
}

if (problems.length > 0) {
  console.error(`State contract violations: ${problems.length}`);
  for (const problem of problems) console.error(`- ${problem}`);
  process.exitCode = 2;
} else {
  console.log(`State contract passed: hash v${contract.stateHash.version}, snapshot v${contract.snapshot.version}, ${contract.goldenFixtures.length} golden fixtures.`);
}
