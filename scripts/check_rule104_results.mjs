// Run after the core and decision suites with Vitest's JSON reporter.
// This checks executed outcomes. Missing, skipped, and failed cases all fail.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { effectRegistrySnapshotV2 } from "@hero-rush/game-core";
const read = path => JSON.parse(readFileSync(path, "utf8"));
const [core, decisions, pairs, ...logs] = process.argv.slice(2);
const tests = new Map();
for (const path of [core, decisions]) {
  const report = read(path);
  assert.ok(report.success && report.numTotalTests === report.numPassedTests, path);
  for (const suite of report.testResults) {
    const name = suite.name.split(/[\\/]/).at(-1);
    assert.equal(suite.status, "passed", name);
    tests.set(name, suite.assertionResults.map(test => {
      assert.equal(test.status, "passed", test.fullName);
      return test.title;
    }));
  }
}
const evidence = read("docs/rules/v2-coverage.json");
assert.equal(evidence.rulesetVersion, "1.04");
for (const ref of evidence.requiredRuleRefs) {
  const items = evidence.evidence.filter(item => item.ruleRef === ref);
  assert.ok(items.length, ref);
  for (const row of items) {
    assert.ok(tests.get(row.testFile.split("/").at(-1))?.some(t => t.includes(row.testTitle)), row.testTitle);
  }
}
const registry = effectRegistrySnapshotV2();
function identifiers(file, suffix, pair = false) {
  return new Set(tests.get(file + ".test.ts").filter(t => t.includes(suffix)).map(t => {
    const parts = t.split("'");
    if (!pair) return parts[1];
    // Vitest shortens long interpolated labels. Ambiguity must fail the audit.
    const candidates = registry.filter(d => d.cardNo === parts[1] && (parts[3].endsWith("…")
      ? d.effectId.startsWith(parts[3].slice(0,-1)) : d.effectId === parts[3]));
    assert.equal(candidates.length,1,t);
    return candidates[0].identity;
  }));
}
const covered = identifiers("covered-identity-adversarial","盖放后无角色移动");
const characters = identifiers("continuous-registry-adversarial","preserves printed abilities");
const impacts = identifiers("effect-registry-adversarial","scores only for the attacker");
const registered = identifiers("effect-registry-adversarial","rejects invalid access",true);
const targeted = identifiers("registry_decisions","accepts projected answers",true);
const identities = entries => new Set(entries.map(d => d.cardNo+":"+d.effectId));
assert.deepEqual(registered,identities(registry));
assert.deepEqual(targeted,identities(registry.filter(d => d.requiresTargeting)));
const prints = read("public/cards.json").cards;
// No current example for these clauses. Flag new wording for a dedicated
// scenario before counting it as covered by the ordinary zone/win tests.
for (const card of prints) {
  assert.doesNotMatch(card.effect ?? "", /指示物/, card.id + " requires a 301.5 scenario");
  assert.doesNotMatch(card.effect ?? "", /胜利|赢得|获胜|输掉|游戏结束/, card.id + " review 103.1.c");
}
const roles = prints.filter(c => c.card_type === 1);
assert.deepEqual(covered,new Set(roles.map(c => c.id)));
assert.deepEqual(characters,new Set(roles.map(c => c.card_no)));
assert.deepEqual(impacts,new Set(prints.filter(c => c.card_type === 2).map(c => c.id)));
const battle = read(pairs);
assert.equal(battle.allBattles,true);
assert.equal(battle.pairs,characters.size ** 2);
assert.equal(battle.passed+battle.invalidated+battle.noAttack,battle.pairs);
const reprints = read("packages/game-core/src/v2/cards/reprints.json");
const seen = new Set(), hands = new Set(), runs = new Set();
assert.equal(logs.length,8,"Expected four shards for each of seeds 0 and 7");
let games=0, commands=0;
for (const path of logs) {
  const log = readFileSync(path,"utf8");
  assert.match(log,/failures: 0\b/);
  const row = JSON.parse(log.split(/\r?\n/).find(line => line.startsWith("Coverage ")).slice(9));
  assert.match(row.shard,/^[0-3]\/4$/);
  const file = path.match(/adversary-(0|7)-([0-3])\.log$/);
  assert.ok(file,path);
  assert.equal(row.shard,file[2]+"/4",path);
  const key = file[1] + "/" + row.shard;
  assert.ok(!runs.has(key),key);
  runs.add(key);
  assert.equal(row.games * 4, row.expectedGames);
  games+=row.games;
  commands+=row.commands;
  for (const id of row.hands) hands.add(id);
  for (const pair of row.effects) {
    const [card, effect] = pair.split("/");
    const id = (reprints[card] ?? card) + ":" + effect;
    if (registered.has(id)) seen.add(id);
  }
}
assert.deepEqual(hands, characters);
const directed = new Map();
for (const [suite,titles] of tests) {
  if (!suite.startsWith("audit122-")) continue;
  for (const title of titles) {
    for (const id of title.match(/[A-Z]{2}\d{2}-\d{3}:[a-z0-9-]+/g) ?? []) {
      if (!directed.has(id)) directed.set(id,[]);
      directed.get(id).push({suite,title});
    }
  }
}
for (const id of registered) assert.ok(seen.has(id) || directed.has(id),id);
const totals = { roles:characters.size, covered:covered.size, impacts:impacts.size, effects:registered.size,
  targeted:targeted.size, games, commands, direct:seen.size, scenarioOnly:registered.size-seen.size, battle };
const byPrint = prints.map(c => {
  const base = reprints[c.card_no] ?? c.card_no;
  const effects = registry.filter(d => d.cardNo === base).map(d => ({
    id:d.effectId, rules:d.ruleRefs, registered:registered.has(d.identity),
    targeted:targeted.has(d.identity), direct:seen.has(d.identity), scenarios:directed.get(d.identity) ?? [],
  }));
  return { print:c.id, base, covered:covered.has(c.id), passiveCheck:characters.has(c.card_no),
    impact:impacts.has(c.id), reachedHand:hands.has(c.card_no), effects };
});
writeFileSync(".tmp/rule104-results.json", JSON.stringify({totals,byPrint},null,2)+"\n");
console.log(totals);
