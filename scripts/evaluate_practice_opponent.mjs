// Offline CPU evaluation. Policies see seat views, and all moves go through the rule engine.
import { availableParallelism } from "node:os";
import { readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
const {
  allowedCommandTypesV2, createSandboxGameV2, executeAuthoritativeCommandV2,
  hashStateV2, projectBattleViewV2, validateStateInvariantsV2,
} = await import(process.env.HRA_PRACTICE_CORE_URL ?? "@hero-rush/game-core");
const { advancedPracticeWeights, baselinePracticeWeights, choosePracticeCommand, practiceDevelopmentContext, practiceDevelopmentFeatures,
  practiceDevelopmentOptions, practiceDevelopmentPhase, PRACTICE_DEVELOPMENT_FEATURE_COUNT, PRACTICE_TEMPO_FEATURE_COUNT,
  practiceAttackFeatures, practiceAttackOptions, PRACTICE_ATTACK_FEATURE_COUNT,
  practiceMulliganFeatures, practiceMulliganOptions, PRACTICE_MULLIGAN_FEATURE_COUNT,
  adjustPracticeDevelopmentModel, practiceDecisionKind, refinePracticeCommand } = await import(
  process.env.HRA_PRACTICE_POLICY_URL ?? "../server/src/game/practiceOpponentV2.ts"
);
const roomPolicy = process.env.HRA_PRACTICE_VERIFY_ROOM === "1"
  ? (await import("../server/dist/game/practiceRoomOpponentV2.js")).choosePracticeRoomCommand : undefined;
import { decisionLabel } from "./practice_challenge.mjs";
import { cards, practiceDecks, tuningVariants } from "./practice_decks.mjs";

const decisions = {
  development: { options: practiceDevelopmentOptions, features: practiceDevelopmentFeatures, count: PRACTICE_DEVELOPMENT_FEATURE_COUNT },
  attack: { options: practiceAttackOptions, features: practiceAttackFeatures, count: PRACTICE_ATTACK_FEATURE_COUNT },
  mulligan: { options: practiceMulliganOptions, features: practiceMulliganFeatures, count: PRACTICE_MULLIGAN_FEATURE_COUNT },
};

function collectDecision(view, command, ordinal, kind, { collectContrast, collectTempo }) {
  const { options, features } = decisions[kind];
  const candidates = options(view, command);
  const every = kind === "mulligan" ? 1 : 3;
  if (candidates.length < 2 || ordinal % every !== 0) return { command };
  const selected = Math.floor(ordinal / every) % candidates.length;
  const explored = candidates[selected];
  if (collectTempo) return { command: explored,
    features: practiceDevelopmentFeatures(view, explored, practiceDevelopmentContext(view), false, true) };
  if (!collectContrast) return { command: explored, features: features(view, explored) };
  const context = practiceDevelopmentContext(view);
  const offered = candidates.map(candidate => features(view, candidate, context, false));
  const chosen = offered[selected];
  const centered = chosen.map((value, index) => value - offered.reduce((sum, option) => sum + option[index], 0) / offered.length);
  return { command: explored, features: centered };
}

function match(task, candidateSeat, timings, dataset, intervention, diagnostic, profiles) {
  const { seed, decks, weights, opponent } = task;
  let state = createSandboxGameV2({ matchId: "practice-training", seed, players: decks, cardDefinitions: cards });
  let hash = hashStateV2(state);
  let step = 0;
  if (diagnostic) diagnostic.starting = state.firstPlayer === candidateSeat;
  const samples = [];
  while (state.status !== "finished") {
    if (++step > 600) throw Error("move limit");
    const actor = allowedCommandTypesV2(state, 0).length ? 0 : 1;
    const view = projectBattleViewV2(state, actor, hash);
    const candidate = actor === candidateSeat;
    const configuredRoom = roomPolicy && candidate;
    const start = performance.now();
    let command = choosePracticeCommand(view, "advanced",
      candidate ? weights : opponent === "current" ? advancedPracticeWeights : baselinePracticeWeights);
    const proposalTime = profiles && candidate ? performance.now() : 0;
    const kind = practiceDecisionKind(view, command);
    if (command && kind && (candidate || task.collectKind)) {
      command = refinePracticeCommand(view, command, kind, task.models, candidate ? weights : undefined, task.laneOnly);
    }
    let elapsed = performance.now() - start;
    if (configuredRoom) {
      const roomStart = performance.now();
      const liveCommand = roomPolicy(view, "advanced");
      elapsed = performance.now() - roomStart;
      if (JSON.stringify(liveCommand) !== JSON.stringify(command)) {
        throw Error(`room policy differs at step ${step} ${view.flow.kind}`);
      }
    }
    const bin = Math.min(100, Math.floor(elapsed * 100));
    timings[candidate ? "candidate" : "baseline"][bin]++;
    if (profiles && candidate) {
      const phase = kind ?? view.pendingDecision?.kind ?? view.flow.kind;
      profiles[phase] ??= [0, 0, 0];
      profiles[phase][0]++;
      if (bin >= 5) profiles[phase][1]++;
      if (proposalTime - start >= 0.05) profiles[phase][2]++;
    }
    if (!command) throw Error(`no move: step ${step} ${view.flow.kind} ${decisionLabel(view) ?? ""}`);
    if (intervention && candidate && kind === "development" && intervention.sample === undefined) {
      const options = practiceDevelopmentOptions(view, command);
      if (options.length > 1 && intervention.remaining-- === 0) {
        const alternative = options[1 + intervention.alternative % (options.length - 1)];
        const context = practiceDevelopmentContext(view);
        const incumbent = practiceDevelopmentFeatures(view, command, context, false);
        const offered = practiceDevelopmentFeatures(view, alternative, context, false);
        intervention.step = step;
        intervention.sample = [practiceDevelopmentPhase(view), ...offered.map((value, i) => value - incumbent[i])];
        if (intervention.explore) command = alternative;
      }
    } else if (dataset && kind && task.collectKind === kind) {
      const ordinal = task.ordinal * 97 + step * 19 + candidateSeat * 7 + actor * 11;
      const trial = collectDecision(view, command, ordinal, kind, task);
      command = trial.command;
      if (trial.features) {
        if (task.collectPhase) trial.features.unshift(practiceDevelopmentPhase(view));
        samples.push({ actor, features: trial.features });
      }
    }
    const result = executeAuthoritativeCommandV2(state, { actor, command, commandId: String(step), expectedRevision: state.revision });
    if (!result.ok) throw Error(`${result.code}: ${result.message} (step ${step} ${view.flow.kind} ${decisionLabel(view) ?? ""})`);
    if (diagnostic) {
      for (const event of result.events) {
        if (event.type === "GAME_WON") diagnostic.reason = event.reason;
        if (event.type === "BREACH_HIT") {
          diagnostic[event.attacker === candidateSeat ? "awards" : "allowed"] += event.rushCount ?? 1;
        }
        if (event.type === "CHARACTERS_RETREATED_BY_BATTLE") diagnostic.trades += event.cardIds.length;
      }
    }
    state = result.state;
    hash = result.stateHash;
    const issues = validateStateInvariantsV2(state);
    if (issues.length) throw Error(`step ${step} ${command.type}: ${issues.join(", ")}`);
  }
  if (task.profile && diagnostic) diagnostic.finish = { stateHash: hash, steps: step };
  if (dataset && state.winner !== null) for (const sample of samples) dataset.push([sample.actor === state.winner ? 1 : 0, ...sample.features]);
  if (state.winner === null) return "draw";
  return state.winner === candidateSeat ? "win" : "loss";
}

function evaluate({ tasks, collect }) {
  const timings = { candidate: new Uint32Array(101), baseline: new Uint32Array(101) };
  const dataset = collect ? [] : undefined;
  const diagnostics = [];
  const profiles = {};
  const results = tasks.map(task => ({ seed: task.seed, cohort: task.cohort, opponent: task.opponent,
    decks: task.decks.map(deck => deck.name), results: [0, 1].map(seat => {
    try {
      if (!task.collectPaired) {
        const diagnostic = task.probe || task.profile
          ? { seed: task.seed, seat, deck: task.decks[seat].name, opponent: task.opponent, awards: 0, allowed: 0, trades: 0 }
          : undefined;
        const result = match(task, seat, timings, dataset, undefined, diagnostic, task.profile ? profiles : undefined);
        if (diagnostic) diagnostics.push({ ...diagnostic, result });
        return result;
      }
      const remaining = (task.ordinal * 5 + seat * 7) % 12;
      const alternative = Math.floor(task.ordinal / 12) * 11 + task.ordinal * 7 + seat * 3;
      const control = { remaining, alternative };
      const explored = { remaining, alternative, explore: true };
      const original = match(task, seat, timings, undefined, control);
      const changed = match(task, seat, timings, undefined, explored);
      if (control.step !== explored.step || String(control.sample) !== String(explored.sample)) {
        throw Error("Paired exploration diverged before the intervention");
      }
      if (explored.sample && original !== changed) {
        const [phase, ...delta] = explored.sample;
        const outcomes = { loss: 0, draw: 0.5, win: 1 };
        const improvement = outcomes[changed] > outcomes[original] ? 1 : 0;
        dataset.push([improvement, phase, ...delta], [1 - improvement, phase, ...delta.map(value => -value)]);
      }
      return changed;
    }
    catch (error) { return { seat, error: error.message }; }
  }) }));
  return { results, timings, dataset, diagnostics, profiles };
}

function schedule(decks, count, cohort, salt, opponent = "advanced", seedGroup = cohort) {
  return Array.from({ length: count }, (_, i) => {
    const cycle = Math.floor(i / decks.length);
    const a = decks[(i + salt) % decks.length];
    const b = decks[(cycle + i + salt + 1) % decks.length];
    return { seed: `weights-${seedGroup}-${salt}-${i}-${a.name}-${b.name}`, decks: [a, b], cohort, opponent };
  });
}

function schedulePowerProbes(variants, count, salt, cohort, opponent = "advanced") {
  const power = variants.find(deck => deck.name === "SD06-variant");
  if (!power) throw Error("Missing SD06 training variant");
  return Array.from({ length: count }, (_, i) => {
    const foe = variants[(i + salt) % variants.length];
    const decks = i % 2 ? [foe, power] : [power, foe];
    return { seed: `weights-${cohort}-${salt}-${i}-${decks[0].name}-${decks[1].name}`, decks, cohort, opponent };
  });
}

function selectionLatency(shards, policy) {
  const timings = Array.from({ length: 101 }, (_, i) => shards.reduce((total, part) => total + part.timings[policy][i], 0));
  const samples = timings.reduce((a, b) => a + b, 0);
  let cumulative = 0;
  const bin = timings.findIndex(count => (cumulative += count) >= samples * 0.95);
  return { samples, p95MsUpper: samples && bin < 100 ? (bin + 1) / 100 : null };
}

function decisionBudgetProfile(shards) {
  const merge = (kind, rows) => {
    const bins = rows.flatMap(shard => shard.profiles[kind] ? [shard.profiles[kind]] : []);
    const samples = bins.reduce((sum, counts) => sum + counts[0], 0);
    const atBudget = bins.reduce((sum, counts) => sum + counts[1], 0);
    const proposalAtBudget = bins.reduce((sum, counts) => sum + counts[2], 0);
    return { samples, atOrAboveBudget: atBudget, proposalAtOrAboveBudget: proposalAtBudget };
  };
  const kinds = new Set(shards.flatMap(shard => Object.keys(shard.profiles)));
  return Object.fromEntries([...kinds].map(kind => [kind, merge(kind, shards)]));
}

function pairedEstimate(points) {
  const mean = points.reduce((sum, point) => sum + point, 0) / points.length;
  const variance = points.reduce((sum, point) => sum + (point - mean) ** 2, 0) / (points.length - 1);
  return { mean, lower95: Math.max(0, mean - 1.96 * Math.sqrt(variance / points.length)) };
}

function pairedScore(rows) {
  const wins = rows.map(row => row.results.filter(result => result === "win").length / 2);
  const points = rows.map((row, i) => wins[i] + row.results.filter(result => result === "draw").length / 4);
  const score = pairedEstimate(points);
  const winRate = pairedEstimate(wins);
  return { games: 2 * rows.length, winRate: winRate.mean, score: score.mean,
    lower95: score.lower95, winLower95: winRate.lower95 };
}

async function summarize(weights, scenarios, workers, datasetPath, models, collection) {
  const started = performance.now();
  // Report batch load beside timings so runs made at different concurrency
  // can be compared without mistaking host contention for a policy change.
  const parallelism = { workers, available: availableParallelism() };
  const shards = await Promise.all(Array.from({ length: workers }, (_, index) => new Promise((resolve, reject) => {
    const tasks = scenarios.map((scenario, ordinal) => ({ ...scenario, ordinal, weights, models, ...collection })).filter((_, i) => i % workers === index);
    const worker = new Worker(new URL(import.meta.url), { workerData: { tasks, collect: !!datasetPath } });
    worker.once("error", reject);
    worker.once("message", resolve);
    worker.once("exit", code => reject(Error(`Practice worker stopped without a result (exit ${code})`)));
  })));
  const rows = shards.flatMap(part => part.results);
  const completed = rows.flatMap(row => row.results.filter(result => typeof result === "string"));
  const errors = rows.flatMap(({ seed, results }) => results.filter(result => typeof result !== "string").map(result => ({ seed, ...result })));
  const wins = completed.filter(outcome => outcome === "win").length;
  const draws = completed.filter(outcome => outcome === "draw").length;
  const byCohort = [...new Set(rows.map(row => row.cohort))]
    .map(cohort => [cohort, pairedScore(rows.filter(row => row.cohort === cohort))]);
  const cohorts = Object.fromEntries(byCohort.map(([cohort, result]) => [cohort, result.score]));
  const cohortWinRates = Object.fromEntries(byCohort.map(([cohort, result]) => [cohort, result.winRate]));
  const byDeck = new Map();
  for (const row of rows) {
    if (row.opponent !== "advanced") continue;
    row.decks.forEach((deck, seat) => {
      const result = byDeck.get(deck) ?? { games: 0, wins: 0 };
      result.games++;
      if (row.results[seat] === "win") result.wins++;
      byDeck.set(deck, result);
    });
  }
  const deckWinRates = Object.fromEntries([...byDeck].map(([deck, { games, wins }]) => [deck, { games, wins, winRate: wins / games }]));
  const advanced = pairedScore(rows.filter(row => row.opponent === "advanced"));
  const current = pairedScore(rows.filter(row => row.opponent === "current"));
  let probeResults;
  if (collection.probe) {
    const counts = new Map();
    for (const game of shards.flatMap(shard => shard.diagnostics)) {
      const key = `${game.deck}/${game.opponent}/${game.starting ? "first" : "second"}`;
      const tally = counts.get(key) ?? { games: 0, wins: 0, draws: 0, awards: 0, allowed: 0, trades: 0, defeatReasons: {} };
      tally.games++;
      tally.awards += game.awards;
      tally.allowed += game.allowed;
      tally.trades += game.trades;
      if (game.result === "win") tally.wins++;
      if (game.result === "draw") tally.draws++;
      if (game.result === "loss") tally.defeatReasons[game.reason] = (tally.defeatReasons[game.reason] ?? 0) + 1;
      counts.set(key, tally);
    }
    probeResults = Object.fromEntries(counts);
  }
  let trainingRows;
  if (datasetPath) {
    const dataset = shards.flatMap(shard => shard.dataset);
    writeFileSync(datasetPath, dataset.map(row => row.join(",")).join("\n") + "\n");
    trainingRows = dataset.length;
  }
  return { weights, wins, losses: completed.length - wins - draws, draws,
    failures: errors.length, errors: errors.slice(0, 8), ...pairedScore(rows), advanced, current, cohorts, cohortWinRates, deckWinRates,
    trainingRows, probeResults, decisionBudgetProfile: collection.profile ? decisionBudgetProfile(shards) : undefined,
    terminalStates: collection.profile ? Object.fromEntries(shards.flatMap(part => part.diagnostics)
      .map(game => [`${game.seed}/${game.seat}`, game.finish])) : undefined,
    scheduledGames: rows.length * (datasetPath && collection.collectPaired ? 4 : 2),
    ...selectionLatency(shards, "candidate"), baselineLatency: selectionLatency(shards, "baseline"),
    parallelism, elapsedSeconds: Math.round((performance.now() - started) / 1000) };
}

async function run() {
  const [mode, input = "{}", pairCount = "96", workerCount = String(Math.min(6, availableParallelism())), offset = "0", artifact, teacher] = process.argv.slice(2);
  const [pairs, workers, salt] = [pairCount, workerCount, offset].map(Number);
  const overrides = JSON.parse(input);
  const collectKinds = { collect: "development", "collect-phase": "development", "collect-contrast": "development",
    "collect-paired": "development", "collect-tempo": "development", "collect-attack": "attack", "collect-mulligan": "mulligan" };
  const collectKind = Object.hasOwn(collectKinds, mode) ? collectKinds[mode] : undefined;
  const collect = !!collectKind;
  const acceptance = mode === "accept-a" ? 0 : mode === "accept-b" ? 1 : undefined;
  const holdout = mode === "holdout" || mode === "profile" || acceptance !== undefined;
  if ((mode !== "tune" && mode !== "tune-balanced" && mode !== "probe-power" && !holdout && !collect) || (collect && !artifact)
    || ![pairs, workers, salt].every(Number.isSafeInteger) || pairs < 6 || pairs > 10000
    || workers < 1 || workers > 16 || salt < 0 || salt > 10000 || !overrides || Array.isArray(overrides) || typeof overrides !== "object"
    || Object.entries(overrides).some(([key, value]) => !Object.hasOwn(baselinePracticeWeights, key) || !Number.isSafeInteger(value) || value < 0 || value > 30000)) {
    throw Error("Usage: node scripts/evaluate_practice_opponent.mjs tune|tune-balanced|probe-power|holdout|profile|accept-a|accept-b|collect|collect-phase|collect-contrast|collect-paired|collect-tempo|collect-attack|collect-mulligan [weights JSON] [pairs] [workers] [seed] [model or collection output] [self-play model]");
  }
  const catalog = practiceDecks("catalog");
  const trainingDecks = catalog.filter((_, i) => i % 3 !== 1);
  const heldCatalog = catalog.filter((_, i) => i % 3 === 1)
    .filter((_, i) => acceptance === undefined || i % 2 === acceptance);
  const starters = [...practiceDecks("precons"), ...practiceDecks("training")];
  const heldStarters = starters.filter((_, i) => acceptance === undefined || i % 2 === acceptance);
  const third = Math.floor(pairs / 3);
  const heldSchedule = (decks, count, cohort, opponent = "advanced") => schedule(decks, count, cohort, salt, opponent,
    acceptance === undefined ? cohort : `${mode}-${cohort}`);
  const variants = holdout ? [] : tuningVariants(starters, trainingDecks);
  const balanced = mode === "tune-balanced";
  const varied = balanced ? [...variants, ...tuningVariants(starters, trainingDecks, 7)] : variants;
  const starterRatio = balanced ? Math.floor(pairs * 0.5) : pairs - 2 * third;
  const scenarios = mode === "probe-power" ? [
    ...schedulePowerProbes(variants, pairs - third, salt, "probe-power-original"),
    ...schedulePowerProbes(variants, third, salt, "probe-power-current", "current"),
  ] : !holdout ? [
    ...schedule(trainingDecks, pairs - third - starterRatio, "tuning-advanced", salt),
    ...schedule(varied, starterRatio, "tuning-variants", salt),
    ...schedule(balanced ? varied : trainingDecks, third, "tuning-current", salt, "current"),
  ] : [
    ...heldSchedule(heldCatalog, third, "held-out-catalog"),
    ...heldSchedule(heldStarters, pairs - 2 * third, "held-out-starters"),
    ...heldSchedule(heldStarters, third, "held-out-current", "current"),
  ];
  const modelPath = collect ? teacher : artifact;
  const modelSource = modelPath ? readFileSync(modelPath) : undefined;
  const modelSha256 = modelSource ? createHash("sha256").update(modelSource).digest("hex") : null;
  const model = modelSource ? JSON.parse(modelSource.toString("utf8")) : {};
  if (!model || typeof model !== "object" || Array.isArray(model)) throw Error("Invalid practice model");
  if (model.positionMode !== undefined && model.positionMode !== "lane") throw Error("Invalid development position mode");
  const models = model.coefficients ? { development: model } : model;
  for (const [name, decision] of Object.entries(decisions)) {
    const scorer = models[name];
    const count = name === "development" && scorer?.coefficients?.length === PRACTICE_TEMPO_FEATURE_COUNT
      ? PRACTICE_TEMPO_FEATURE_COUNT : decision.count;
    const validCoefficients = values => Array.isArray(values) && values.length === count && values.every(Number.isFinite);
    if (scorer && (!validCoefficients(scorer.coefficients) || !Number.isFinite(scorer.incumbentMargin)
      || scorer.incumbentMargin < 0 || scorer.incumbentMargin > 1)) throw Error(`Invalid ${name} practice model`);
    const stages = scorer?.phaseCoefficients;
    if (stages !== undefined && (name !== "development" || !Array.isArray(stages)
      || stages.length !== 2 || !stages.every(validCoefficients))) throw Error(`Invalid ${name} phase coefficients`);
  }
  if (models.alternateDevelopment) {
    const main = models.development;
    const alternate = models.alternateDevelopment;
    const count = PRACTICE_DEVELOPMENT_FEATURE_COUNT;
    const validCoefficients = values => Array.isArray(values) && values.length === count && values.every(Number.isFinite);
    if (!validCoefficients(main?.coefficients) || !validCoefficients(alternate.coefficients)
      || !Array.isArray(alternate.mix) || alternate.mix.length !== 3
      || alternate.mix.some(value => !Number.isFinite(value) || value < 0 || value > 1)) throw Error("Invalid alternate development model");
    const blended = alternate.mix.map((weight, phase) => (main.phaseCoefficients?.[phase - 1] ?? main.coefficients)
      .map((value, i) => value * (1 - weight) + alternate.coefficients[i] * weight));
    models.development = { coefficients: blended[0], phaseCoefficients: blended.slice(1), incumbentMargin: main.incumbentMargin };
    delete models.alternateDevelopment;
  }
  if (models.development) models.development = adjustPracticeDevelopmentModel(models.development, overrides);
  const collection = { collectKind, collectPhase: ["collect-phase", "collect-contrast", "collect-tempo"].includes(mode),
    collectContrast: mode === "collect-contrast", collectPaired: mode === "collect-paired", collectTempo: mode === "collect-tempo",
    probe: mode === "probe-power", profile: mode === "profile", laneOnly: model.positionMode === "lane" };
  const result = await summarize({ ...baselinePracticeWeights, ...overrides }, scenarios, Math.min(workers, pairs),
    collect ? artifact : undefined, models, collection);
  const heldDecks = acceptance === undefined ? undefined : [...heldCatalog, ...heldStarters].map(deck => deck.name);
  console.log(JSON.stringify({ mode, salt, heldDecks, modelSha256, roomPolicyVerified: Boolean(roomPolicy), ...result }));
}

if (isMainThread) await run();
else parentPort.postMessage(evaluate(workerData));
