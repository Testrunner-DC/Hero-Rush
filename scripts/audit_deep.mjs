// Aggregate this invocation only. Never borrow a green shard from a previous build.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { ENGINE_VERSION_V2, effectRegistrySnapshotV2 } from "@hero-rush/game-core";

mkdirSync(".tmp",{recursive:true});
const root = ".tmp/deep-";
const dir = mkdtempSync(root);
const sources = {};
const evidence = process.argv.slice(2);
const steps = ["experts","attachment_matrix","joint","themes","choices"];
if (evidence.length) assert.equal(evidence.length,4,"Expected experts, joint, themes and choices evidence directories");
for (const name of steps) {
  if (process.argv.length === 2) {
    const child = spawn(process.execPath,["scripts/audit_"+name+".mjs"],{stdio:["ignore","pipe","inherit"]});
    let out="";
    child.stdout.setEncoding("utf8");
    child.stdout.on("data",s=>{out+=s; process.stdout.write(s);});
    const code = await new Promise((resolve,reject)=>{child.once("error",reject);child.once("close",resolve)});
    assert.equal(code,0,name+" failed");
    if (name==="attachment_matrix") {
      const matrix=JSON.parse(out);
      assert.equal(matrix.engine,ENGINE_VERSION_V2);
      assert.equal(matrix.failures,0);
      writeFileSync(dir+"/attachment.json",out);
      continue;
    }
    sources[name]=out.match(/\.tmp[\\/][\w-]+/)?.[0];
  } else if (name!=="attachment_matrix") {
    sources[name]=evidence.shift();
  }
}
const read=(name,file="summary.json")=>{
  const path=sources[name]?.replaceAll("\\","/");
  assert.ok(path?.startsWith(".tmp/"+name+"-") && /^\.tmp\/[\w-]+$/.test(path));
  return JSON.parse(readFileSync(path+"/"+file,"utf8"));
};
const expert=read("experts","coverage.json"), joint=read("joint"), themes=read("themes"), choices=read("choices");
const battles=read("experts","all-battles.log");
assert.equal(battles.engine,ENGINE_VERSION_V2);
assert.equal(battles.followups.failed,0);
assert.equal(read("experts","experts.json").success,true);
assert.equal(choices.uiMismatch,0);
const seen=new Set([...expert.direct,...joint.observed,...themes.observed]);
const registry=effectRegistrySnapshotV2();
const missing=registry.map(item=>item.identity).filter(id=>!seen.has(id));
const totals={engine:ENGINE_VERSION_V2,dir,sources,mode:process.argv.length===2?"full":"aggregate-only",
  games:expert.totals.games+joint.games+themes.games,commands:expert.totals.commands+joint.commands+themes.commands,
  registered:registry.length,presented:registry.length-missing.length,missing};
writeFileSync(dir+"/coverage.json",JSON.stringify(totals,null,2));
console.log(totals);
assert.deepEqual(missing,[],"Some registered effects were not presented in complete games");
