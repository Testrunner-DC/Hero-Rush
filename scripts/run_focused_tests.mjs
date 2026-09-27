import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const requested = process.argv.slice(2);
const tests = requested.length > 0 ? requested : [
  "packages/protocol/src/v2/__tests__/compatibility.test.ts",
  "server/test/kernel-port-v2.test.ts",
  "src/__tests__/readCoordinator.test.ts",
];
const vitest = resolve(root, "node_modules/vitest/vitest.mjs");
const result = spawnSync(process.execPath, [vitest, "run", ...tests], {
  cwd: root,
  stdio: "inherit",
});
if (result.error) throw result.error;
process.exit(result.status ?? 1);
