// A physical, in-memory backup of a synthetic database; never accepts a database URL.
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

const { PGlite } = await import(pathToFileURL(resolve(process.argv[2] || ".tmp/replay-pglite/package/dist/index.js")).href);
const contract = JSON.parse(await readFile(new URL("../contracts/production-database.v2.json", import.meta.url)));
const root = new URL("../supabase/migrations/", import.meta.url);
const names = (await readdir(root)).filter(s => s.endsWith(".sql")).sort();
assert.deepEqual(names.slice(2),contract.migrationSequence);
const sha = value => createHash("sha256").update(value).digest("hex");
const migrations = {};
const tables = ["auth.users","users","decks","favorites","matches","match_players","match_events","match_snapshots",
  "social_links","social_presence","social_messages","tournaments","print_access",
  "match_command_results","match_facts_v2","match_outbox_v2","match_replay_holds_v2","platform_command_receipts_v1","platform_write_audit_v1"];
const id = n => "50000000-0000-4000-8000-" + String(n).padStart(12,"0");
async function fingerprint(db) {
  const result = {};
  await db.exec("BEGIN READ ONLY");
  try {
    for (const table of tables) {
      const { rows } = await db.query("SELECT to_jsonb(t)::text AS value FROM " + table + " t ORDER BY 1");
      assert(rows.length,table);
      result[table] = [rows.length, sha(JSON.stringify(rows))];
    }
    await db.exec("SET LOCAL ROLE service_role");
    const { rows:[{report}] } = await db.query("SELECT hero_rush_schema_preflight_v2() AS report");
    assert.equal(report.ready,true);
    for (const key of contract.tables) assert.equal(report.tables[key],true,key);
    for (const key of contract.routines) assert.equal((await db.query(
      "SELECT EXISTS(SELECT 1 FROM pg_proc WHERE proname=$1 AND pronamespace='public'::regnamespace) AS present",[key])).rows[0].present,true,key);
    return result;
  } finally { await db.exec("ROLLBACK"); }
}
async function seed(db) {
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
    CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY, email text, raw_user_meta_data jsonb);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS 'SELECT NULL::uuid';`);
  for (const name of names) {
    const sql = await readFile(new URL(name,root),"utf8");
    migrations[name] = sha(sql.replaceAll("\r\n","\n")).slice(0,12);
    await db.exec(sql);
  }
  await db.exec(`
    INSERT INTO auth.users VALUES ('${id(1)}','p50@example.invalid','{}');
    INSERT INTO auth.users VALUES ('${id(7)}','p50b@example.invalid','{}');
    INSERT INTO print_access VALUES ('${id(1)}',true);
    INSERT INTO social_presence VALUES ('${id(1)}',now());
    INSERT INTO social_links VALUES ('${id(1)}','${id(7)}','friends');
    INSERT INTO social_messages(sender,recipient,key,body) VALUES ('${id(1)}','${id(7)}','${id(8)}','synthetic');
    INSERT INTO tournaments(id,version,document) VALUES ('${id(9)}',1,'{"version":1,"tables":[]}');
    INSERT INTO decks(id,user_id,title) VALUES ('${id(2)}','${id(1)}','isolated');
    INSERT INTO favorites(user_id,deck_id) VALUES ('${id(1)}','${id(2)}');
    INSERT INTO platform_command_receipts_v1(actor_id,command_id,scope,kind,request,result)
      VALUES ('${id(1)}','${id(3)}','local','fixture','{}','{}');
    INSERT INTO platform_write_audit_v1(actor_id,command_id,scope,kind)
      VALUES ('${id(1)}','${id(3)}','local','fixture');`);
  for (const n of [4,5,6]) {
    const key = id(n);
    await db.exec(`
      INSERT INTO matches(id,mode,status,seed,ruleset_version,card_data_version,engine_version,setup,final_state,recovery_status,finished_at)
        VALUES ('${key}','ranked','${n===4?"playing":"finished"}','seed','1.04','fixture','local','{}','{}','active',
          ${n===4?"NULL":"now()-interval '10 days'"});
      INSERT INTO match_players(match_id,seat,guest_id,display_name,deck_snapshot)
        SELECT '${key}',s,'guest:'||s,'local','{}' FROM generate_series(0,1) s;
      INSERT INTO match_snapshots(match_id,seq,state) VALUES ('${key}',0,'{}');
      INSERT INTO match_events(match_id,seq,command_id,command) VALUES ('${key}',1,'step','{}');
      INSERT INTO match_command_results(match_id,seat,actor_guest_id,command_id,expected_revision,command,accepted,result_revision,state_hash)
        VALUES ('${key}',0,'guest:0','step',0,'{}',true,1,'fixture');`);
    if (n !== 4) await db.exec(`
      INSERT INTO match_facts_v2(match_id,schema_version,fact,finished_at)
        SELECT id,1,jsonb_build_object('matchId',id),finished_at FROM matches WHERE id='${key}';
      INSERT INTO match_outbox_v2(event_id,aggregate_id,topic,schema_version,payload)
        VALUES ('fixture:${n}','${key}','match.finished.v2',1,'{}');`);
  }
  await db.query("INSERT INTO match_replay_holds_v2(match_id,kind,reference) VALUES ($1,'fixture','protected')",[id(5)]);
}

const initial = new PGlite();
let snapshot, before;
try {
  await seed(initial);
  before = await fingerprint(initial);
  snapshot = await initial.dumpDataDir("gzip");
} finally { await initial.close(); }
const backup = sha(Buffer.from(await snapshot.arrayBuffer()));
const start = performance.now();
const restored = new PGlite({loadDataDir:snapshot});
try {
  assert.deepEqual(await fingerprint(restored),before);
  const restoreMs = Math.ceil(performance.now()-start);
  const report = await readFile(new URL("./p50_replay_capacity.sql",import.meta.url),"utf8");
  await restored.exec("BEGIN READ ONLY");
  const {rows:[capacity]} = await restored.query(report);
  await restored.exec("ROLLBACK");
  assert.equal(capacity.preview_count,1);
  assert.equal(capacity.open_holds,1);
  assert(Number(capacity.estimated_payload_bytes)>0);
  assert.equal(capacity.facts,2);
  const preview = (await restored.query("SELECT * FROM run_match_replay_retention_v2(false,50)")).rows;
  assert.deepEqual(preview.map(r=>r.match_id),[id(6)]);
  assert.deepEqual(await fingerprint(restored),before);
  // Simulate an operator receiving an alert if a late hold changes the candidate set.
  const alerts = [];
  await restored.exec("BEGIN");
  try {
    await restored.query("INSERT INTO match_replay_holds_v2(match_id,kind,reference) VALUES ($1,'bug','late')",[id(6)]);
    const changed = (await restored.query("SELECT * FROM run_match_replay_retention_v2(true,50)")).rows;
    if (JSON.stringify(changed) !== JSON.stringify(preview.map(row=>({...row,pruned:true})))) {
      alerts.push("retention.plan_changed");
    }
    assert.deepEqual(changed,[]);
    assert.deepEqual(alerts,["retention.plan_changed"]);
  } finally { await restored.exec("ROLLBACK"); }
  await restored.exec("BEGIN");
  try {
    const rows = (await restored.query("SELECT * FROM run_match_replay_retention_v2(true,50)")).rows;
    assert.deepEqual(rows, preview.map(row=>({...row,pruned:true})));
    const facts = (await restored.query("SELECT count(*)::int AS total FROM match_facts_v2")).rows;
    assert.equal(facts[0].total,2);
  } finally { await restored.exec("ROLLBACK"); }
  assert.deepEqual(await fingerprint(restored),before);
  console.log(JSON.stringify({migrations,backup,bytes:snapshot.size,restoreMs,capacity,alerts,checkedTables:tables.length,
    rows:Object.values(before).reduce((total,[n])=>total+n,0),preview:preview.length,rolledBack:true}));
} finally { await restored.close(); }
