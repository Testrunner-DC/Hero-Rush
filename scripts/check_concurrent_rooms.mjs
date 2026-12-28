// Local, in-process load test. Run after building game-core, protocol and server.
// node --expose-gc scripts/check_concurrent_rooms.mjs [rooms=96] [rounds=12] [burst=rooms]
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { PROTOCOL_VERSION_V2, ServerMessageV2Schema } from "@hero-rush/protocol";
import { loadCardCatalog } from "../server/dist/catalog.js";
import { MatchRoomV2 } from "../server/dist/game/MatchRoomV2.js";
import { choosePracticeCommand } from "../server/dist/game/practiceOpponentV2.js";
import { GameCoreKernelPortV2 } from "../server/dist/ports/kernelPortV2.js";
import { MATCH_RECOVERY_CONTRACT_V2 as recovery } from "../server/dist/recovery/recoveryContractV2.js";

const rooms = Number(process.argv[2] ?? 96), rounds = Number(process.argv[3] ?? 12);
const burst = Number(process.argv[4] ?? rooms);
assert(Number.isInteger(rooms) && rooms >= 80 && rooms <= 256, "Expected 80–256 rooms");
assert(Number.isInteger(rounds) && rounds >= recovery.checkpointInterval && rounds <= 40, "Expected 10–40 rounds");
assert(Number.isInteger(burst) && burst >= 1 && burst <= rooms, "Expected a burst between 1 and the room count");
const read = path => JSON.parse(readFileSync(new URL("../" + path, import.meta.url), "utf8"));
const budget = read("contracts/performance-budgets.v2.json");
const catalog = await loadCardCatalog();
const decks = ["SD01", "SD02", "SD03", "SD04"].map(name => ({
  deck: read("public/precon_" + name.toLowerCase() + ".json").cards,
  rushDeck: Array(9).fill(catalog.cards.find(c => c.card_type === 2 && c.card_no.startsWith(name)).id),
}));
const order = ["serial", "connection", "dedupe", "revision", "kernel", "persistence", "commit", "projection", "broadcast"];
const modes = ["ranked", "casual", "private"];
const limitMs = 120_000;
const timings = { kernel: [], projection: [], service: [], response: [], writeWait: [] };
const now = () => performance.now();
const bytes = object => Buffer.byteLength(JSON.stringify(object));
const sampledMessages = new Set();
const stats = { messages: 0, bytes: 0, maxMessageBytes: 0, maxSnapshotBytes: 0, checkpoints: 0, commands: 0,
  duplicates: 0, stale: 0, simultaneousWrites: 0, clockChecks: 0, coveredChecks: 0, responses: 0, maxWrites: 0 };
let inFlight = 0;
function snapshot(state) {
  stats.maxSnapshotBytes = Math.max(stats.maxSnapshotBytes, bytes(state));
}

