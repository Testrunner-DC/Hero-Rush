import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";

mkdirSync(".tmp",{recursive:true});
const dir=mkdtempSync(".tmp/choices-");
console.log(dir);
const queue=[3,4,5,6,7,8,0,1,2,9,10,11,12];
async function worker(){
  while(queue.length){
    const i=queue.shift();
    const child=spawn(process.execPath,["node_modules/vitest/vitest.mjs","run","--config","scripts/vitest.choices.config.mjs"],{
      env:{...process.env,HRA_CHOICE_DIR:dir,HRA_CHOICE_SHARD:String(i)},stdio:"inherit"
    });
    const code=await new Promise((resolve,reject)=>{
      child.once("error",reject);
      child.once("close",resolve);
    });
    if(code!==0) process.exitCode=1;
  }
}
await Promise.all(Array.from({length:7},worker));
const effects=new Set();
const totals={};
let expected;
for(let i=0;i<13;i++){
  const row=JSON.parse(readFileSync(dir+"/"+i+".json","utf8"));
  expected??=row.expected;
  assert.equal(row.expected,expected);
  for(const id of row.checkedIds) effects.add(id);
  for(const [key,value] of Object.entries(row.totals)){
    totals[key]=key==="maxMenu"?Math.max(totals[key]??0,value):(totals[key]??0)+value;
  }
}
console.log({...totals,effects:effects.size});
assert.equal(effects.size,expected);
assert.equal(totals.proposals,totals.accepted+totals.invalid+totals.predicateOnly);
assert.equal(totals.uiMismatch,0);
if(!process.exitCode) writeFileSync(dir+"/summary.json",JSON.stringify({...totals,effects:effects.size},null,2));
