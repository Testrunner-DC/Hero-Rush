import { spawn } from "node:child_process";
import { readFileSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import { effectRegistrySnapshotV2 } from "@hero-rush/game-core";
import { pairDecks } from "./joint_decks.mjs";
const cards = JSON.parse(readFileSync("public/cards.json","utf8")).cards;
const aliases = JSON.parse(readFileSync("packages/game-core/src/v2/cards/reprints.json","utf8"));
const ids = new Set(effectRegistrySnapshotV2().map(d=>d.identity));
const {teams,totalPairs} = pairDecks(cards);
mkdirSync(".tmp",{recursive:true});
const dir = mkdtempSync(".tmp/joint-");
const rounds=4, workers=9;
const games = new Set(), seen = new Set(), together = new Set(), opposed = new Set();
let commands=0;
console.log({dir,teams:teams.length,totalPairs,rounds});
await Promise.all(Array.from({length:workers}, async (_,i)=>{
  const shard=i+"/"+workers;
  const child=spawn(process.execPath,["--experimental-strip-types","scripts/practice_soak.mjs",String(rounds),"0","--challenge","--joint","--shard="+shard],{stdio:["ignore","pipe","inherit"]});
  let text="";
  child.stdout.setEncoding("utf8");
  child.stdout.on("data",s=>text+=s);
  const code = await new Promise((resolve,reject)=>{child.once("error",reject);child.once("close",resolve)});
  writeFileSync(dir+"/"+i+".log",text);
  if (code!==0) { process.exitCode=1; return; }
  const data = JSON.parse(text.split(/\r?\n/).find(l=>l.startsWith("Joint ")).slice(6));
  assert.equal(data.shard,shard);
  assert.equal(data.games,data.gamePairs.length);
  commands+=data.commands;
  for (const [round,index,...sides] of data.gamePairs) {
    assert.ok(round>=0 && round<rounds && index>=0 && index<teams.length);
    games.add(round+"/"+index);
    const [a,b]=sides.map(items=>new Set(items.map(item=>{
      const [no,key]=item.split("/");
      return (aliases[no]??no)+":"+key;
    }).filter(id=>ids.has(id))));
    for (const side of [a,b]) for (const id of side) {
      seen.add(id);
      for(const other of side) if (other>id) together.add(id+"/"+other);
    }
    for(const id of a) for(const other of b) opposed.add([id,other].sort().join("/"));
  }
  console.log(shard,data.games);
}));
assert.equal(games.size,teams.length*rounds);
const result={games:games.size,commands,totalPairs,direct:seen.size,together:together.size,opposed:opposed.size};
console.log(result);
writeFileSync(dir+"/summary.json",JSON.stringify({...result,observed:[...seen].sort(),missing:[...ids].filter(id=>!seen.has(id))},null,2));
