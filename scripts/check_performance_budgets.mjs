import { performance } from "node:perf_hooks";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import {
  CARD_DATA_VERSION_V2,
  ENGINE_VERSION_V2,
  createGameV2,
  collectTriggeredEffectsV2,
  implementedEffectIdsForCardInstanceV2,
  executeAuthoritativeCommandV2,
  hashStateV2,
  projectBattleViewV2,
  projectObserverBattleViewV2,
} from "../packages/game-core/dist/index.js";
import { MatchRoomV2 } from "../server/dist/game/MatchRoomV2.js";
import { InMemoryMatchStoreV2 } from "../server/dist/store/matchStoreV2.js";
import { PROTOCOL_VERSION_V2 } from "../packages/protocol/dist/index.js";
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

// The mulligan benchmark never exercises a board trigger or a copied ability.
// Keep the fixture local so the recovery and snapshot budgets use the original input.
const board = structuredClone(initialState);
const side = board.players[board.activePlayer];
const source = side.deck.shift();
const activated = side.deck.shift();
board.cards[source].cardNo = "SD03-018";
board.cards[activated].cardNo = "SD03-008";
side.field.rear.push(source);
side.field.vanguard.push(activated);
side.retreat.push(side.deck.shift());
board.effectCopies = [{
  id: "perf-copy", sourceCardId: activated, targetCardId: source,
  copiedFromCardId: activated, copiedCardNo: "SD03-008", duration: "turn",
}];
const instances = Object.keys(board.cards);
const sampleEvents = [
  { type: "END_TRIGGERS_PROCESSED", actor: board.activePlayer },
  { type: "TURN_CARDS_DRAWN", actor: board.activePlayer, count: 1 },
  { type: "CHARACTER_PLACED", actor: board.activePlayer, cardId: source, destination: "rear", placementKind: "effect" },
];
const triggerDurations = [];
const lookupDurations = [];
for (let i = -10; i < budgets.samples; i++) {
  const start = performance.now();
  const triggered = collectTriggeredEffectsV2(board, sampleEvents);
  const afterTriggers = performance.now();
  let count = 0;
  for (const id of instances) count += implementedEffectIdsForCardInstanceV2(board, id).length;
  const afterLookups = performance.now();
  if (triggered.length !== 1 || triggered[0].effectId !== "void-exile-banish" || count !== 2) {
    throw Error("性能夹具失效，需保留原有效果和复制效果");
  }
  if (i >= 0) {
    triggerDurations.push(afterTriggers - start);
    lookupDurations.push(afterLookups - afterTriggers);
  }
}

// One broadcast to both seats and a public observer. Hash once, as the room does.
const position = structuredClone(board);
position.status = "playing";
position.decision = null;
position.flow = { kind: "ACTION", actor: position.activePlayer };
position.turnNumber = 3;
if (actor !== position.activePlayer) throw new Error("Benchmark actor must be the active player");
const row = position.players[actor];
row.baseCovered.push(...row.deck.splice(0, 2));
row.baseCards.push(row.deck.shift());
position.cards[row.baseCards[0]].level = 2;
row.hand.push(...row.deck.splice(0, 9 - row.hand.length));
row.hand.forEach((id, i) => { position.cards[id].level = i % 2 ? 4 : 2; });
const positionHash = hashStateV2(position);
const projectionDurations = [];
for (let i = -10; i < budgets.samples; i++) {
  const start = performance.now();
  const active = projectBattleViewV2(position, actor, positionHash);
  const passive = projectBattleViewV2(position, 1 - actor, positionHash);
  const spectator = projectObserverBattleViewV2(position, "public", positionHash);
  const elapsed = performance.now() - start;
  const actions = active.legalActions;
  if (!actions.some(a => a.type === "DEPLOY_BASE") ||
      !actions.some(a => a.type === "SUMMON_CHARACTER" && a.requiresPayment) ||
      !actions.some(a => a.type === "SUMMON_CHARACTER" && !a.requiresPayment) ||
      !actions.some(a => a.type === "MOVE_BATTLE_BASE") ||
      !actions.some(a => a.type === "ACTIVATE_EFFECT" && a.sourceCardId === activated) ||
      active.players[actor].hand.length !== 9 || active.players[actor].baseCovered.length !== 2 ||
      passive.players[actor].hand.length || passive.players[actor].baseCovered.length ||
      spectator.legalActions.length || spectator.players.some(player => player.hand.length || player.baseCovered.length)) {
    throw new Error(`Unexpected projection fixture: ${actions.map(a => a.type).join(",")}`);
  }
  if (i >= 0) projectionDurations.push(elapsed);
}
if (hashStateV2(position) !== positionHash) throw new Error("Projection mutated the authoritative state");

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

