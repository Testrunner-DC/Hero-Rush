// Standard and activation-first policies use the same catalog, seats and seeds.
// In-memory summaries only. Fail the run on a missing matchup or rejected command.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
const run = promisify(execFile);
const driver = fileURLToPath(new URL("./practice_soak.mjs", import.meta.url));
const [offset = "0", threads = "4"] = process.argv.slice(2);
const count = Number(threads);
if (!Number.isInteger(count) || count < 2 || count > 16) throw Error("Use 2 to 16 workers");

async function audit(challenge) {
  const parts = await Promise.all(Array.from({ length: count }, async (_, i) => {
    const shard = i + "/" + count;
    const args = [driver, "1", offset, "--catalog", "--shard=" + shard];
    if (challenge) args.push("--challenge");
    const { stdout } = await run(process.execPath, args);
    const line = stdout.split(/\r?\n/).find(l => l.startsWith("Coverage "));
    const result = JSON.parse(line.slice("Coverage ".length));
    if (result.shard !== shard) throw Error("Incorrect matchup shard");
    return result;
  }));
  const union = key => new Set(parts.flatMap(p => p[key]));
  const sum = key => parts.reduce((n, p) => n + p[key], 0);
  const effects = union("effects"), hands = union("hands");
  if (union("decks").size !== parts[0].total || sum("games") !== parts[0].expectedGames) {
    throw Error("Incomplete catalog or matchup coverage");
  }
  const counts = Object.fromEntries(["games", "commands", "activations", "resolves", "targets", "presentations"].map(k => [k, sum(k)]));
  console.log({ policy: challenge ? "challenge" : "practice", offset, ...counts,
    inDecks: parts[0].total, reachedHand: hands.size, sourceNumbers: sources(effects), sourceEffectPairs: effects.size });
  return { effects, hands };
}
const sources = effects => new Set([...effects].map(key => key.split("/")[0])).size;
const normal = await audit(false);
const challenge = await audit(true);
const effects = new Set([...normal.effects, ...challenge.effects]);
console.log({ combinedHands: new Set([...normal.hands, ...challenge.hands]).size,
  combinedSources: sources(effects), combinedPairs: effects.size, additionalPairs: effects.size - normal.effects.size });