function table(index) {
  const id = "local-load-" + index, mode = modes[index % modes.length];
  const bind = label => ({ connectionId: id + "-" + label, generation: 1 });
  const players = [0, 1].map(seat => ({
    name: "Seat " + seat, userId: id + "-user-" + seat, connection: bind(seat),
    ...decks[seat === 0 ? index % 4 : Math.floor(index / 4) % 4],
  }));
  const seats = players.map(p => p.connection);
  const views = [null, null], priorClocks = [null, null];
  const recipients = new Map([[seats[0], 0], [seats[1], 1]]);
  const observers = ["public", "public", "referee"].map((role, i) => {
    const binding = bind("observer" + i);
    recipients.set(binding, role);
    return binding;
  });

  let durable, batch, writing = false;
  // Persist lightweight receipts across an asynchronous boundary. The real
  // room retains its normal journal and dedupe cache. No test-side state archive.
  const persistence = {
    async createMatch(record) {
      assert.equal(record.matchId, id);
      snapshot(record.initialState);
      durable = { hash: record.initialStateHash, revision: record.initialState.revision };
    },
    async appendEvent(record) {
      assert.equal(record.matchId, id);
      assert.equal(record.expectedRevision, durable.revision);
      assert.equal(room.currentRevision, durable.revision);
      assert.equal(batch.phases.at(-1), "persistence");
      assert.equal(writing, false);
      assert.equal(Boolean(record.checkpoint), (batch.round + 1) % recovery.checkpointInterval === 0);
      if (record.checkpoint) {
        assert.equal(record.checkpoint.stateHash, record.stateHash);
        snapshot(record.checkpoint.state);
        stats.checkpoints++;
      }
      writing = true;
      stats.simultaneousWrites = Math.max(stats.simultaneousWrites, ++inFlight);
      const start = now();
      await Promise.resolve();
      timings.writeWait.push(now() - start);
      inFlight--;
      writing = false;
      assert.equal(room.currentRevision, durable.revision);
      durable = { revision: record.revision, hash: record.stateHash };
      batch.writes++;
      const { state, checkpoint, terminal, actor, ...receipt } = record;
      return { kind: "stored", result: { ...receipt, accepted: true } };
    },
    async recordRejectedCommand(record) {
      assert.equal(record.code, "STALE_REVISION");
      assert.equal(record.revision, durable.revision);
      return { kind: "stored", result: record };
    },
  };
  const kernel = new GameCoreKernelPortV2();
  for (const method of ["execute", "project", "projectObserver"]) {
    const call = kernel[method].bind(kernel);
    kernel[method] = (...args) => {
      const start = now();
      const result = call(...args);
      const elapsed = now() - start;
      if (batch && batch.phases.at(-1) === "kernel" && method === "execute") batch.kernel = elapsed;
      if (batch && batch.phases.at(-1) === "projection" && method !== "execute") {
        batch.projection += elapsed;
        batch.projections++;
      }
      return result;
    };
  }

  function clock(seat, message) {
    const next = message.clock;
    assert(next && next.elapsedMs.every(Number.isSafeInteger));
    assert(!priorClocks[seat] || priorClocks[seat].elapsedMs.every((ms, i) => next.elapsedMs[i] >= ms));
    if (next.running !== null && mode === "ranked") {
      assert(next.actionRemainingMs > 0 && next.actionRemainingMs <= limitMs);
      const prior = priorClocks[seat];
      if (prior?.running === next.running && views[seat]?.turnNumber === message.state?.turnNumber)
        assert(next.actionRemainingMs <= prior.actionRemainingMs);
    }
    else assert.equal(next.actionRemainingMs, undefined);
    if (message.state) {
      assert.equal(message.state.availableActions.length > 0, next.running === seat);
      priorClocks[seat] = next;
    }
    stats.clockChecks++;
  }

  function send(binding, message) {
    const role = recipients.get(binding);
    assert.notEqual(role, undefined);
    assert.equal(message.matchId, id);
    assert.equal(message.stateHash, durable.hash);
    assert.equal(message.revision ?? message.currentRevision, durable.revision);
    assert.equal(room.currentRevision, durable.revision);
    const length = bytes(message);
    stats.messages++;
    stats.bytes += length;
    stats.maxMessageBytes = Math.max(stats.maxMessageBytes, length);
    if (!sampledMessages.has(message.type)) {
      ServerMessageV2Schema.parse(message);
      sampledMessages.add(message.type);
    }
    if (typeof role === "number") clock(role, message);
    if (message.type === "COMMAND_REJECTED_V2") {
      assert.equal(message.code, "STALE_REVISION");
      stats.stale++;
      return;
    }
    const view = message.state;
    assert.equal(view.viewer, role);
    for (const seat of [0, 1]) {
      const player = view.players[seat];
      const authorized = role === "referee" || role === seat;
      assert.equal(player.hand.length, authorized ? player.handCount : 0);
      assert.equal(player.baseCovered.length, authorized ? player.baseCoveredCount : 0);
    }
    if (role === "public") {
      assert.equal(view.pendingDecision, null);
      assert.equal(view.decisionCards.length + view.availableActions.length + view.legalActions.length, 0);
    } else if (role === "referee") {
      assert.equal(view.availableActions.length + view.legalActions.length, 0);
    } else if (view.pendingDecision) {
      assert.equal(view.pendingDecision.actor, role);
    }
    for (const e of message.events ?? []) {
      if (e.type !== "BASE_DEPLOYED" || e.actor === role || role === "referee") continue;
      assert(!("cardId" in e));
      stats.coveredChecks++;
    }
    if (typeof role === "number") views[role] = view;
    if (message.type === "COMMAND_ACCEPTED_V2") {
      assert.equal(message.events.length, 0);
      stats.duplicates++;
    } else if (batch) {
      assert.equal(batch.phases.at(-1), "projection");
      assert(!batch.receivers.has(binding));
      batch.receivers.add(binding);
      if (message.acceptedCommandId) {
        assert.equal(message.acceptedCommandId, batch.commandId);
        assert.equal(role, batch.seat);
        timings.response.push(now() - batch.start);
      }
    }
  }

  const room = new MatchRoomV2({
    id, mode, players, seed: id, catalog, persistence, kernel, rankedActionMs: limitMs,
    connections: { isOpen: binding => recipients.has(binding), send },
    onTransactionPhase(phase, commandId) {
      if (commandId === batch.commandId && batch.phases.length < order.length) {
        batch.phases.push(phase);
        if (phase === "serial") batch.serviceStart = now();
        if (phase === "broadcast") timings.service.push(now() - batch.serviceStart);
      } else if (commandId === batch.commandId + "-old") batch.rejected.push(phase);
      else batch.retry.push(phase);
    },
  });
  return {
    async initialize() {
      assert(await room.sendInitial());
      for (const observer of observers) room.observe(observer, recipients.get(observer), id + "-observe");
    },
    prepare(round) {
      const seat = views.findIndex(view => view.availableActions.length);
      assert(seat >= 0 && !room.isFrozen && !room.isEnded);
      const command = choosePracticeCommand(views[seat], "advanced");
      assert(command, id + ": no available command");
      if (views[seat].availableActions.includes("PASS_PRIORITY")) stats.responses++;
      const commandId = id + "-" + round;
      const envelope = { protocolVersion: PROTOCOL_VERSION_V2, requestId: commandId, matchId: id,
        commandId, expectedRevision: room.currentRevision, command };
      batch = { round, commandId, seat, writes: 0, phases: [], retry: [], rejected: [],
        receivers: new Set(), projections: 0, projection: 0 };
      return () => {
        batch.start = now();
        room.enqueueCommand(seat, seats[seat], envelope);
        if (!round) {
          room.enqueueCommand(seat, seats[seat], { ...envelope, requestId: commandId + "-retry" });
          room.enqueueCommand(seat, seats[seat], { ...envelope, commandId: commandId + "-old", requestId: commandId + "-old" });
        }
      };
    },
    async verify() {
      await room.whenIdle();
      assert.deepEqual(batch.phases, order);
      assert.deepEqual(batch.retry, batch.round ? [] : order.slice(0, 3));
      assert.deepEqual(batch.rejected, batch.round ? [] : order.slice(0, 5));
      assert.equal(batch.receivers.size, recipients.size);
      assert.equal(batch.projections, 4);
      assert.equal(batch.writes, 1);
      assert.equal(views[0].stateHash, views[1].stateHash);
      assert.equal(priorClocks[0].running, priorClocks[1].running);
      stats.maxWrites = Math.max(stats.maxWrites, batch.writes);
      stats.commands++;
      timings.kernel.push(batch.kernel);
      timings.projection.push(batch.projection);
    },
    async close() {
      await room.prepareForShutdown();
      assert(players.every(player => player.connection === null));
    },
  };
}

