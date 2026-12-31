// Run after building game-core. No network, full game snapshots or traces retained.
import { createHash } from "node:crypto";
import { effectRegistrySnapshotV2 } from "@hero-rush/game-core";
import { createSandboxGameV2, executeAuthoritativeCommandV2, allowedCommandTypesV2,
  projectBattleViewV2, hashStateV2, validateStateInvariantsV2 } from "@hero-rush/game-core";
import { assertActionRules, createChallengePolicy, decisionLabel } from "./practice_challenge.mjs";
import { cards, practiceDecks } from "./practice_decks.mjs";
import { pairDecks } from "./joint_decks.mjs";
import { themeDecks, exploreThemes } from "./theme_decks.mjs";
import { choosePracticeCommand } from "../server/src/game/practiceOpponentV2.ts";

const rounds = Number(process.argv[2] ?? 4);
const offset = Number(process.argv[3] ?? 0);
if (!Number.isSafeInteger(offset) || offset < 0 || offset > 10000) throw Error("Invalid seed offset");
if (!Number.isSafeInteger(rounds) || rounds < 1 || rounds > 100) throw Error("Expected 1 to 100 rounds");
const joint = process.argv.includes("--joint") ? pairDecks(cards) : null;
const replaySeed = process.argv.find(x=>x.startsWith("--only-seed="))?.slice(12);
const themes = process.argv.includes("--themes");
const expanded = themes || !!joint || process.argv.includes("--catalog");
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
const newStarters = process.argv.includes("--training");
if (expanded && newStarters) throw Error("Choose either --catalog or --training");
const decks = themes ? themeDecks(cards) : joint?.teams ?? practiceDecks(newStarters ? "training" : expanded ? "catalog" : "precons");
const gamePairs = joint ? [] : null;
const repeats = {};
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
  for (const [i,a] of decks.entries()) for (const b of joint ? [decks[(i+1+round*31)%decks.length]] : decks) {
    if (ordinal++ % workers !== index) continue;
    const policy = themes ? exploreThemes(createChallengePolicy(choosePracticeCommand, id=>repeats[id]=(repeats[id]??0)+1),byId)
      : challenge ? createChallengePolicy(choosePracticeCommand) : choosePracticeCommand;
    let decision, lastEffect;
    const seed = [a.name, b.name, round].join("-");
    if (replaySeed && seed !== replaySeed) continue;
    let state = createSandboxGameV2({ matchId: "local", seed, players: [a,b], cardDefinitions: cards });
    for (const id of [...a.mainDeck, ...b.mainDeck]) seenDecks.add(byId.get(id).card_no);
    const effects = [new Set(), new Set()];
    let step = 0;
    let hash = hashStateV2(state);
    try {
      while (state.status !== "finished") {
        if (++step > 600) throw Error("move limit");
        const actor = allowedCommandTypesV2(state, 0).length ? 0 : 1;
        const view = projectBattleViewV2(state, actor, hash);
        assertActionRules(state, view);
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
          if (joint) effects[event.actor].add(number + "/" + event.effectId);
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
      if (joint) gamePairs.push([round, i, ...effects.map(items=>[...items])]);
    } catch (error) {
      if (joint || themes) console.error(error.stack);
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
if (joint) {
  console.log("Joint",JSON.stringify({shard,games,commands,totalPairs:joint.totalPairs,teams:decks.length,gamePairs}));
} else if (expanded) {
  const total = new Set(cards.filter(c => c.card_type === 1).map(c => c.card_no)).size;
  console.log({ total, inDecks: seenDecks.size, reachedHand: seenCards.size });
  console.log({ presentations, sourceNumbers: presentedNumbers.size, sourceEffectPairs: presentedEffects.size });
  if (workers > 1) console.log("Coverage", JSON.stringify({ shard, total, expectedGames: rounds * decks.length ** 2,
    games, commands, activations, resolves, targets, presentations, repeats, decks: [...seenDecks], hands: [...seenCards], effects: [...presentedEffects] }));
  if (!themes && !replaySeed && workers === 1 && seenDecks.size !== total) throw Error("Catalog incomplete");
}
if (replaySeed && !failed.length && games!==1) throw Error("Seed not found: "+replaySeed);
if (failed.length) process.exitCode = 1;
else if (digest) console.log("Behavior digest:", digest.digest("hex"));
