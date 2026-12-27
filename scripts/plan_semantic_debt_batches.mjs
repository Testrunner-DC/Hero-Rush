import { readFile, readdir } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const baseline = JSON.parse(await readFile(resolve(root, "packages/game-core/src/v2/contracts/capability-contracts.v2.json"), "utf8"));
const dimensions = ["cost", "target", "duration"];
const groups = new Map();
const testFiles = new Set(await readdir(resolve(root, "packages/game-core/src/v2/__tests__")));

for (const capability of baseline.capabilities) {
  const embedded = dimensions.filter((dimension) => capability.dimensionSources?.[dimension] === "embedded");
  if (embedded.length === 0) continue;
  // Generic kernel suites are additional evidence, never the primary owner of a card family.
  const owners = capability.tests.filter(test => /^(?:starter|promo)-effects(?:-.*)?\.test\.ts$/.test(test));
  if (owners.length !== 1 || !testFiles.has(owners[0])) {
    throw new Error(`Expected one existing card suite for ${capability.identity}: ${capability.tests.join(", ")}`);
  }
  const [owner] = owners;
  const group = groups.get(owner) ?? { test: owner, extra: new Set(), identities: 0, cost: 0, target: 0, duration: 0 };
  for (const test of capability.tests) if (test !== owner) group.extra.add(test);
  group.identities += 1;
  for (const dimension of embedded) group[dimension] += 1;
  groups.set(owner, group);
}

const ordered = [...groups.values()].sort((left, right) => (
  (right.cost + right.target + right.duration) - (left.cost + left.target + left.duration)
));
console.log(`Semantic debt baseline: ${dimensions.map((dimension) => `${dimension}=${baseline.embeddedDimensionCounts[dimension] ?? 0}`).join(", ")}`);
if (!ordered.length) {
  const registered = baseline.capabilities.filter(item => item.owner === "effect-registry");
  const derived = ["condition", "cost", "target", "resolution", "duration", "visibility"].map(
    dimension => dimension + "=" + registered.filter(item => item.dimensionSources[dimension] === "derived").length,
  );
  console.log(`No embedded cost, target or duration. Derived dimensions for ${registered.length} registered effects: ${derived.join(", ")}.`);
  console.log("Check the English rulings and replay evidence separately.");
} else console.log("Recommended batches (one test ownership boundary at a time):");
for (const group of ordered) {
  const extra = group.extra.size ? `, also run ${[...group.extra].sort().join(", ")}` : "";
  console.log(`- ${group.test}: identities=${group.identities}, cost=${group.cost}, target=${group.target}, duration=${group.duration}${extra}`);
}
