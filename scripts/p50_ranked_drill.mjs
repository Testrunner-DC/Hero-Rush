import { pathToFileURL } from "node:url";
// Loopback only: never load .env or an external identity/store.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import WebSocket from "ws";
import { PROTOCOL_VERSION_V2 as protocolVersion, ServerMessageV2Schema } from "@hero-rush/protocol";
import { createGameServer } from "../server/dist/index.js";
import { loadCardCatalog } from "../server/dist/catalog.js";
import { choosePracticeCommand } from "../server/dist/game/practiceOpponentV2.js";
import { InMemoryMatchStoreV2 } from "../server/dist/store/matchStoreV2.js";
import { OperationalTelemetryV2 } from "../server/dist/operations/telemetryV2.js";
import { processMatchOutboxV2 } from "../server/dist/facts/processMatchOutboxV2.js";

for (const key of ["SUPABASE_URL","VITE_SUPABASE_URL","SUPABASE_SERVICE_ROLE_KEY"]) delete process.env[key];
const catalog = await loadCardCatalog();
const decks = ["SD01","SD02"].map(series => ({
  deck: JSON.parse(readFileSync(new URL("../public/precon_" + series.toLowerCase() + ".json", import.meta.url))).cards,
  rushDeck: Array(9).fill(catalog.cards.find(c => c.card_type === 2 && c.card_no.startsWith(series)).id),
}));

