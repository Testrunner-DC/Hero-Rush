// The existing 5177 preview serves every suite. No package install or second UI server.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const full = args[0] === "--full";
if (full) args.shift();
const suites = ["battle_overlays", "move_restrictions", "wide_battle", "zone_actions", "mobile_battle", "lobby"];
if (full) suites.push("battle_motion", "battle_feedback", "season_catalog", "preview_battle", "training_decks", "practice_opponent");

for (const name of suites) {
  console.log("Running", name);
  const path = fileURLToPath(new URL("./smoke_" + name + ".mjs", import.meta.url));
  const result = spawnSync(process.execPath, [path, ...args], { stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
console.log("Passed", suites.length, "browser suites");
