// Run after building game-core: node scripts/audit_attachment_matrix.mjs [--workers=6]
// Synthetic layers before state-based actions. No claim that a printed action
// can attach every pair or that every combination is legal in a match.
import { readFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import {
  createGameV2, effectiveValueV2, effectiveKeywordsV2, ENGINE_VERSION_V2,
  instantiateDeckV2, isCardEffectSuppressedV2, cardControllerV2, RULESET_VERSION_V2,
} from "@hero-rush/game-core";

const {cards} = JSON.parse(readFileSync(new URL("../public/cards.json", import.meta.url)));
const pool = [...new Map(cards.filter(c => c.card_type === 1).map(c => [c.card_no, c])).values()];
const zones = ["vanguard", "flankLeft", "flankRight", "rear", "base"];
if (pool.length < 531) throw Error("Incomplete character catalog");
const arg = key => process.argv.find(v => v.startsWith("--" + key + "="))?.slice(key.length + 3);
const jobs = Number(arg("workers") ?? Math.min(6, availableParallelism()));
if (!Number.isInteger(jobs) || jobs < 1 || jobs > 12) throw Error("Expected --workers=1..12");
const pick = (key, values) => {
  const id = arg(key);
  if (!id) return values;
  const result = values.filter(item => (item.card_no ?? item) === id);
  if (!result.length) throw Error("Unknown " + key + ": " + id);
  return result;
};
const hosts = pick("host", pool), parts = pick("part", pool), locations = pick("zone", zones);
const threads = Math.min(jobs, hosts.length);
const numbers = () => ({positions:0, changedHosts:0, changedParts:0, hostSuppressed:0,
  partSuppressed:0, uniqueConflicts:0, restores:0, failures:0});
const limit = 12;
if (isMainThread) {
  const started = Date.now();
  const rows = await Promise.all(Array.from({length:threads}, (_, i) => new Promise((resolve, reject) => {
    const w = new Worker(new URL(import.meta.url), {workerData:i, argv:process.argv.slice(2)});
    w.once("message", resolve);
    w.once("error", reject);
    w.once("exit", code => { if (code) reject(Error("Worker exit " + code)); });
  })));
  const counts = numbers();
  for (const row of rows) for (const key in counts) counts[key] += row.counts[key];
  const expected = hosts.length * parts.length * locations.length;
  if (counts.positions !== expected || counts.restores + counts.failures < expected) throw Error("Incomplete audit");
  console.log(JSON.stringify({engine:ENGINE_VERSION_V2, rules:RULESET_VERSION_V2, threads,
    hosts:hosts.length, parts:parts.length, locations, ...counts,
    examples:rows.flatMap(r => r.examples).slice(0,limit), seconds:(Date.now()-started)/1000},null,2));
  if (counts.failures) process.exitCode = 1;
} else {
  parentPort.postMessage(scan());
}

function scan() {
  const deck = {name:"matrix",mainDeck:[...new Map(pool.filter(c=>c.attribute===1).map(c=>[c.name,c.id])).values()].slice(0,50),
    rushDeck:Array(9).fill(cards.find(c=>c.card_type===2).id)};
  const state = createGameV2({matchId:"attachment",seed:"matrix",openingOrder:"first",players:[deck,deck],cardDefinitions:cards});
  state.status = "playing";
  state.decision = null;
  state.flow = {kind:"ACTION",actor:0};
  const [own,other] = state.players;
  for (const player of state.players) player.deck.push(...player.hand.splice(0));
  const h = own.deck.pop(), a = other.deck.pop();
  const definitions = new Map(cards.map(c => [c.id,c]));
  const instances = (id, owner, list) => {
    const table = {};
    const ids = instantiateDeckV2(list.map(c=>c.id),owner,"main",table,definitions);
    return ids.map(k => ({...table[k],instanceId:id}));
  };
  const hostCards = instances(h,0,hosts), attachments = instances(a,1,parts);
  const counts = numbers(), examples = [];
  const relation = {[h]:[a]}, none = {};
  const muted = {...state, attachments:relation, usage:{...state.usage,suppressedCardIds:[h,a]}};
  const read = (s,id) => [effectiveValueV2(s,id,"level"),effectiveValueV2(s,id,"range"),
    effectiveValueV2(s,id,"power"),effectiveKeywordsV2(s,id).slice().sort().join()];
  const printed = c => [c.level,c.range,c.power,c.printedKeywords.slice().sort().join()];
  const suppressed = c => [c.level,c.range,c.power,c.printedKeywords.includes("unique") ? "unique" : ""];
  const same = (x,y) => x.every((v,i) => v === y[i]);
  const equal = (where,x,y) => {
    if (!same(x,y)) throw Error(where+" actual [" + x + "] expected [" + y + "]");
  };
  const valid = x => x.slice(0,3).every(v => Number.isSafeInteger(v) && v >= 0);
  for (let i=workerData;i<hostCards.length;i+=threads) {
    const host = state.cards[h] = hostCards[i];
    for (const zone of locations) {
      const slot = zone === "base" ? own.baseCards : own.field[zone];
      slot.push(h);
      const baseline = read(state,h);
      for (const part of attachments) {
        counts.positions++;
        state.cards[a] = part;
        state.attachments = relation;
        const mutePart = host.cardNo === "BP02-011" || host.cardNo === "BP02-044";
        const muteHost = !mutePart && part.cardNo === "SP01-067";
        if (host.name === part.name && (host.printedKeywords.includes("unique") || part.printedKeywords.includes("unique"))) counts.uniqueConflicts++;
        try {
          if (cardControllerV2(state,a)!==0 || isCardEffectSuppressedV2(state,h)!==muteHost
              || isCardEffectSuppressedV2(state,a)!==mutePart) throw Error("Incorrect control or suppression");
          if (muteHost) counts.hostSuppressed++;
          if (mutePart) counts.partSuppressed++;
          const live = read(state,h), linked = read(state,a);
          if (!valid(live) || !valid(linked)) throw Error("Invalid stat");
          if (!same(live,baseline)) counts.changedHosts++;
          if (!same(linked,printed(part))) counts.changedParts++;
          if (muteHost) equal("silenced host",live,suppressed(host));
          checkHost(host,part,zone,baseline,live,equal);
          equal("attached card",linked,mutePart ? suppressed(part) : selfAuto(host,part,zone,printed(part)));
          equal("mute both: host",read(muted,h),suppressed(host));
          equal("mute both: attachment",read(muted,a),suppressed(part));
          state.attachments = none;
          other.void.push(a);
          equal("restored host",read(state,h),baseline);
          equal("off-field attachment",read(state,a),printed(part));
          if (cardControllerV2(state,a)!==1) throw Error("Did not revert to owner");
          counts.restores++;
        } catch (err) {
          counts.failures++;
          if (examples.length<limit) examples.push({host:host.cardNo,part:part.cardNo,zone,error:err.message});
        } finally {
          state.attachments = none;
          other.void.length = 0;
        }
      }
      slot.pop();
    }
  }
  return {counts, examples};
}

// Independent printed values in this fixture: one host, no other characters,
// no hands or retreat; the attached card is NOT a character (301.25.k/o).
function selfAuto(host,part,zone,result) {
  const battle = zone !== "base";
  const no = part.cardNo;
  if (no==="BP01-006") result[2]+=5500;
  if (no==="BP02-056") result[0]=0;
  if (!battle && ["BP02-032","BP02-072"].includes(no)) result[0]+=2;
  if (!battle && ["SD03-004","LP01-040"].includes(no)) result[0]++;
  if (!battle && no==="BP01-110") result[0]=5;
  if (no==="SP01-040") result[0]=part.range;
  if (no==="BP02-078" || no==="BP02-090") {
    const n = no==="BP02-078" ? (battle ? 7 : 8) : [host,part].filter(c=>/毁灭机器人|毁灭博士/.test(c.name)).length;
    result[1]+=n;
    result[2]+=n*1000;
  }
  if (!battle) return result;
  if (no==="BP02-067") result[2]+=2000;
  if (no==="BP01-036" && host.attribute===2) result[2]+=1000;
  if (no==="PB01-004" && host.features.includes("银河护卫队")) {
    result[1]++;
    result[2]+=1000;
  }
  if (zone==="rear" && ["SD03-004","LP01-040"].includes(no)) result[1]+=2;
  if (zone==="rear" && no==="BP02-098") result[2]-=1500;
  if (zone==="vanguard" && no==="BP02-013") result[2]+=(host.features.includes("机械") ? 2 : 1)*1000;
  if (zone==="vanguard" && no==="BP01-071") result[2]+=1000;
  if (zone.startsWith("flank") && no==="BP01-071") result[1]+=2;
  return result;
}

// Check unambiguous direct grants independently of the engine. A fixed R/Lv
// grant can conflict with a second replacement (301.41.o/p); those specific
// orders require player decisions, not a guessed tie-break in this matrix.
function checkHost(host, part, zone, base, actual, equal) {
  const no = part.cardNo, battle = zone !== "base";
  const role = host.cardNo;
  // BP02-071 has Lv+1 and R+1 for the first attachment. This happens
  // before testing SP01-029's effective Lv4 requirement.
  const [baseLevel,baseRange,basePower] = base;
  const level = baseLevel + Number(role==="BP02-071");
  const extra = Number(role==="SP01-047") + Number(role==="BP02-090" && /毁灭机器人|毁灭博士/.test(part.name))
    + (role==="PB02-003" && battle ? selfAuto(host,part,zone,[part.level,part.range,part.power,""])[0] : 0);
  const range = baseRange + extra + Number(role==="BP02-071");
  const power = basePower + extra*1000 + (role==="SD05-016" && battle ? 2000 : 0)
    + (role==="BP02-013" && zone==="vanguard" && part.features.includes("机械") ? 1000 : 0);
  const expect = (index,value) => equal(["host level","host range","host power","host keywords"][index],[actual[index]],[value]);
  const r = by => expect(1,Math.max(0,range+by));
  const p = by => expect(2,Math.max(0,power+by));
  if (role==="BP02-011" || role==="BP02-044") {
    equal("silencing host",actual,[level,range,power+1000,base[3]]);
    return;
  }
  if (no==="SP01-067") return;
  {
    const loss = n => p(-n * (role==="SP01-052" && battle ? 2 : 1));
    switch (no) {
      case "SD01-002": case "LP01-002": p(2500); break;
      case "SD01-016": case "LP01-016": case "BP01-023": case "SP01-033":
      case "SP01-036": case "SD04-001": case "LP01-055": case "BP02-053": p(1000); break;
      case "BP02-082": p(2000); break;
      case "BP02-007": p(battle && host.name.includes("奥创") ? 1000 : 0); break;
      case "SP01-029": p(level===4 ? 3000 : 0); break;
      case "SP01-024": loss(host.features.includes("机械") ? 1000 : 0); break;
      case "SP01-053":
        if (!(role==="SP01-013" && zone==="rear" && level===6)) loss(host.features.includes("人类") ? host.range*1000 : 0);
        break;
    }
  }
  {
    switch (no) {
      case "SD01-002": case "LP01-002": r(2); break;
      case "SD01-010": case "LP01-010": case "SP01-033": case "BP02-053": r(1); break;
      case "SP01-007": r(host.features.includes("蛛网") ? 1 : 0); break;
      case "SP01-028": r(-1); break;
      case "SP01-037": r(battle ? 2 : 0); break;
    }
  }
  if (no==="SP01-007") expect(3,[...new Set([...base[3].split(",").filter(Boolean),"assault"])].sort().join());
  if (no==="BP02-030") expect(0,level+4);
  if (no==="BP02-053" && role!=="SP01-040") expect(0,level+1);
}