async function client(port, seat) {
  const socket = new WebSocket("ws://127.0.0.1:" + port);
  const stream = [];
  let wake;
  const recent = [];
  socket.on("close", code => { recent.push(["closed",code]); wake?.(); });
  socket.on("message", raw => {
    const msg = ServerMessageV2Schema.parse(JSON.parse(raw.toString()));
    recent.push([msg.type, msg.revision, msg.code]);
    if (recent.length > 5) recent.shift();
    stream.push(msg);
    wake?.();
  });
  await once(socket, "open");
  const send = msg => socket.send(JSON.stringify({ protocolVersion, ...msg }));
  async function next(type) {
    const until = Date.now() + 5000;
    while (Date.now() < until) {
      while (stream.length) {
        const msg = stream.shift();
        if (msg.type === type) return msg;
        if (["ERROR_V2","COMMAND_REJECTED_V2"].includes(msg.type)) throw Error(type + ": " + msg.code);
      }
      if (socket.readyState === WebSocket.CLOSED) break;
      await new Promise(resolve => {
        const timer = setTimeout(resolve, Math.max(1, until - Date.now()));
        wake = () => { clearTimeout(timer); resolve(); };
      });
      wake = undefined;
    }
    throw Error("timeout waiting for " + type + " seat " + seat + " " + JSON.stringify(recent));
  }
  send({ type:"HELLO_V2", accessToken:"p50-seat-" + seat });
  await next("READY_V2");
  return { send, next, socket };
}
export async function drill(kind = "play", jitter = 0) {
  const storeV2 = new InMemoryMatchStoreV2();
  const alarms = [];
  const telemetry = new OperationalTelemetryV2(line => {
    const { event, level } = JSON.parse(line);
    if (level === "error" || level === "warn") alarms.push(event);
  });
  const options = { port:0, host:"127.0.0.1", storeV2, telemetry, catalog, enableBattleV2:true,
    resumeTokenSecret:randomBytes(32).toString("hex"), disconnectGraceMs:15000,
    identityVerifier:{ async verify(token) {
      assert(["p50-seat-0","p50-seat-1"].includes(token));
      return {userId:token, authenticated:true};
    } } };
  let server = await createGameServer(options);
  let pair = [];
  const both = type => Promise.all(pair.map(p => p.next(type)));
  const restart = async () => {
    await server.close();
    server = await createGameServer(options);
  };
  const board = async () => {
    const res = await fetch("http://127.0.0.1:" + server.port + "/api/ranked",
      { headers:{ Authorization:"Bearer p50-seat-0" }, redirect:"error" });
    assert.equal(res.status,200);
    return res.json();
  };
  const latencies = [], recoveries = [];
  try {
    for (const seat of [0,1]) {
      pair.push(await client(server.port, seat));
      pair[seat].send({ type:"QUEUE_JOIN_V2", mode:"ranked", requestId:"join-"+seat,
        deckSelection:decks[seat] });
      if (!seat) await pair[0].next("QUEUE_STATUS_V2");
    }
    let frames = await both("MATCH_FOUND_V2");
    const { matchId } = frames[0];
    let steps = 0;
    if (kind === "retry") {
      const persist = storeV2.finalizeMatch.bind(storeV2);
      const receipts = [];
      storeV2.finalizeMatch = async record => {
        const result = await persist(record);
        receipts.push(result);
        if (receipts.length === 1) throw Error("lost terminal receipt");
        return result;
      };
      pair[0].send({type:"SURRENDER_V2", requestId:"lost", matchId});
      await both("MATCH_ENDED_V2");
      assert.deepEqual(receipts, ["stored","duplicate"]);
      assert(alarms.includes("match.finalization_persistence_failed"));
    } else {
      if (kind === "failure") storeV2.appendEvent = async () => { throw Error("simulated write failure"); };
      while (steps < 800) {
        const seat = frames.findIndex(m => m.state.availableActions.length);
        assert(seat >= 0, "no command at step " + steps);
        const command = choosePracticeCommand(frames[seat].state, "advanced");
        assert(command, "no legal command");
        const id = "cmd-" + ++steps;
        const message = { type:"GAME_COMMAND_V2", requestId:id, commandId:id, matchId,
          expectedRevision:frames[seat].revision ?? 0, command };
        // Respect the server's 80 messages per connection per 10s; exclude thinking time.
        if (kind === "play") await delay(135);
        const start = performance.now();
        if (jitter) await delay(1 + (steps * 13) % jitter);
        pair[seat].send(message);
        if (kind === "failure") {
          assert.equal((await pair[1-seat].next("ERROR_V2")).code, "PERSISTENCE_FAILED");
          assert(alarms.includes("match.command_persistence_failed") && alarms.includes("match.frozen"));
          assert.equal(storeV2.events.get(matchId)?.length ?? 0, 0);
          return {kind, alarms};
        }
        try { frames = await both("STATE_UPDATED_V2"); }
        catch (error) {
          console.error({steps, seat, type:command.type, alarms, writes:storeV2.events.get(matchId)?.length,
            limited:telemetry.snapshot().counters["websocket.rate_limited"]});
          throw error;
        }
        latencies.push(performance.now() - start);
        assert.equal(frames[0].stateHash, frames[1].stateHash);
        for (const [i, frame] of frames.entries()) {
          assert.equal(frame.state.players[1-i].hand.length,0);
          assert.equal(frame.state.players[1-i].baseCovered.length,0);
        }
        if (storeV2.finished.has(matchId)) break;
        if (steps === 5 || steps === 13) {
          const begin = performance.now();
          const seats = steps === 5 ? [seat] : [0,1];
          if (steps === 13) await restart();
          else {
            const closed = once(pair[seat].socket,"close");
            pair[seat].socket.terminate();
            await closed;
          }
          for (const i of seats) {
            pair[i] = await client(server.port, i);
            pair[i].send({type:"RESUME_MATCH_V2",requestId:"resume-"+steps+"-"+i,matchId,lastRevision:frames[i].revision});
            const restored = await pair[i].next("RESUME_OK_V2");
            assert.equal(restored.stateHash,frames[i].stateHash);
            frames[i] = restored;
          }
          pair[seat].send({...message,requestId:"retry-"+id});
          await pair[seat].next("COMMAND_ACCEPTED_V2");
          assert.equal(storeV2.events.get(matchId).length,steps);
          recoveries.push(performance.now()-begin);
        }
      }
      assert(storeV2.finished.has(matchId));
      const ends = await both("MATCH_ENDED_V2");
      assert.equal(ends[0].winner,ends[1].winner);
      assert.equal(ends[0].reason,"game_rule");
      assert.equal(recoveries.length,2);
    }
    assert.equal(storeV2.facts.size,1);
    assert.equal(storeV2.outbox.size,1);
    const result = await board();
    assert.equal(result.environment.matches,1);
    assert.deepEqual(result.leaders.map(r=>r.points),[1516,1484]);
    await restart();
    assert.deepEqual(await board(),result);
    latencies.sort((a,b)=>a-b);
    const state = storeV2.finished.get(matchId).finalState;
    assert(!telemetry.snapshot().counters["websocket.rate_limited"]);
    assert.equal((await storeV2.inspectOperationalState()).pendingOutbox,1);
    const delivered = [];
    const consume = event => { delivered.push(event.eventId); };
    assert.deepEqual(await processMatchOutboxV2(storeV2,async()=>{throw Error("synthetic outage");}),{processed:0,failed:1});
    await processMatchOutboxV2(storeV2,consume);
    await processMatchOutboxV2(storeV2,consume);
    assert.deepEqual(delivered,["match.finished.v2:"+matchId]);
    const {pendingOutbox:pending} = await storeV2.inspectOperationalState();
    assert.equal(pending,0);
    return {kind,steps, points:result.leaders.map(r=>r.points), timelines:state?.players.map(p=>p.timeline.length),
      recoveries, p95:latencies[Math.ceil(.95*steps)-1], alarms, outbox:storeV2.outbox.size,
      pending};
  } finally {
    for (const p of pair) p.socket.terminate();
    await server.close();
  }
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  for (const kind of ["failure","retry","play"]) console.log(JSON.stringify(await drill(kind,40)));
}
