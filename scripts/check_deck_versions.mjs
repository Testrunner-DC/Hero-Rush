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
  const call=(kind,scope,rev,data,key=uuid())=>one("select execute_platform_command_v1($1,$2,$3,$4,$5) as value",[key,scope,kind,rev,data]);
  const allowed=()=>one("select print_allowed($1) as value",[actor]);
  await assert.rejects(allowed(),/permission denied/);
  await db.exec("reset role; set role service_role");
  assert.equal(await allowed(),false);
  await db.query("insert into print_access values ($1,true)",[actor]);
  assert.equal(await allowed(),true);
  await db.query("update print_access set enabled=false where user_id=$1",[actor]);
  assert.equal(await allowed(),false);
  await db.exec("reset role; set role authenticated");
  const sample=JSON.parse(await readFile(new URL("../public/precon_sd01.json",import.meta.url))).cards;
  const counts={};
  for(const id of sample){const no=id.slice(0,8);counts[no]=(counts[no]??0)+1;}
  const make=(rush)=>JSON.stringify([...Object.entries(counts).map(([card_no,count])=>({card_no,count})),{card_no:rush,count:9}]);
  const cardsJson=make("SD01-019");
  const create=isPublished=>call("deck.create","decks:"+actor,null,{title:"A",cardsJson,isPublished});
  const revise=(row,key=uuid())=>call("deck.revise","deck:"+row.id,row.revision,
    {deckId:row.id,title:"B",description:"playbook",cardsJson:make("SD02-019")},key);
  const report=row=>one("select deck_report($1) as value",[row.id]);
  const draft=await create(false);
  assert.equal(await report(draft),null);
  const key=uuid(),next=await revise(draft,key);
  assert.equal((await revise(draft,key)).id,next.id);
  assert.equal(next.series_id,draft.id);
  assert.equal(next.is_published,false);
  await assert.rejects(revise(draft),/VERSION_CONFLICT/);
  const published=await create(true);
  await db.exec("set test.actor='"+other+"'");
  assert.equal(await one("select count(*)::int as value from decks"),1);
  await assert.rejects(revise(published),/NOT_OWNER/);
  await assert.rejects(db.exec("update decks set title='overwrite'"),/permission denied/);
  await db.exec("set test.actor='"+actor+"'");
  for(const event of ["view","view","like","copy","track"])await call("deck.engage","deck:"+published.id,1,
    {deckId:published.id,event,actor,enabled:true});
  const first=await report(published);
  assert.deepEqual([first.likes,first.copies,first.views],[1,1,1]);
  const newer=await revise(published);
  assert.equal((await report(published)).versions.length,2);
  await db.exec("reset role");
  for(let i=0;i<6;i++){
    const match=uuid();
    await db.query("insert into matches(id,mode,status,seed,ruleset_version,card_data_version,engine_version) values($1,'ranked','finished','s','1','1','1')",[match]);
    const rushDeck=Array(9).fill(i===0?"SD03-019-U":"SD01-019-U");
    const bound=await one("insert into match_players(match_id,seat,user_id,display_name,deck_snapshot) values($1,0,$2,'A',$3) returning published_revision as value",
      [match,actor,{deck:sample,rushDeck}]);
    assert.equal(bound,i===0?null:published.id);
    await db.query("insert into match_facts_v2(match_id,schema_version,fact,finished_at) values($1,1,$2,now())",
      [match,{matchId:match,winnerSeat:i===2?1:0,players:[{},{rankedDeck:{id:"armor"}}]}]);
    if(i===4) assert.equal((await report(published)).wins,null);
  }
  await db.exec("set role anon");
  assert.deepEqual((await report(published)).groups,[{opponent:"armor",n:5,wins:4}]);
  assert.equal((await report(newer)).samples,0);
  assert.equal(await report(draft),null);
  await assert.rejects(db.exec("select * from deck_engagement"),/permission denied/);
  await assert.rejects(db.exec("select * from ranked_review"),/permission denied/);
  await db.exec("reset role");
  const game=await one("select match_id as value from match_players where published_revision is not null limit 1");
  await db.exec("set role service_role");
  await db.query("insert into ranked_review values($1,1,'hold','hold','test','judge',now())",[game]);
  await assert.rejects(db.exec("delete from ranked_review"),/permission denied/);
  await db.exec("set role anon");
  assert.equal((await report(published)).samples,4);
  assert.equal((await report(published)).wins,null);
  await db.exec("set role service_role");
  await db.query("insert into ranked_review values($1,2,'valid','restore','test','judge',now())",[game]);
  await db.exec("set role anon");
  assert.equal((await report(published)).wins,4);
  console.log("Deck SQL passed: private RLS, conflict, retry, revision links, engagement, snapshot attribution and sample gate.");
}finally{await db.close();}
