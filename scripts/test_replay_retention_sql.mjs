// Runs the production migrations against an isolated, in-memory PostgreSQL engine.
// Pass the path to PGlite's dist/index.js. No business database is used.
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

if (!process.argv[2]) throw new Error("Pass the local path to PGlite dist/index.js.");
const { PGlite } = await import(pathToFileURL(resolve(process.argv[2])).href);
const db = new PGlite();
const ids = id => "10000000-0000-4000-8000-" + String(id).padStart(12, "0");
try {
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
    CREATE SCHEMA auth; CREATE TABLE auth.users (id uuid, email text, raw_user_meta_data jsonb, PRIMARY KEY (id));
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS 'SELECT NULL::uuid';
  `);
  const migrations = new URL("../supabase/migrations/", import.meta.url);
  for (const file of (await readdir(migrations)).filter(name => name.endsWith(".sql")).sort()) {
    await db.exec(await readFile(new URL(file, migrations), "utf8"));
  }
  const { rows: [check] } = await db.query(`SELECT
    (hero_rush_schema_preflight_v2()->>'ready')::boolean AS ready,
    (hero_rush_schema_preflight_v2()->'tables'->>'issueProtection')::boolean AS protected,
    (hero_rush_schema_preflight_v2()->'tables'->>'generalFeedback')::boolean AS general,
    has_function_privilege('anon','run_match_replay_retention_v2(boolean,integer)','EXECUTE') AS anon,
    has_function_privilege('authenticated','run_match_replay_retention_v2(boolean,integer)','EXECUTE') AS player,
    has_function_privilege('service_role','run_match_replay_retention_v2(boolean,integer)','EXECUTE') AS service,
    has_function_privilege('service_role','prune_match_replay_v2(uuid)','EXECUTE') AS bypass`);
  assert.deepEqual(check, { ready: true, protected: true, general: true, anon: false, player: false, service: true, bypass: false });

  await db.exec("BEGIN");
  await game(61, 200, "private");
  await game(62, 200, "private");
  const ticket = { id: ids(60), matchId: ids(61), step: 1, event: 1 };
  const insertIssue = () => db.query("INSERT INTO match_issues_v2(id, reporter, request_id, issue) VALUES ($1,'guest:local',$2,$3)",
    [ticket.id, ids(62), ticket]);
  for (const role of ["anon", "authenticated"]) {
    await db.exec("SET ROLE " + role);
    await db.exec("SAVEPOINT denied");
    await assert.rejects(insertIssue(), /permission denied/);
    await db.exec("ROLLBACK TO denied");
    await db.exec("SAVEPOINT denied");
    await assert.rejects(db.query("SELECT * FROM replay_reads_v2"), /permission denied/);
    await db.exec("ROLLBACK TO denied");
    await db.exec("RESET ROLE");
  }
  await db.exec("SET ROLE service_role");
  await insertIssue();
  await db.exec("SAVEPOINT cas");
  const advance = () => db.query("UPDATE match_issues_v2 SET progress=$2 WHERE id=$1 AND progress->>'version'='0' RETURNING id",
    [ticket.id,{ version: 1, status: "assigned", assignee: "test" }]);
  assert.equal((await advance()).rows.length, 1);
  assert.equal((await advance()).rows.length, 0);
  await db.exec("ROLLBACK TO cas");
  await db.exec("SAVEPOINT duplicate");
  await assert.rejects(db.query("INSERT INTO match_issues_v2(id, reporter, request_id, issue) VALUES ($1,'guest:local',$2,$3)",
    [ids(63), ids(62), { ...ticket, id: ids(63) }]), /duplicate key/);
  await db.exec("ROLLBACK TO duplicate");
  assert.deepEqual((await db.query("SELECT issue FROM match_issues_v2 WHERE issue->>'matchId'=$1", [ticket.matchId])).rows, [{ issue: ticket }]);
  await db.query("INSERT INTO replay_reads_v2(match_id, role, viewer, read_at) VALUES ($1,'admin','reviewer',now())", [ticket.matchId]);
  await db.exec("SAVEPOINT denied");
  await assert.rejects(db.query("DELETE FROM replay_reads_v2"), /permission denied/);
  await db.exec("ROLLBACK TO denied");
  await db.exec("RESET ROLE");
  assert.equal((await db.query("SELECT viewer FROM replay_reads_v2")).rows[0].viewer, "reviewer");
  const progress = async (id, version, status, mergedInto) => db.query(
    "UPDATE match_issues_v2 SET progress=$2 WHERE id=$1", [ids(id), { version, status, mergedInto }]);
  const eligible = async () => (await db.query("SELECT match_id FROM run_match_replay_retention_v2() ORDER BY match_id")).rows.map(r => r.match_id);
  const age = days => db.query("UPDATE match_replay_holds_v2 SET released_at=now()-make_interval(days=>$1) WHERE released_at IS NOT NULL", [days]);
  const submit = (id, match) => db.query("INSERT INTO match_issues_v2(id, reporter, request_id, issue) VALUES ($1,'guest:b',$1,$2)",
    [ids(id),{ id: ids(id), matchId: ids(match) }]);
  const siteTicket = { id: ids(66), category: "decks", page: "/builder", description: "Card picker is clipped" };
  const submitSite = issue => db.query("INSERT INTO match_issues_v2(id, reporter, request_id, issue) VALUES ($1,'guest:b',$1,$2)", [issue.id, issue]);
  await db.exec("SAVEPOINT invalid_site");
  await assert.rejects(submitSite({ ...siteTicket, matchId: null }), /issue_context_v2/);
  await db.exec("ROLLBACK TO invalid_site");
  await submitSite(siteTicket);
  await progress(66, 1, "closed");
  assert.deepEqual((await db.query("SELECT * FROM match_replay_holds_v2 WHERE reference=$1", ["issue/" + siteTicket.id])).rows, []);
  await submit(64,62);
  await submit(65,61);
  await db.exec("SAVEPOINT mixed_feedback");
  await progress(64, 1, "merged", siteTicket.id);
  const replayHold = async () => (await db.query(
    "SELECT released_at FROM match_replay_holds_v2 WHERE reference=$1", ["issue/" + ids(64)],
  )).rows[0].released_at;
  assert.ok(await replayHold());
  await progress(66, 2, "assigned");
  assert.equal(await replayHold(), null);
  await db.exec("ROLLBACK TO mixed_feedback");
  assert.deepEqual(await eligible(), []);
  await progress(64,1,"merged",ids(60));
  await db.exec("SAVEPOINT cyclic");
  await assert.rejects(progress(60,1,"merged",ids(64)), /INVALID_ISSUE_MERGE/);
  await db.exec("ROLLBACK TO cyclic");
  await progress(60,1,"closed");
  await age(13);
  assert.deepEqual(await eligible(), []);
  await age(14);
  assert.deepEqual(await eligible(), [ids(62)]);
  await progress(60,2,"assigned");
  assert.deepEqual(await eligible(), []);
  await progress(60,3,"closed");
  await progress(65,1,"closed");
  await age(15);
  await db.query("INSERT INTO match_replay_holds_v2(match_id,kind,reference) VALUES ($1,'fixture','other')",[ids(62)]);
  assert.deepEqual(await eligible(), [ids(61)]);
  assert.deepEqual((await db.query("SELECT match_id FROM run_match_replay_retention_v2(true)")).rows.map(r => r.match_id), [ids(61)]);
  await db.exec("SAVEPOINT pruned");
  await assert.rejects(progress(60,4,"assigned"), /REPLAY_HOLD_ARCHIVE_UNAVAILABLE/);
  await db.exec("ROLLBACK TO pruned");
  assert.equal((await db.query("SELECT progress->>'status' AS status FROM match_issues_v2 WHERE id=$1",[ticket.id])).rows[0].status,"closed");
  await db.exec("ROLLBACK");
  console.log("Feedback SQL passed: role isolation, duplicate request, lookup, audit, 14-day grace, merged and independent holds, reopen.");

  async function game(id, hours, mode = "ranked", players = ["guest:a", "guest:b"], status = "finished", hasFact = true) {
    const archived = ids(id);
    await db.query(`INSERT INTO matches (id, mode, status, seed, ruleset_version, card_data_version, engine_version,
      setup, final_state, recovery_status, finished_at) VALUES (
      $1, $2, $3, 'seed', 'rule', 'card', 'engine', '{}', '{}', 'active', now() - make_interval(hours => $4))`,
    [archived, mode, status, hours]);
    for (const [seat, player] of players.entries()) {
      await db.query(`INSERT INTO match_players (match_id, seat, guest_id, display_name, deck_snapshot)
        VALUES ($1, $2, $3, 'Fixture', '{}')`, [archived, seat, player]);
    }
    if (hasFact) await db.query(`INSERT INTO match_facts_v2 (match_id, schema_version, fact, finished_at)
      SELECT id, 1, jsonb_build_object('matchId', id, 'finish', 'won'), finished_at FROM matches WHERE id=$1`, [archived]);
    await db.query("INSERT INTO match_snapshots (match_id, seq, state) VALUES ($1, 0, '{}')", [archived]);
    await db.query("INSERT INTO match_events (match_id, seq, command_id, command) VALUES ($1, 1, 'command', '{}')", [archived]);
    await db.query(`INSERT INTO match_command_results
      (match_id, seat, actor_guest_id, command_id, expected_revision, command, accepted, result_revision, state_hash)
      VALUES ($1, 0, 'guest:a', 'command', 0, '{}', true, 1, 'hash')`, [archived]);
    if (hasFact) await db.query(`INSERT INTO match_outbox_v2 (event_id, aggregate_id, topic, schema_version, payload)
      VALUES ($1, $2, 'match.finished.v2', 1, '{}')`, ["fixture:" + id, archived]);
  }
  const hold = (id, kind, ageDays) => db.query(`INSERT INTO match_replay_holds_v2 (match_id, kind, reference, released_at)
    VALUES ($1, $2, 'fixture-proof', now() - make_interval(days => $3))`, [ids(id), kind, ageDays]);
  for (let id = 1; id <= 11; id++) await game(id, 23);
  // Equal timestamps must choose deterministically by ID.
  await db.query("UPDATE matches SET finished_at=(SELECT max(finished_at) FROM matches) WHERE id >= $1 AND id <= $2", [ids(1), ids(11)]);
  await db.query("UPDATE match_facts_v2 f SET finished_at=m.finished_at FROM matches m WHERE f.match_id=m.id");
  await game(12, 25, "ranked", ["guest:a", "guest:unique"]); // one seat is inside its quota
  await game(13, 25, "casual"); // quota is per mode
  await game(14, 169, "private");
  await game(15, 170); await hold(15, "bug", null);
  await game(16, 171); await hold(16, "bug", 13);
  await game(17, 172); await hold(17, "bug", 15);
  await game(18, 173); await hold(18, "fixture", null);
  await game(19, 174); await hold(19, "tournament", 29);
  await game(20, 175); await hold(20, "tournament", 31);
  await game(21, 176); await hold(21, "official_tournament", null);
  await game(22, 177, "private", undefined, "playing");
  await game(23, 178, "casual", undefined, "finished", false);
  await game(24, 179); await db.query("UPDATE matches SET recovery_status='quarantined' WHERE id=$1", [ids(24)]);
  const before = (await db.query("SELECT * FROM match_facts_v2 ORDER BY match_id")).rows;
  const settlements = (await db.query("SELECT * FROM match_outbox_v2 ORDER BY event_id")).rows;
  const plan = (await db.query("SELECT * FROM run_match_replay_retention_v2()")).rows;
  assert.deepEqual(plan.map(row => row.match_id), [20, 17, 14, 1].map(ids));
  assert.deepEqual(plan.map(row => row.reason), ["older_than_7_days", "older_than_7_days", "older_than_7_days", "outside_latest_10"]);
  assert.ok(plan.every(row => !row.pruned));
  assert.equal((await db.query("SELECT count(*)::int AS count FROM match_snapshots")).rows[0].count, 24);
  await assert.rejects(db.query("SELECT run_match_replay_retention_v2(true, 201)"), /INVALID_REPLAY_RETENTION_ARGUMENTS/);
  await assert.rejects(db.query("SELECT prune_match_replay_v2($1)", [ids(15)]), /MATCH_REPLAY_NOT_ELIGIBLE/);
  // A hold placed after preview is checked again at application time.
  await hold(14, "bug", null);
  const first = (await db.query("SELECT * FROM run_match_replay_retention_v2(true, 2)")).rows;
  const second = (await db.query("SELECT * FROM run_match_replay_retention_v2(true, 2)")).rows;
  assert.ok([...first, ...second].every(row => row.pruned));
  const deleted = [...first, ...second].map(row => row.match_id);
  assert.deepEqual(deleted, [20, 17, 1].map(ids));
  assert.equal((await db.query("SELECT * FROM run_match_replay_retention_v2(true)")).rows.length, 0);
  assert.deepEqual((await db.query("SELECT * FROM match_facts_v2 ORDER BY match_id")).rows, before);
  assert.deepEqual((await db.query("SELECT * FROM match_outbox_v2 ORDER BY event_id")).rows, settlements);
  const payloads = (await db.query(`SELECT id, setup, final_state,
    EXISTS (SELECT 1 FROM match_events WHERE match_id = id) AS event,
    EXISTS (SELECT 1 FROM match_command_results WHERE match_id = id) AS command,
    EXISTS (SELECT 1 FROM match_snapshots WHERE match_id = id) AS snapshot
    FROM matches WHERE id = ANY($1::uuid[]) ORDER BY id`, [deleted])).rows;
  assert.ok(payloads.every(row => row.setup === null && row.final_state === null && !row.event && !row.command && !row.snapshot));
  await assert.rejects(hold(1, "fixture", null), /REPLAY_HOLD_ARCHIVE_UNAVAILABLE/);
  console.log("Replay retention SQL passed: preflight, role grants, 7-day and per-seat quota, protection, bounded apply, idempotence and retained facts.");
} finally {
  await db.close();
}
