import assert from "node:assert/strict";
import {readFile,readdir} from "node:fs/promises";
import {randomUUID as uuid} from "node:crypto";
import {pathToFileURL} from "node:url";
import {resolve} from "node:path";
const {PGlite}=await import(pathToFileURL(resolve(process.argv[2]??".tmp/replay-pglite/package/dist/index.js")).href);
const db=new PGlite();
const root=new URL("../supabase/migrations/",import.meta.url);
const actor=uuid(),other=uuid();
const one=async(sql,args=[])=>(await db.query(sql,args)).rows[0]?.value;
try{
  await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
    create schema auth;
    create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb);
    create function auth.uid() returns uuid language sql as 'select current_setting(''test.actor'')::uuid';`);
  for(const name of (await readdir(root)).filter(n=>n.endsWith(".sql")).sort()) await db.exec(await readFile(new URL(name,root),"utf8"));
  await db.exec(`insert into auth.users values ('${actor}','test@example.invalid','{}'),('${other}','other@example.invalid','{}');
    grant select on decks to authenticated; set role authenticated;set test.actor='${actor}';`);
  const game=uuid(),id=uuid();
  const save=(version,eid=id)=>one("select save_event_v2($1) as value",[{id:eid,version,tables:[{no:1,match:game}]}]);
  await assert.rejects(save(1),/permission denied/);
  await assert.rejects(db.exec("select * from tournaments"),/permission denied/);
  await db.exec("reset role; set role service_role");
  await assert.rejects(save(1),/UNAVAILABLE/);
  await db.exec(`reset role;insert into matches(id,mode,status,seed,ruleset_version,card_data_version,engine_version,setup,recovery_status)
     values ('${game}','private','playing','s','v','v','v','{}','active');set role service_role`);
  assert.equal(await save(1),true);
  assert.equal(await save(1),false);
  assert.equal(await save(2),true);
  assert.equal(await save(4),false);
  await assert.rejects(save(1,uuid()),/duplicate/);
  assert.equal(await one("select count(*)::int as value from match_replay_holds_v2 where kind='tournament'"),1);
  assert.equal(await one("select save_event_v2($1) as value",[{id,version:3,phase:"closed",tables:[{no:1,match:game}]}]),true);
  assert.equal(await one("select released_at is not null as value from match_replay_holds_v2 where kind='tournament'"),true);
  assert.equal(await one("select count(*)::int as value from tournaments"),1);
  console.log("Tournament SQL passed: ACL, rollback, stale write, duplicate claim, replay protection");
}finally{await db.close();}
