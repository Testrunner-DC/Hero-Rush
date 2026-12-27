// Run after building game-core. No network, full game snapshots or traces retained.
import { readFileSync } from "node:fs";
import { createSandboxGameV2, executeAuthoritativeCommandV2, allowedCommandTypesV2,
  projectBattleViewV2, hashStateV2, validateStateInvariantsV2 } from "@hero-rush/game-core";
import { choosePracticeCommand } from "../server/src/game/practiceOpponentV2.ts";

const rounds = Number(process.argv[2] ?? 4);
const offset = Number(process.argv[3] ?? 0);
if (!Number.isSafeInteger(offset) || offset < 0 || offset > 10000) throw Error("Invalid seed offset");
if (!Number.isSafeInteger(rounds) || rounds < 1 || rounds > 100) throw Error("Expected 1 to 100 rounds");
const read = file => JSON.parse(readFileSync(new URL("../public/" + file + ".json", import.meta.url)));
const { cards } = read("cards");
const decks = ["SD01", "SD02", "SD03", "SD04"].map(name => ({
  name, mainDeck: read("precon_" + name.toLowerCase()).cards,
  rushDeck: Array(9).fill(cards.find(c => c.card_type === 2 && c.card_no.startsWith(name)).id),
}));
let games = 0, commands = 0, maxMoves = 0;
const failed = [];
for (let round = offset; round < offset + rounds; round++) {
  for (const a of decks) for (const b of decks) {
    const seed = [a.name, b.name, round].join("-");
    const levels = [["standard", "standard"], ["standard", "easy"], ["easy", "standard"], ["easy", "easy"]][round % 4];
    let state = createSandboxGameV2({ matchId: "local", seed, players: [a,b], cardDefinitions: cards });
    let step = 0;
    let hash = hashStateV2(state);
    try {
      while (state.status !== "finished") {
        if (++step > 600) throw Error("move limit");
        const actor = allowedCommandTypesV2(state, 0).length ? 0 : 1;
        const view = projectBattleViewV2(state, actor, hash);
        const command = choosePracticeCommand(view, levels[actor]);
        if (!command) throw Error("no move");
        const result = executeAuthoritativeCommandV2(state, { actor, command, commandId: String(step), expectedRevision: state.revision });
        if (!result.ok) throw Error(result.code + " " + result.message);
        state = result.state;
        hash = result.stateHash;
        const issues = validateStateInvariantsV2(state);
        if (issues.length) throw Error(issues.join(", "));
        commands++;
      }
      maxMoves = Math.max(maxMoves, step);
      games++;
    } catch (error) {
      const failure = { seed, step, phase: state.flow.kind, decision: state.decision?.kind, error: error.message };
      console.error(failure);
      failed.push(failure);
    }
  }
  console.log({ games, commands, maxMoves, failures: failed.length });
}
if (failed.length) process.exitCode = 1;
