import { spawn } from "node:child_process";
import { readFileSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import { effectRegistrySnapshotV2 } from "@hero-rush/game-core";
import { themeDecks } from "./theme_decks.mjs";
const aliases = JSON.parse(readFileSync("packages/game-core/src/v2/cards/reprints.json","utf8"));
const teams = themeDecks(JSON.parse(readFileSync("public/cards.json","utf8")).cards);
const ids = new Set(effectRegistrySnapshotV2().map(d=>d.identity));
const seen=new Set();
mkdirSync(".tmp",{recursive:true});
const dir=mkdtempSync(".tmp/themes-");
console.log(dir);
const workers=6, rounds=9;
let games=0,commands=0;
const exits={};
await Promise.all(Array.from({length:workers}, async (_,i)=>{
  const shard=i+"/"+workers;
  const child=spawn(process.execPath,["--experimental-strip-types","scripts/practice_soak.mjs",String(rounds),"0","--themes","--shard="+shard],{stdio:["ignore","pipe","inherit"]});
  let text="";
  child.stdout.setEncoding("utf8");
  child.stdout.on("data",s=>text+=s);
  const code = await new Promise((resolve,reject)=>{child.once("error",reject);child.once("close",resolve)});
  writeFileSync(dir+"/"+i+".log",text);
  if(code!==0) { process.exitCode=1; return; }
  const data=JSON.parse(text.split(/\r?\n/).find(l=>l.startsWith("Coverage ")).slice(9));
  assert.equal(data.shard,shard);
  assert.equal(data.games,Math.ceil((rounds*teams.length**2-i)/workers));
  commands+=data.commands;
  games+=data.games;
  for (const [id,n] of Object.entries(data.repeats)) exits[id]=(exits[id]??0)+n;
  for(const item of data.effects){
    const [no,key]=item.split("/");
    const id=(aliases[no]??no)+":"+key;
    if(ids.has(id)) seen.add(id);
  }
}));
assert.equal(games,rounds*teams.length**2);
console.log({games,commands,observed:seen.size,exits});
writeFileSync(dir+"/summary.json",JSON.stringify({games,commands,exits,observed:[...seen].sort()},null,2));