// Measure the persistence port, including an identical delivery retry. This
// counts accepted writes at the room boundary, not remote SQL statements.
async function acceptedBatches() {
  let writes = 0;
  class CounterStore extends InMemoryMatchStoreV2 {
    appendEvent(record) {
      writes++;
      return super.appendEvent(record);
    }
  }
  const players = recoveryRecord.creation.players.map(({ userId, name, mainDeck, rushDeck }) => ({
    userId, name, deck: mainDeck, rushDeck, connection: { connectionId: userId, generation: 1 },
  }));
  const replies = [];
  const room = new MatchRoomV2({
    id: input.matchId, mode: "private", seed: input.seed, catalog, players,
    cardDataVersion: input.cardDataVersion, engineVersion: input.engineVersion,
    persistence: new CounterStore(),
    connections: { isOpen: () => true, close() {}, send(binding, message) {
      if (binding === players[actor].connection) replies.push(message);
    } },
  });
  try {
    const envelope = {
      protocolVersion: PROTOCOL_VERSION_V2, requestId: "perf-first", matchId: input.matchId,
      commandId: "perf-commit", expectedRevision: initialState.revision,
      command: { type: "SUBMIT_MULLIGAN", cardIds: [] },
    };
    await room.whenIdle();
    room.enqueueCommand(actor, players[actor].connection, envelope);
    await room.whenIdle();
    if (writes !== 1 || replies.at(-1)?.acceptedCommandId !== envelope.commandId) {
      throw Error("Accepted command must commit exactly once");
    }
    room.enqueueCommand(actor, players[actor].connection, { ...envelope, requestId: "perf-retry" });
    await room.whenIdle();
    if (writes !== 1 || replies.at(-1)?.type !== "COMMAND_ACCEPTED_V2") {
      throw Error("Retry must acknowledge the existing receipt without another commit");
    }
    return writes;
  } finally {
    await room.prepareForShutdown();
  }
}
const acceptedCommandDbTransactions = await acceptedBatches();
const deckSource = await readFile(resolve(root, "src/utils/deckCode.ts"), "utf8");
const catalogSource = await readFile(resolve(root, "src/features/cards/cardCatalogResource.ts"), "utf8");
const assetSource = await readFile(resolve(root, "src/lib/cardAssets.ts"), "utf8");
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
    projectionBatchP95Ms: Number(percentile(projectionDurations, 0.95).toFixed(3)),
    commandP95Ms: Number(percentile(commandDurations, 0.95).toFixed(3)),
    triggerBatchP95Ms: Number(percentile(triggerDurations, 0.95).toFixed(3)),
    activationLookupP95Ms: Number(percentile(lookupDurations, 0.95).toFixed(3)),
    snapshotBytes: Buffer.byteLength(JSON.stringify(initialState)),
    recoveryP95Ms: Number(percentile(recoveryDurations, 0.95).toFixed(3)),
    acceptedCommandDbTransactions,
    checkpointInterval: MATCH_RECOVERY_CONTRACT_V2.checkpointInterval,
    initialDataRequests,
  },
};
const failures = [
  [report.metrics.projectionBatchP95Ms <= budgets.projectionBatchP95Ms, `双方及观战视图 P95 ${report.metrics.projectionBatchP95Ms}ms > ${budgets.projectionBatchP95Ms}ms`],
  [report.metrics.triggerBatchP95Ms <= budgets.triggerBatchP95Ms, `触发批次超出预算 ${report.metrics.triggerBatchP95Ms}ms`],
  [report.metrics.activationLookupP95Ms <= budgets.activationLookupP95Ms, `起动能力查询超出预算 ${report.metrics.activationLookupP95Ms}ms`],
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
console.log(`P7 performance budget passed: command P95=${report.metrics.commandP95Ms}ms, triggers P95=${report.metrics.triggerBatchP95Ms}ms, activations P95=${report.metrics.activationLookupP95Ms}ms, projections P95=${report.metrics.projectionBatchP95Ms}ms, snapshot=${report.metrics.snapshotBytes}B, recovery P95=${report.metrics.recoveryP95Ms}ms, DB batches=${report.metrics.acceptedCommandDbTransactions}, initial requests=${report.metrics.initialDataRequests}.`);
