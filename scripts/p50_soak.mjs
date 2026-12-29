// Persistent loopback socket and repeated complete ranked matches. One bounded status file.
import { drill } from "./p50_ranked_drill.mjs";
import { writeFileSync, renameSync, mkdirSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { createGameServer } from "../server/dist/index.js";
import { InMemoryMatchStoreV2 } from "../server/dist/store/matchStoreV2.js";
import { OperationalTelemetryV2 } from "../server/dist/operations/telemetryV2.js";
import { PROTOCOL_VERSION_V2 as protocolVersion } from "@hero-rush/protocol";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import assert from "node:assert/strict";
import WebSocket from "ws";

const hours = Number(process.argv[2] ?? 6);
assert(Number.isInteger(hours) && hours >= 6 && hours <= 24);
mkdirSync(".tmp",{ recursive:true });
const path = ".tmp/p50-soak-" + process.pid + ".json";
const start = performance.now();
const status = { state:"starting",pid:process.pid,started:new Date().toISOString(),hours,
  rounds:0,commands:0,recoveries:0,peakRSS:0,maxP95:0,pending:0,pongs:0,maxGapMs:0 };
function publish() {
  status.peakRSS = Math.max(status.peakRSS,process.memoryUsage().rss);
  status.updated = new Date().toISOString();
  status.elapsedSeconds = Math.floor((performance.now()-start)/1000);
  writeFileSync(path + ".next",JSON.stringify(status,null,2));
  renameSync(path + ".next",path);
}
publish();
let socket, server, timer;
try {
  server = await createGameServer({port:0,host:"127.0.0.1",enableBattleV2:true,
    telemetry:new OperationalTelemetryV2(()=>{}), storeV2:new InMemoryMatchStoreV2(),
    identityVerifier:{async verify(){return {userId:"guest:p50",authenticated:false};}},
    resumeTokenSecret:randomBytes(32).toString("hex")});
  socket = new WebSocket("ws://127.0.0.1:"+server.port);
  await once(socket,"open");
  let last = performance.now();
  socket.on("message",raw=>{
    const msg = JSON.parse(raw.toString());
    if(msg.type==="PONG_V2") {
      const now = performance.now();
      status.maxGapMs = Math.max(status.maxGapMs,now-last);
      last = now;
      status.pongs++;
    }
  });
  const ping = ()=>socket.send(JSON.stringify({type:"PING_V2",protocolVersion,timestamp:Date.now()}));
  ping();
  timer = setInterval(ping,10000);
  status.state="running";
  publish();
  while (performance.now()-start < hours*3600000) {
    const sample = await drill("play",80);
    status.rounds++;
    status.commands += sample.steps;
    status.recoveries += sample.recoveries.length;
    status.maxP95 = Math.max(status.maxP95,sample.p95);
    status.pending += sample.pending;
    status.latest = sample;
    assert(status.pongs && performance.now()-last < 30000 && status.maxGapMs < 30000,"heartbeat gap");
    assert.equal(sample.pending,0);
    assert.deepEqual(sample.alarms,[]);
    publish();
    await delay(3000);
  }
  status.state="passed";
} catch (error) {
  status.state="failed";
  status.error=String(error.message).slice(0,200);
  process.exitCode=1;
} finally {
  clearInterval(timer);
  socket?.terminate();
  await server?.close();
  publish();
}
