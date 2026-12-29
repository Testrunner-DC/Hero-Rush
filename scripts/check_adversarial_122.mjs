// Consumes executed Vitest assertions, including parameterised and multi-effect cases.
import { readFileSync } from "node:fs";
import { strict as assert } from "node:assert";
const baseline = readFileSync(new URL("../docs/rules/adversarial-baseline.md", import.meta.url), "utf8");
const expected = [...baseline.matchAll(/^- ([A-Z]{2}\d{2}-\d{3})\s+(\S+)/gm)]
  .flatMap(([, card, ids]) => ids.split("、").map(id => card + ":" + id));
assert.equal(expected.length, 122, "The original audit list must contain 122 entries");
assert.equal(new Set(expected).size, 122, "Duplicate effect in audit list");
const [reportPath = ".tmp/audit122.json", ...shards] = process.argv.slice(2).filter(arg => arg !== "--list");
const report = JSON.parse(readFileSync(reportPath, "utf8"));
assert.equal(report.success, true, "Vitest reported a failure");
const seen = new Map();
let cases = 0;
for (const suite of report.testResults) {
  const file = suite.name.split(/[\\/]/).pop();
  if (!/^audit122-.*\.test\.ts$/.test(file)) continue;
  for (const test of suite.assertionResults) {
    assert.equal(test.status, "passed", test.fullName);
    const keys = test.fullName.match(/[A-Z]{2}\d{2}-\d{3}:[a-z0-9-]+/g);
    assert.ok(keys?.length, "Missing effect ID in " + test.fullName);
    for (const key of keys) {
      if (!seen.has(key)) seen.set(key, []);
      seen.get(key).push({ file, test: test.fullName });
    }
    cases++;
  }
}
assert.deepEqual(expected.filter(key => !seen.has(key)), [], "Missing targeted regressions");
if (shards.length) {
  const load = path => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
  const observed = Object.keys(load("../contracts/observed-atoms.v1.json"));
  const reprints = load("../packages/game-core/src/v2/cards/reprints.json");
  const natural = new Set();
  const shardIds = new Set();
  let games = 0;
  for (const path of shards) {
    const log = readFileSync(path, "utf8");
    const line = log.split(/\r?\n/).find(value => value.startsWith("Coverage "));
    assert.ok(line && /failures: 0\b/.test(log), "Incomplete or failed run " + path);
    const data = JSON.parse(line.slice(9));
    shardIds.add(data.shard);
    games += data.games;
    for (const pair of data.effects) {
      const [card, effect] = pair.split("/");
      natural.add((reprints[card] ?? card) + ":" + effect);
    }
  }
  assert.deepEqual(shardIds, new Set(["0/4", "1/4", "2/4", "3/4"]));
  assert.equal(games, 256);
  const missing = observed.filter(key => !natural.has(key));
  assert.deepEqual(missing.filter(key => !seen.has(key)), [], "No direct presentation or targeted case");
  console.log(`Registry union: ${observed.length - missing.length} direct + ${missing.length} by scenario = ${observed.length}`);
}
if (process.argv.includes("--list")) {
  for (const key of expected) console.log(key, JSON.stringify(seen.get(key)));
}
console.log(`Targeted audit passed: ${expected.length}/122 effects, ${cases} cases including ${seen.size - expected.length} additional effects`);
