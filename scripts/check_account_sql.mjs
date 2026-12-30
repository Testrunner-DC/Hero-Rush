import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {pathToFileURL} from "node:url";
import {resolve} from "node:path";
const {PGlite}=await import(pathToFileURL(resolve(process.argv[2]??".tmp/replay-pglite/package/dist/index.js")).href);
const db=new PGlite();
try {
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
    CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY,email text,raw_user_meta_data jsonb);
    CREATE FUNCTION hero_rush_schema_preflight_v2() RETURNS jsonb LANGUAGE sql AS
      'SELECT jsonb_build_object(''ready'',true,''tables'',''{}''::jsonb,''routines'',''{}''::jsonb)';
    INSERT INTO auth.users VALUES ('00000000-0000-4000-8000-000000000001');`);
  await db.exec(await readFile(new URL("../supabase/migrations/010_account_controls_v2.sql",import.meta.url),"utf8"));
  await db.exec(await readFile(new URL("../supabase/migrations/020_site_operations.sql",import.meta.url),"utf8"));
  const create=(name,label=name)=>db.query("insert into auth.users values(gen_random_uuid(),$1,$2)",[name+'@users.hero-rush.local',JSON.stringify({username:label})]);
  for(const name of ['9ab','aaa--b','A_-b','aa','abc-','Ad_Min1','GM-2','HERO_RUSH','玩家A','Abcdefghijklmnopq'])
    await assert.rejects(create(name),/Invalid Hero Rush/);
  await assert.rejects(create('hero','Admin'),/Invalid Hero Rush/);
  await create('hero_01','Hero_01');
  await create('Abcdefghijklmnop');
  await db.exec("insert into auth.users values(gen_random_uuid(),'admin@example.org')");
  assert.equal((await db.query("select hero_rush_schema_preflight_v2()->'tables'->'site_operations_v2' as ok")).rows[0].ok,true);
  const take="SELECT take_recovery_v2(repeat('a',64)) AS id";
  for(const role of ["anon","authenticated"]) {
    await db.exec("SET ROLE "+role);
    for(const sql of [take,"SELECT * FROM account_recovery_v2","SELECT * FROM access_audit_v2","UPDATE match_maintenance_v2 SET notice='x'"])
      await assert.rejects(db.query(sql),/permission denied/);
    await db.exec("RESET ROLE");
  }
  await db.exec(`SET ROLE service_role;
    INSERT INTO account_recovery_v2 VALUES ('00000000-0000-4000-8000-000000000001',repeat('a',64),now()-interval '1 day');
    INSERT INTO access_audit_v2(actor,action,target,reason) VALUES ('test','lookup','user','test');`);
  assert.equal((await db.query(take)).rows[0].id,null);
  await db.exec("UPDATE account_recovery_v2 SET expires_at=now()+interval '1 day'");
  assert.equal((await db.query(take)).rows[0].id,"00000000-0000-4000-8000-000000000001");
  assert.equal((await db.query(take)).rows[0].id,null);
  await assert.rejects(db.query("DELETE FROM access_audit_v2"),/permission denied/);
  console.log("Account SQL passed: isolation, expiry, single use and audit permissions.");
}finally{await db.close();}
