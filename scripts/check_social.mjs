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
  const game=uuid(), outsider=uuid();
  await db.exec(`reset role;
    insert into auth.users values ('${outsider}','outsider@example.invalid','{}');
    insert into matches(id,mode,status,seed,ruleset_version,card_data_version,engine_version) values ('${game}','private','playing','x','x','x','x');
    insert into match_players(match_id,seat,user_id,display_name,deck_snapshot) values
      ('${game}',0,'${actor}','a','{}'),('${game}',1,'${other}','b','{}');
    set role authenticated;`);
  async function call(who,action,extra={}){
    await db.exec("set test.actor='"+who+"'");
    return one("select social_v2($1) as value",[{actor:who,action,...extra}]);
  }
  await assert.rejects(call(actor,"list",{actor:other}));
  await assert.rejects(call(outsider,"list",{game}));
  await assert.rejects(call(actor,"send",{peer:other,body:"x",key:uuid()}));
  await call(actor,"send",{game,key:uuid(),body:"hello"});
  assert.equal((await call(other,"list",{game})).messages.length,1);
  assert.equal((await call(other,"list")).messages.length,0);
  await call(actor,"request",{body:other});
  assert.equal((await call(other,"ping")).count,1);
  assert.equal((await call(other,"approve",{peer:actor})).links[0].state,"friends");
  const note={body:"hello",key:uuid(),peer:other};
  await call(actor,"send",note);
  await call(actor,"send",note);
  assert.equal((await call(other,"list")).messages.length,1);
  assert.equal((await call(other,"ping")).count,1);
  await call(other,"read",{peer:actor,key:note.key});
  assert.equal((await call(other,"ping")).count,0);
  for(const answer of ["decline","accept","expire"]){
    const key=uuid();
    await call(actor,"invite",{peer:other,body:"ABC123",key});
    if(answer==="expire")await db.exec("reset role;update social_messages set sent=now()-interval '6 minutes';set role authenticated");
    assert.equal((await call(other,answer==="expire"?"accept":answer,{key,peer:actor})).code,answer==="accept"?"ABC123":null);
    assert.equal((await call(other,"accept",{key,peer:actor})).code,null);
  }
  await call(other,"block",{peer:actor});
  assert.equal((await call(actor,"list")).messages.length,0);
  await assert.rejects(call(actor,"send",{game,key:uuid(),body:"hidden"}));
  await assert.rejects(call(actor,"send",note));
  console.log("Social SQL passed");
}finally{await db.close();}
