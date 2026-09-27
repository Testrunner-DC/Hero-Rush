import { performance } from "node:perf_hooks";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import {
  CARD_DATA_VERSION_V2,
  ENGINE_VERSION_V2,
  createGameV2,
  executeAuthoritativeCommandV2,
  hashStateV2,
} from "../packages/game-core/dist/index.js";
import { recoverMatchV2 } from "../server/dist/recovery/recoverMatchV2.js";
import { GameCoreKernelPortV2 } from "../server/dist/ports/kernelPortV2.js";
import {
  CURRENT_MATCH_RECOVERY_VERSIONS_V2,
  MATCH_RECOVERY_CONTRACT_V2,
} from "../server/dist/recovery/recoveryContractV2.js";

const root = resolve(import.meta.dirname, "..");
const budgets = JSON.parse(await readFile(resolve(root, "contracts/performance-budgets.v2.json"), "utf8"));

function card(id, type) {
  return {
    id,
    card_no: id,
    name: id,
    card_type: type,
    card_type_name: type === 1 ? "角色卡" : "冲击卡",
    cost: 1,
    cost_name: "1",
    attribute: 1,
    attribute_name: "性能夹具",
    attribute_color: "#000000",
    pp_value: type === 1 ? 1000 : null,
    dp_value: type === 1 ? 1000 : null,
    power: type === 1 ? "1000" : null,
    signal_color: null,
    signal_color_text: null,
    feature: null,
    feature_text: null,
    effect: "",
    package: "PERF",
    package_short: "PERF",
    rarity: 1,
    rarity_code: "C",
    rarity_cn: "普通",
    rarity_color: "#000000",
    image_url: `/cards/${id}.png`,
  };
}

const main0 = Array.from({ length: 50 }, (_, index) => `PERF-P0-M-${index}`);
const main1 = Array.from({ length: 50 }, (_, index) => `PERF-P1-M-${index}`);
const rush0 = Array.from({ length: 9 }, (_, index) => `PERF-P0-R-${index}`);
const rush1 = Array.from({ length: 9 }, (_, index) => `PERF-P1-R-${index}`);
const cardDefinitions = [
  ...main0.map((id) => card(id, 1)),
  ...main1.map((id) => card(id, 1)),
  ...rush0.map((id) => card(id, 2)),
  ...rush1.map((id) => card(id, 2)),
];
const input = {
  matchId: "p7-performance-budget",
  seed: "p7-performance-budget-v1",
  cardDataVersion: CARD_DATA_VERSION_V2,
  engineVersion: ENGINE_VERSION_V2,
  cardDefinitions,
  players: [
    { name: "P0", mainDeck: main0, rushDeck: rush0 },
    { name: "P1", mainDeck: main1, rushDeck: rush1 },
  ],
};
const initialState = createGameV2(input);
const initialHash = hashStateV2(initialState);
const actor = initialState.decision?.actor;
if (actor !== 0 && actor !== 1) throw new Error("性能夹具缺少调度 Decision");

for (let index = 0; index < 10; index += 1) {
  executeAuthoritativeCommandV2(initialState, {
    actor,
    commandId: `warmup-${index}`,
    expectedRevision: initialState.revision,
    command: { type: "SUBMIT_MULLIGAN", cardIds: [] },
  });
}

const commandDurations = [];
for (let index = 0; index < budgets.samples; index += 1) {
  const started = performance.now();
  const result = executeAuthoritativeCommandV2(initialState, {
    actor,
    commandId: `sample-${index}`,
    expectedRevision: initialState.revision,
    command: { type: "SUBMIT_MULLIGAN", cardIds: [] },
  });
  commandDurations.push(performance.now() - started);
  if (!result.ok) throw new Error(`性能夹具命令被拒绝：${result.code}`);
}

