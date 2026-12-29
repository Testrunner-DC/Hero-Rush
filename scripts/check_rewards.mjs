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
  const save=(version,balance,lines=[])=>one("select settle_reward_shadow_v2($1,$2,$3::jsonb) as value",
    [actor,{schema:1,version,balance,earned:balance,enrolled:1,items:[]},JSON.stringify(lines.map(([delta,balance])=>({delta,balance})))]);
  for(const role of ["authenticated","anon"]){
    await db.exec("set role "+role);
    for(const table of ["reward_shadow_v2","reward_ledger_v2"])await assert.rejects(db.query("select * from "+table),/permission denied/);
    await assert.rejects(save(1,0),/permission denied/);
  }
  await db.exec("set role service_role");
  assert.equal(await save(1,0),true);
  assert.equal(await save(2,200,[[100,100],[100,200]]),true);
  assert.equal(await save(2,200),false);
  await assert.rejects(save(3,0,[[-100,100],[-100,1]]),/balance mismatch/);
  assert.equal(await one("select version as value from reward_shadow_v2"),2);
  assert.equal(await save(3,100,[[-100,100]]),true);
  assert.equal(await save(4,200,[[100,200]]),true);
  await assert.rejects(db.query("update reward_ledger_v2 set position=0"),/permission denied/);
  assert.equal(await one("select count(*)::int as value from reward_ledger_v2"),4);
  const order=uuid();
  const portrait="portrait-BP01-001-MR";
  const checkout=(version,balance,earned,owned,lines)=>one("select settle_reward_shadow_v2($1,$2,$3::jsonb) as value",
    [actor,{schema:1,version,balance,earned,enrolled:1,items:[],inventory:{owned}},JSON.stringify(lines)]);
  const line={slot:"purchase",id:portrait,delta:-120,balance:0,order};
  await assert.rejects(checkout(5,-1000,200,{"poster-01":order},[{...line,id:"poster-01",delta:-1200,balance:-1000}]),/invalid order/);
  assert.equal(await save(5,120,[[-80,120]]),true);
  await assert.rejects(checkout(6,0,120,{[portrait]:order},[{...line,balance:1}]),/balance mismatch/);
  assert.equal(await checkout(6,0,120,{[portrait]:order},[line]),true);
  assert.equal(await checkout(6,0,120,{[portrait]:order},[line]),false);
  await assert.rejects(checkout(7,0,120,{[portrait]:order,"poster-01":uuid()},[]),/invalid inventory/);
  assert.equal(await checkout(7,-90,30,{[portrait]:order},[{delta:-90,balance:-90}]),true);
  const pack=uuid(), prizes=["SD01-001-MR","SD02-001-MR","SD03-001-SEC"];
  const credit=Array.from({length:23},(_,i)=>({delta:120,balance:-90+(i+1)*120}));
  assert.equal(await checkout(8,2670,2790,{[portrait]:order},credit),true);
  const wallet={schema:1,version:9,balance:2070,earned:2790,enrolled:1,items:[],inventory:{
    owned:{[portrait]:order,...Object.fromEntries(prizes.map(id=>[id,pack]))},draws:{["order:"+pack]:"art-pack"}}};
  const draw=rewards=>one("select settle_reward_shadow_v2($1,$2,$3::jsonb) as value",
    [actor,wallet,JSON.stringify([{id:"art-pack",order:pack,slot:"purchase",delta:-600,balance:2070,rewards}])]);
  await assert.rejects(draw([prizes[0],prizes[0],prizes[1]]),/invalid order/);
  assert.equal(await draw(prizes),true);
  assert.equal(await draw(prizes),false);
  const randomBack=uuid(),sleeve="poster-01";
  const sleeveLine={id:"back-draw",order:randomBack,slot:"purchase",delta:-1800,balance:270,rewards:[sleeve]};
  const sleeveWallet={...wallet,version:10,balance:270,inventory:{owned:{...wallet.inventory.owned,[sleeve]:randomBack},
    draws:{...wallet.inventory.draws,["order:"+randomBack]:"back-draw"}}};
  const settleSleeve=line=>one("select settle_reward_shadow_v2($1,$2,$3::jsonb) as value",[actor,sleeveWallet,JSON.stringify([line])]);
  await assert.rejects(settleSleeve({...sleeveLine,delta:-1200}),/invalid order/);
  await assert.rejects(settleSleeve({...sleeveLine,rewards:[prizes[0]]}),/invalid order/);
  assert.equal(await settleSleeve(sleeveLine),true);
  const cards=JSON.parse(await readFile(new URL("../public/cards.json",import.meta.url),"utf8")).cards;
  await db.exec("reset role");
  const prices=(await db.query("select id, reward_rush_price_v2(id) price from unnest($1::text[]) id",[cards.map(c=>c.id)])).rows;
  for(const [i,c] of cards.entries())assert.equal(prices[i].price,
    c.card_type===2&&!c.package_short.startsWith("SD")?(c.rarity>=10?120:80):null,c.id);
  await db.exec("set role service_role");
  const rush=uuid(),wins=["BP01-121-SEC","LP01-073-C","EB01-003-ER"];
  const rushWallet={...sleeveWallet,version:11,balance:90,inventory:{
    owned:{...sleeveWallet.inventory.owned,...Object.fromEntries(wins.map(id=>[id,rush]))},
    draws:{...sleeveWallet.inventory.draws,["order:"+rush]:"rush-pack"}}};
  const settleRush=(rewards,delta=-180)=>one("select settle_reward_shadow_v2($1,$2,$3::jsonb) as value",
    [actor,rushWallet,JSON.stringify([{id:"rush-pack",slot:"purchase",order:rush,rewards,delta,balance:90}])]);
  await assert.rejects(settleRush(wins,-80),/invalid order/);
  await assert.rejects(settleRush([wins[0],wins[0],wins[1]]),/invalid order/);
  assert.equal(await settleRush(wins),true);
  const direct=uuid(),id="BP01-122-U";
  const directWallet={...rushWallet,version:12,balance:10,inventory:{...rushWallet.inventory,owned:{...rushWallet.inventory.owned,[id]:direct}}};
  const pay=delta=>one("select settle_reward_shadow_v2($1,$2,$3::jsonb) as value",
    [actor,directWallet,JSON.stringify([{id,slot:"purchase",order:direct,delta,balance:10}])]);
  await assert.rejects(pay(-40),/invalid order/);
  assert.equal(await pay(-80),true);
  const today=Date.parse("2026-12-28T00:00:00+08:00"),tomorrow=today+86400000;
  const login=(version,lastLoginDay,balance,lines)=>one("select settle_reward_shadow_v2($1,$2,$3::jsonb) as value",
    [other,{schema:1,version,balance,earned:balance,enrolled:today,items:[],lastLoginDay},JSON.stringify(lines)]);
  const bonus={slot:"login",id:"login",at:tomorrow-1,start:today,delta:40,balance:40};
  await assert.rejects(login(1,today,80,[{...bonus,delta:80,balance:80}]),/invalid login/);
  await assert.rejects(login(1,today,40,[{...bonus,slot:"day/1"}]),/invalid delta/);
  assert.equal(await login(1,today,40,[bonus]),true);
  await assert.rejects(login(2,today,80,[{...bonus,balance:80}]),/invalid login/);
  await assert.rejects(login(2,tomorrow,40,[]),/invalid login/);
  await assert.rejects(login(2,tomorrow,80,[{...bonus,start:tomorrow,balance:80}]),/invalid login/);
  assert.equal(await login(2,tomorrow,165,[{delta:85,balance:125},{...bonus,at:tomorrow,start:tomorrow,balance:165}]),true);
  console.log("Reward SQL: restricted RPC, atomic ledger, conflict, rollback, reversal and restore OK");
}finally{await db.close();}