const mib = value => Math.round(value / 1048576 * 10) / 10;
function memory() {
  global.gc?.();
  const { heapUsed, rss } = process.memoryUsage();
  return { heapMiB: mib(heapUsed), rssMiB: mib(rss) };
}
const memoryUsage = { before: memory() };
const started = now();
async function exercise() {
  const active = [];
  try {
    for (let index = 0; index < rooms; index++) active.push(table(index));
    await Promise.all(active.map(row => row.initialize()));
    memoryUsage.started = memory();
    for (let round = 0; round < rounds; round++) {
      for (let offset = 0; offset < rooms; offset += burst) {
        const group = active.slice(offset, offset + burst);
        const submit = group.map(row => row.prepare(round));
        for (const enqueue of submit) enqueue();
        await Promise.all(group.map(row => row.verify()));
        await new Promise(resolve => setImmediate(resolve));
      }
    }
    memoryUsage.active = memory();
  } finally {
    await Promise.all(active.map(row => row.close()));
  }
}
await exercise();
await new Promise(resolve => setImmediate(resolve));
memoryUsage.closed = memory();
memoryUsage.peakRssMiB = mib(process.resourceUsage().maxRSS * 1024);
assert.equal(stats.commands, rooms * rounds);
assert.equal(stats.duplicates, rooms);
assert.equal(stats.stale, rooms);
assert.equal(stats.simultaneousWrites, burst);
assert(stats.coveredChecks > 0 && stats.responses > 0);
const metrics = {};
for (const [name, samples] of Object.entries(timings)) {
  assert.equal(samples.length, stats.commands);
  assert(samples.every(Number.isFinite));
  samples.sort((a, b) => a - b);
  const pct = p => samples[Math.ceil(p * samples.length) - 1];
  metrics[name] = { p50: pct(0.5), p95: pct(0.95), p99: pct(0.99), max: pct(1) };
}
const gates = {
  samples: stats.commands >= budget.samples,
  kernelP95: metrics.kernel.p95 <= budget.commandP95Ms,
  projectionP95: metrics.projection.p95 <= budget.projectionBatchP95Ms,
  snapshot: stats.maxSnapshotBytes <= budget.snapshotMaxBytes,
  writeCalls: stats.maxWrites <= budget.acceptedCommandDbTransactionsMax,
  checkpointInterval: recovery.checkpointInterval <= budget.checkpointIntervalMax,
};
console.log(JSON.stringify({ engine: recovery.engineVersion, rules: recovery.rulesetVersion, node: process.version,
  rooms, rounds, burst, modes, elapsedMs: now() - started, forcedGc: Boolean(global.gc), memoryUsage, stats, metricsMs: metrics, gates },
  (_, value) => typeof value === "number" ? Number(value.toFixed(3)) : value, 2));
if (Object.values(gates).includes(false)) process.exitCode = 1;