const recoveryRecord = {
  creation: {
    matchId: input.matchId,
    mode: "private",
    seed: input.seed,
    players: [
      { userId: "perf-0", name: "P0", mainDeck: main0, rushDeck: rush0 },
      { userId: "perf-1", name: "P1", mainDeck: main1, rushDeck: rush1 },
    ],
    setup: {
      matchId: input.matchId,
      seed: input.seed,
      cardDataVersion: input.cardDataVersion,
      engineVersion: input.engineVersion,
      players: input.players,
    },
    initialState,
    recoveryVersions: CURRENT_MATCH_RECOVERY_VERSIONS_V2,
    initialStateHash: initialHash,
  },
  status: "setup",
  currentRevision: initialState.revision,
  currentStateHash: initialHash,
  recoveryDeadline: Date.now() + 60_000,
  commandResults: [],
  checkpoints: [{
    matchId: input.matchId,
    revision: initialState.revision,
    snapshotVersion: MATCH_RECOVERY_CONTRACT_V2.snapshotVersion,
    stateHash: initialHash,
    state: initialState,
  }],
};
const catalog = {
  total_cards: cardDefinitions.length,
  total_variants: cardDefinitions.length,
  packages: ["PERF"],
  attributes: {},
  rarities: {},
  cards: cardDefinitions,
  card_groups: Object.fromEntries(cardDefinitions.map((item) => [item.card_no, [item.id]])),
};
const recoveryDurations = [];
for (let index = 0; index < budgets.samples; index += 1) {
  const started = performance.now();
  recoverMatchV2(recoveryRecord, catalog, new GameCoreKernelPortV2());
  recoveryDurations.push(performance.now() - started);
}

const roomSource = await readFile(resolve(root, "server/src/game/MatchRoomV2.ts"), "utf8");
const deckSource = await readFile(resolve(root, "src/utils/deckCode.ts"), "utf8");
const catalogSource = await readFile(resolve(root, "src/features/cards/cardCatalogResource.ts"), "utf8");
const assetSource = await readFile(resolve(root, "src/lib/cardAssets.ts"), "utf8");
const acceptedCommandDbTransactions = (roomSource.match(/this\.persistence\.appendEvent\s*\(/g) ?? []).length;
const preconRequests = new Set(deckSource.match(/\/precon_sd\d+\.json/g) ?? []).size;
const initialDataRequests = preconRequests
  + (catalogSource.includes('fetch("/cards.json"') ? 1 : 0)
  + (assetSource.includes("fetch(manifestUrl()") ? 1 : 0);

function percentile(values, ratio) {
  const ordered = [...values].sort((left, right) => left - right);
  return ordered[Math.min(ordered.length - 1, Math.ceil(ordered.length * ratio) - 1)];
}

const report = {
  schemaVersion: 1,
  budgets,
  metrics: {
    commandP95Ms: Number(percentile(commandDurations, 0.95).toFixed(3)),
    snapshotBytes: Buffer.byteLength(JSON.stringify(initialState)),
    recoveryP95Ms: Number(percentile(recoveryDurations, 0.95).toFixed(3)),
    acceptedCommandDbTransactions,
    checkpointInterval: MATCH_RECOVERY_CONTRACT_V2.checkpointInterval,
    initialDataRequests,
  },
};
const failures = [
  [report.metrics.commandP95Ms <= budgets.commandP95Ms, `命令 P95 ${report.metrics.commandP95Ms}ms > ${budgets.commandP95Ms}ms`],
  [report.metrics.snapshotBytes <= budgets.snapshotMaxBytes, `快照 ${report.metrics.snapshotBytes}B > ${budgets.snapshotMaxBytes}B`],
  [report.metrics.recoveryP95Ms <= budgets.recoveryP95Ms, `恢复 P95 ${report.metrics.recoveryP95Ms}ms > ${budgets.recoveryP95Ms}ms`],
  [report.metrics.acceptedCommandDbTransactions <= budgets.acceptedCommandDbTransactionsMax, `接受命令持久化批次 ${report.metrics.acceptedCommandDbTransactions} > ${budgets.acceptedCommandDbTransactionsMax}`],
  [report.metrics.checkpointInterval <= budgets.checkpointIntervalMax, `检查点间隔 ${report.metrics.checkpointInterval} > ${budgets.checkpointIntervalMax}`],
  [report.metrics.initialDataRequests <= budgets.initialDataRequestsMax, `首屏静态数据请求 ${report.metrics.initialDataRequests} > ${budgets.initialDataRequestsMax}`],
].filter(([ok]) => !ok).map(([, message]) => message);

await mkdir(resolve(root, ".tmp"), { recursive: true });
await writeFile(resolve(root, ".tmp/performance-budgets.v2.json"), `${JSON.stringify(report, null, 2)}\n`);
if (failures.length) {
  console.error(`P7 performance budget failed:\n- ${failures.join("\n- ")}`);
  process.exit(2);
}
console.log(`P7 performance budget passed: command P95=${report.metrics.commandP95Ms}ms, snapshot=${report.metrics.snapshotBytes}B, recovery P95=${report.metrics.recoveryP95Ms}ms, DB batches=${report.metrics.acceptedCommandDbTransactions}, initial requests=${report.metrics.initialDataRequests}.`);
