// Run after building game-core. No network, full game snapshots or traces retained.
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { effectRegistrySnapshotV2 } from "@hero-rush/game-core";
import { createSandboxGameV2, executeAuthoritativeCommandV2, allowedCommandTypesV2,
  projectBattleViewV2, hashStateV2, validateStateInvariantsV2 } from "@hero-rush/game-core";
import { practiceLineups } from "../src/features/decks/practiceLineups.ts";
import { createChallengePolicy, decisionLabel } from "./practice_challenge.mjs";
import { choosePracticeCommand } from "../server/src/game/practiceOpponentV2.ts";

const rounds = Number(process.argv[2] ?? 4);
const offset = Number(process.argv[3] ?? 0);
if (!Number.isSafeInteger(offset) || offset < 0 || offset > 10000) throw Error("Invalid seed offset");
if (!Number.isSafeInteger(rounds) || rounds < 1 || rounds > 100) throw Error("Expected 1 to 100 rounds");
const read = file => JSON.parse(readFileSync(new URL("../public/" + file + ".json", import.meta.url)));
const { cards } = read("cards");
const expanded = process.argv.includes("--catalog");
const challenge = process.argv.includes("--challenge");
const shard = process.argv.find(arg => arg.startsWith("--shard="))?.slice(8) ?? "0/1";
if (!/^\d+\/\d+$/.test(shard)) throw Error("Use --shard=0/4 through --shard=3/4");
const [index, workers] = shard.split("/").map(Number);
if (workers < 1 || workers > 64 || index >= workers) throw Error("Invalid shard");
let ordinal = 0;
// Compare two builds without keeping hands, board snapshots or replay files.
const digest = process.argv.includes("--digest") ? createHash("sha256") : null;
if (digest) digest.update(JSON.stringify(effectRegistrySnapshotV2()));
const seenCards = new Set();
const seenDecks = new Set();
// Count committed effect presentations separately from cards that only entered a hand.
// A presentation does not imply that every operation or conditional branch succeeded.
const presentedNumbers = new Set();
const presentedEffects = new Set();
let presentations = 0;
const byId = new Map(cards.map(c => [c.id, c]));
// Rotate the full catalog. A small colour pool may use one other colour for filler.
// Select a different name for each spare slot. Never bypass deck validation.
function catalogDecks() {
  const unique = Array.from(new Map(cards.map(c => [c.card_no, c])).values());
  const impacts = unique.filter(c => c.card_type === 2);
  const result = [];
  for (const color of new Set(unique.filter(c => c.card_type === 1).map(c => c.attribute))) {
    const pool = unique.filter(c => c.card_type === 1 && c.attribute === color);
    const count = Math.ceil(pool.length / 50);
    for (let j = 0; j < count; j++) {
      const batch = pool.filter((_, i) => i % count === j);
      const names = new Set(batch.map(c => c.name));
      const filler = pool.length < 50 ? unique.filter(c => c.card_type === 1 && c.attribute === (color === 2 ? 1 : 2)) : pool;
      for (const candidate of filler) {
        if (batch.length === 50) break;
        if (!names.has(candidate.name)) {
          batch.push(candidate);
          names.add(candidate.name);
        }
      }
      if (batch.length !== 50 || new Set(batch.map(c => c.attribute)).size > 2) throw Error("Invalid test deck");
      result.push({ name: "pool-" + color + "-" + j, mainDeck: batch.map(c => c.id),
        rushDeck: Array.from({length: 9}, (_, k) => impacts[(result.length * 9 + k) % impacts.length].id) });
    }
  }
  return result;
}
const newStarters = process.argv.includes("--training");
if (expanded && newStarters) throw Error("Choose either --catalog or --training");
const decks = newStarters ? practiceLineups(cards).map(({ id, mainDeck, rushDeck }) => ({name: id.slice(9), mainDeck, rushDeck}))
  : expanded ? catalogDecks() : ["SD01", "SD02", "SD03", "SD04"].map(name => ({
  name, mainDeck: read("precon_" + name.toLowerCase()).cards,
  rushDeck: Array(9).fill(cards.find(c => c.card_type === 2 && c.card_no.startsWith(name)).id),
}));
if (newStarters && decks.length !== 2) throw Error("Incomplete HRA training deck");
const matchups = [
  ["advanced", "advanced"], ["advanced", "standard"], ["standard", "advanced"],
  ["easy", "advanced"], ["advanced", "easy"], ["standard", "standard"],
  ["standard", "easy"], ["easy", "standard"], ["easy", "easy"],
];
const timings = new Uint32Array(501); // cumulative, 10-microsecond bins, 5 ms overflow
let games = 0, commands = 0, maxMoves = 0, responses = 0, activations = 0, resolves = 0, targets = 0;
const failed = [];
for (let round = offset; round < offset + rounds; round++) {
  const levels = matchups[round % matchups.length];
  for (const a of decks) for (const b of decks) {
    if (ordinal++ % workers !== index) continue;
    const policy = challenge ? createChallengePolicy(choosePracticeCommand) : choosePracticeCommand;
    let decision, lastEffect;
    const seed = [a.name, b.name, round].join("-");
    let state = createSandboxGameV2({ matchId: "local", seed, players: [a,b], cardDefinitions: cards });
    for (const id of [...a.mainDeck, ...b.mainDeck]) seenDecks.add(byId.get(id).card_no);
    let step = 0;
    let hash = hashStateV2(state);
    try {
      while (state.status !== "finished") {
        if (++step > 600) throw Error("move limit");
        const actor = allowedCommandTypesV2(state, 0).length ? 0 : 1;
        const view = projectBattleViewV2(state, actor, hash);
        if (expanded) for (const card of view.players[actor].hand) seenCards.add(byId.get(card.definitionId).card_no);
        const start = performance.now();
        const command = policy(view, levels[actor]);
        decision = decisionLabel(view);
        if (command?.type === "ACTIVATE_EFFECT") lastEffect = command.effectId;
        timings[Math.min(500, Math.floor((performance.now() - start) * 100))]++;
        if (!command) throw Error("no move");
        if (command.type === "ACTIVATE_EFFECT") activations++;
        if (view.availableActions.includes("PASS_PRIORITY") && command.type !== "PASS_PRIORITY") responses++;
        if (view.pendingDecision?.kind === "OPTIONAL_EFFECT" && command.cardIds?.includes("resolve")) resolves++;
        if (view.pendingDecision?.kind === "EFFECT_TARGETS") targets++;
        const result = executeAuthoritativeCommandV2(state, { actor, command, commandId: String(step), expectedRevision: state.revision });
        if (!result.ok) throw Error(result.code + " " + result.message);
        if (digest) digest.update(JSON.stringify([seed, step, actor, view.legalActions, view.pendingDecision,
          command, result.events, result.stateHash]) + "\n");
        if (expanded) for (const event of result.events) {
          if (event.type !== "EFFECT_PRESENTED") continue;
          const number = byId.get(event.definitionId)?.card_no;
          if (!number) throw Error("Unknown presentation source " + event.definitionId);
          presentedNumbers.add(number);
          presentedEffects.add(number + "/" + event.effectId);
          presentations++;
        }
        state = result.state;
        hash = result.stateHash;
        const issues = validateStateInvariantsV2(state);
        if (issues.length) throw Error(issues.join(", "));
        commands++;
      }
      maxMoves = Math.max(maxMoves, step);
      games++;
    } catch (error) {
      const failure = { seed, step, phase: state.flow.kind, decision, lastEffect, error: error.message };
      console.error(failure);
      failed.push(failure);
    }
  }
  let count = 0;
  const bin = timings.findIndex(amount => (count += amount) >= commands * 0.95);
  const p95 = bin === 500 ? ">=5ms" : "<" + ((bin + 1) / 100) + "ms";
  console.log({ games, levels, commands, maxMoves, activations, responses, resolves, targets, p95, failures: failed.length });
}
if (expanded) {
  const total = new Set(cards.filter(c => c.card_type === 1).map(c => c.card_no)).size;
  console.log({ total, inDecks: seenDecks.size, reachedHand: seenCards.size });
  console.log({ presentations, sourceNumbers: presentedNumbers.size, sourceEffectPairs: presentedEffects.size });
  if (workers > 1) console.log("Coverage", JSON.stringify({ shard, total, expectedGames: rounds * decks.length ** 2,
    games, commands, activations, resolves, targets, presentations, decks: [...seenDecks], hands: [...seenCards], effects: [...presentedEffects] }));
  if (workers === 1 && seenDecks.size !== total) throw Error("Catalog incomplete");
}
if (failed.length) process.exitCode = 1;
else if (digest) console.log("Behavior digest:", digest.digest("hex"));
