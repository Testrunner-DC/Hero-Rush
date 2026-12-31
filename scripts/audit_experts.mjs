// Run after verify:batch. Keep each run's evidence separate.
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, openSync, closeSync, readFileSync, writeFileSync } from "node:fs";
import { effectRegistrySnapshotV2 } from "@hero-rush/game-core";
import assert from "node:assert/strict";
mkdirSync(".tmp", {recursive:true});
const dir = mkdtempSync(".tmp/experts-");
console.log(dir);
async function run(name, ...args) {
  const fd = openSync(dir + "/" + name + ".log", "wx");
  const child = spawn(process.execPath, args, {stdio:["ignore", fd, name.startsWith("pairs-") ? "inherit" : fd]});
  closeSync(fd);
  const code = await new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("close", resolve);
  });
  console.log(name, code);
  if (code !== 0) process.exitCode = 1;
}
const suite = (name,...paths) => run(name,"node_modules/vitest/vitest.mjs","run", ...paths,
  "--maxWorkers=4","--reporter=json","--outputFile="+dir+"/"+name+".json");
const logs = [];
const pair = runPairs();
const suites = [suite("audit104","packages/game-core"),
  suite("answer","scripts/registry_decisions.test.ts","server/test/deck-validation-v2.test.ts")];
// Every ordered combination of three opponent levels, 16 x 16 decks per seed.
async function shard(seed) {
  for (let i = 0; i < 4; i++) {
    const name = "adversary-"+seed+"-"+i;
    const path = dir+"/"+name+".log";
    await run(name,"--experimental-strip-types","scripts/practice_soak.mjs","1",String(seed),"--catalog","--challenge","--shard="+i+"/4");
    logs.push({seed, i, path});
  }
}
await Promise.all([...suites,pair,...Array.from({length:9}, (_, seed) => shard(seed))]);
await run("targeted","scripts/check_adversarial_122.mjs",dir+"/audit104.json");
await run("baseline","scripts/check_rule104_results.mjs",dir+"/audit104.json",dir+"/answer.json",
  dir+"/all-battles.log", ...logs.filter(row => [0,7].includes(row.seed)).map(row => row.path));
if (!process.exitCode) {
  const reprints = JSON.parse(readFileSync("packages/game-core/src/v2/cards/reprints.json","utf8"));
  const ids = new Set(effectRegistrySnapshotV2().map(d => d.identity));
  const seen = new Set();
  const totals = {games:0,commands:0,activations:0,resolves:0,targets:0,presentations:0};
  for (const {path,i} of logs) {
    const row = JSON.parse(readFileSync(path,"utf8").split(/\r?\n/).find(line=>line.startsWith("Coverage ")).slice(9));
    assert.equal(row.shard,i+"/4");
    assert.equal(row.games*4,row.expectedGames);
    for (const key of Object.keys(totals)) totals[key] += row[key];
    for (const pair of row.effects) {
      const [no,effect] = pair.split("/");
      const id = (reprints[no] ?? no)+":"+effect;
      if (ids.has(id)) seen.add(id);
    }
  }
  const scenarioOnly = [...ids].filter(id => !seen.has(id));
  console.log({...totals, direct:seen.size, scenarioOnly:scenarioOnly.length});
  writeFileSync(dir+"/coverage.json", JSON.stringify({totals, direct:[...seen].sort(), scenarioOnly},null,2));
}
await run("triggers","scripts/judgeTriggerProbe.mjs");
await suite("experts","--config","scripts/vitest.experts.config.mjs");

async function runPairs() {
  const count = 8;
  await Promise.all(Array.from({length:count}, (_, i) =>
    run("pairs-"+i,"--experimental-strip-types","scripts/audit_effect_pairs.mjs","--all-battles","--follow-decisions","--shard="+i+"/"+count)));
  const rows = Array.from({length:count}, (_, i) => JSON.parse(readFileSync(dir+"/pairs-"+i+".log","utf8")));
  const expected = new Set(JSON.parse(readFileSync("public/cards.json","utf8")).cards.filter(c=>c.card_type===1).map(c=>c.card_no));
  const all = rows.flatMap(row => row.attackerNos);
  assert.equal(all.length, expected.size);
  assert.deepEqual(new Set(all), expected);
  const total = {allBattles:true, engine:rows[0].engine, characters:expected.size};
  const followups = {kinds:{}, maxDepth:0};
  const sum = (out, row, keys) => {
    for (const key of keys) out[key] = (out[key] ?? 0) + row[key];
  };
  for (const [i,row] of rows.entries()) {
    assert.equal(row.shard, i+"/"+count);
    assert.equal(row.engine, total.engine);
    assert.equal(row.characters, expected.size);
    assert.equal(row.pairs, row.attackerNos.length * expected.size);
    assert.equal(row.allBattles, true);
    sum(total,row,["pairs","passed","noAttack","invalidated","modified","ties","decisions"]);
    const f = row.followups;
    sum(followups,f,["started","answers","rejected","completed","failed"]);
    sum(followups.kinds,f.kinds,Object.keys(f.kinds));
    followups.maxDepth = Math.max(followups.maxDepth,f.maxDepth);
  }
  assert.equal(followups.started, total.decisions);
  assert.equal(followups.answers, followups.rejected);
  assert.equal(followups.completed, followups.started + (followups.kinds.OPTIONAL_EFFECT ?? 0));
  assert.equal(followups.failed, 0);
  writeFileSync(dir+"/all-battles.log", JSON.stringify({...total,followups}));
  console.log(total,followups);
}
