import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { checkEffectBaseline, countEmbeddedDimensions, structureHash } from "./effect_contract_baseline.mjs";
import {
  CARD_IMPLEMENTATIONS_V2,
  OFFICIAL_KEYWORD_CATALOG_V2, RULESET_VERSION_V2,
  effectRegistrySnapshotV2,
} from "../packages/game-core/dist/index.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const baselinePath = resolve(root, "packages/game-core/src/v2/contracts/capability-contracts.v2.json");
const writeBaseline = process.argv.includes("--write-baseline");
const changeIdIndex = process.argv.indexOf("--change-id");
const changeId = changeIdIndex >= 0 ? process.argv[changeIdIndex + 1] : null;
const registry = effectRegistrySnapshotV2();
const registryByIdentity = new Map(registry.map((record) => [record.identity, record]));
const keywordIds = new Set(OFFICIAL_KEYWORD_CATALOG_V2.map((item) => `keyword-${item.keyword === "airRaid" ? "air-raid" : item.keyword}`));
const atomicCapabilityIds = new Set([
  "additional-character-attack",
  "forbid-attack",
  "forbid-move",
  "move-to-deck-top",
  "opponent-targeting",
  "redirect-attack-target",
  "skip-battle-phase",
]);
const problems = [];

function ownerFor(effectId, identity) {
  if (registryByIdentity.has(identity)) return "effect-registry";
  if (effectId === "no-effect") return "none";
  if (keywordIds.has(effectId)) return "keyword-catalog";
  if (effectId.startsWith("continuous-")) return "continuous-layer";
  if (atomicCapabilityIds.has(effectId)) return "atomic-operation";
  return "unresolved";
}

const registryIdentities = registry.map((record) => record.identity);
if (new Set(registryIdentities).size !== registryIdentities.length) problems.push("效果注册表存在重复 cardNo + effectId");

const manifestCardNos = CARD_IMPLEMENTATIONS_V2.map((record) => record.cardNo);
if (new Set(manifestCardNos).size !== manifestCardNos.length) problems.push("卡牌实现清单存在重复 cardNo");

const capabilities = [];
const manifestIdentities = new Set();
for (const record of CARD_IMPLEMENTATIONS_V2) {
  if (!record.cardNo || record.ruleRefs.length === 0 || record.effectIds.length === 0 || record.tests.length === 0) {
    problems.push(`实现记录不完整：${record.cardNo || "<empty>"}`);
  }
  if (new Set(record.effectIds).size !== record.effectIds.length) problems.push(`实现记录存在重复能力：${record.cardNo}`);
  for (const effectId of record.effectIds) {
    const identity = `${record.cardNo}:${effectId}`;
    const owner = ownerFor(effectId, identity);
    if (owner === "unresolved") problems.push(`能力没有唯一运行时出口：${identity}`);
    manifestIdentities.add(identity);
    const runtime = registryByIdentity.get(identity) ?? null;
    const semantic = runtime?.semanticContract ?? {
      condition: owner,
      cost: owner === "none" ? "none" : "catalog-defined",
      target: owner === "none" ? "none" : "catalog-or-rule-defined",
      resolution: owner,
      duration: owner === "continuous-layer" ? "while-condition-holds" : "owner-defined",
      visibility: owner === "none" ? "none" : "public-rule-result",
      sources: {
        condition: "declared",
        cost: "declared",
        target: "declared",
        resolution: "declared",
        duration: "declared",
        visibility: "declared",
      },
    };
    const contract = {
      identity,
      cardNo: record.cardNo,
      effectId,
      owner,
      ruleRefs: [...record.ruleRefs].sort(),
      tests: [...record.tests].sort(),
      condition: semantic.condition,
      cost: semantic.cost,
      target: semantic.target,
      resolution: semantic.resolution,
      duration: semantic.duration,
      visibility: semantic.visibility,
      dimensionSources: semantic.sources,
      runtime,
    };
    capabilities.push({ ...contract, structureHash: structureHash(contract) });
  }
}

for (const identity of registryIdentities) {
  if (!manifestIdentities.has(identity)) problems.push(`注册表能力未进入实现清单：${identity}`);
}

capabilities.sort((left, right) => left.identity.localeCompare(right.identity));
const ownerCounts = Object.fromEntries([...new Set(capabilities.map((item) => item.owner))].sort().map((owner) => [owner, capabilities.filter((item) => item.owner === owner).length]));
const embeddedDimensionCounts = countEmbeddedDimensions(capabilities);

const baselinePayload = {
  contractVersion: 1,
  changeId,
  rulesetVersion: RULESET_VERSION_V2,
  embeddedDimensionCounts,
  capabilities,
};
try {
  const previousText = await readFile(baselinePath, "utf8");
  problems.push(...checkEffectBaseline(previousText, baselinePayload, writeBaseline));
} catch (error) {
  problems.push(`无法读取能力契约基线：${error instanceof Error ? error.message : String(error)}`);
}
if (writeBaseline && problems.length === 0) {
  await writeFile(baselinePath, `${JSON.stringify(baselinePayload, null, 2)}\n`, "utf8");
}
const report = {
  schemaVersion: 1,
  rulesetVersion: RULESET_VERSION_V2,
  generatedAt: new Date().toISOString(),
  cardRecords: CARD_IMPLEMENTATIONS_V2.length,
  capabilityIdentities: capabilities.length,
  registryDefinitions: registry.length,
  ownerCounts,
  embeddedDimensionCounts,
  baselinePath,
  baselineChangeId: writeBaseline ? changeId : undefined,
  problems,
  capabilities,
};
const output = resolve(root, ".tmp/v2-effect-contracts.json");
await mkdir(dirname(output), { recursive: true });
await writeFile(output, `${JSON.stringify(report, null, 2)}\n`, "utf8");
console.log(`V2 effect contracts: ${report.capabilityIdentities} identities across ${report.cardRecords} card records`);
console.log(`Runtime registry definitions: ${report.registryDefinitions}`);
console.log(`Owners: ${Object.entries(ownerCounts).map(([owner, count]) => `${owner}=${count}`).join(", ")}`);
console.log(`Embedded dimensions: ${Object.entries(embeddedDimensionCounts).map(([dimension, count]) => `${dimension}=${count}`).join(", ")}`);
if (writeBaseline && problems.length === 0) console.log(`Baseline written: ${baselinePath} (${changeId})`);
console.log(`Contract problems: ${problems.length}`);
console.log(`Report: ${output}`);
if (problems.length > 0) {
  for (const problem of problems) console.error(`- ${problem}`);
  if (writeBaseline || process.argv.includes("--strict")) process.exitCode = 2;
}
