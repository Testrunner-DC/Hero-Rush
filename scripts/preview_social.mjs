// Preview-only bridge to the production social RPC. No network or disk database.
import { readFile } from "node:fs/promises";

async function bootstrap(profiles){
 const {PGlite}=await import(new URL("../.tmp/replay-pglite/package/dist/index.js",import.meta.url));
 const db=new PGlite();
 await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth;
  create function auth.uid() returns uuid language sql as 'select current_setting(''preview.actor'')::uuid';
  create table users(id uuid primary key,nickname text);
  create table matches(id uuid primary key,status text);
  create table match_players(match_id uuid,user_id uuid,seat int,primary key(match_id,seat));
  create function hero_rush_schema_preflight_v2() returns jsonb language sql as 'select null::jsonb';`);
 await db.exec(await readFile(new URL("../supabase/migrations/015_social_v2.sql",import.meta.url),"utf8"));
 for(const p of profiles.values())await db.query("insert into users values($1,$2)",[p.id,p.nickname]);
 return db;
}
export function previewSocial(profiles,store){
 let ready;
 return async function rpc(actor,p){
   const db=await (ready??=bootstrap(profiles));
   return db.transaction(async tx=>{
    await tx.query("select set_config('preview.actor',$1,true)",[actor]);
    for(const [id,m] of store?.matches??[]){
      if(!m.players.some(player=>player.userId===actor))continue;
      if(!m.players.every(player=>profiles.has(player.userId)))continue;
      await tx.query("insert into matches values($1,$2) on conflict(id) do update set status=excluded.status",
        [id,store.finished.has(id)?"finished":"playing"]);
      for(const [seat,player] of m.players.entries())await tx.query("insert into match_players values($1,$2,$3) on conflict do nothing",[id,player.userId,seat]);
    }
    await tx.exec("set local role authenticated");
    return (await tx.query("select social_v2($1) as data",[p])).rows[0].data;
   });
 };
}
