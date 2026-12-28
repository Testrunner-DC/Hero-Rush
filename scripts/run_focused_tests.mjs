import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const requested = process.argv.slice(2);
const tests = requested.length > 0 ? requested : [
  "packages/protocol/src/v2/__tests__/compatibility.test.ts",
  "packages/game-core/src/v2/__tests__/range-order.test.ts",
  "packages/game-core/src/v2/__tests__/m2-action.test.ts",
  "server/test/opponent-selection-v2.test.ts",
  "server/test/kernel-port-v2.test.ts",
  "src/__tests__/readCoordinator.test.ts",
  "scripts/maintainability.test.mjs",
  "src/__tests__/authSession.test.ts",
  "src/__tests__/platformAccess.test.ts",
  "src/__tests__/cardAssets.test.ts",
  "src/__tests__/deckLibrary.test.ts",
  "src/__tests__/features.test.ts",
  "src/__tests__/legionReferenceLayout.test.ts",
  "src/__tests__/battleLobby.test.tsx",
  "src/__tests__/battlePlacement.test.tsx",
  "src/__tests__/battleV2Workspace.test.ts",
  "src/__tests__/decisionBindingV2.test.ts",
  "src/__tests__/authoritativeEffectPresentation.test.ts",
];
const vitest = resolve(root, "node_modules/vitest/vitest.mjs");
const result = spawnSync(process.execPath, [vitest, "run", "--maxWorkers=4", ...tests], {
  cwd: root,
  stdio: "inherit",
});
if (result.error) throw result.error;
process.exit(result.status ?? 1);
