import {it,expect} from "vitest";
import {loadCardCatalog} from "../src/catalog.js";
import {InMemoryMatchStoreV2} from "../src/store/matchStoreV2.js";
import {cardReport} from "../src/operations/cardAnalytics.js";
import {readScope} from "../src/operations/studyScope.js";
import {StudyTracker} from "../src/facts/cardStudy.js";
import type {MatchFactV2} from "../src/facts/matchFactsV2.js";
import {createGameV2,collectTriggeredEffectsV2,resolveEffectQueueV2,CARD_DATA_VERSION_V2,ENGINE_VERSION_V2,RULESET_VERSION_V2,type GameStateV2} from "@hero-rush/game-core";

async function fixture(size:number){
  const catalog=await loadCardCatalog(),store=new InMemoryMatchStoreV2();
  const rush=catalog.cards.find(c=>c.card_type===2)!.id;
  const id=(no:string)=>catalog.cards.find(c=>c.card_no===no)!.id;
  const mainDeck=[id("SD01-001"),id("LP01-001"),id("SD01-001"),...Array.from({length:47},(_,i)=>id("SD01-"+String(2+Math.floor(i/3)).padStart(3,"0")))];
  const player=(seat:0|1)=>({seat,firstPlayer:seat===0,displayName:"private-name",userId:"secret-"+seat,
    deckSnapshot:{mainDeck,rushDeck:Array(9).fill(rush)},deckHash:"test"});
  for(let i=0;i<size;i++){
    const matchId="private-id-"+i;
    const fact:MatchFactV2={schemaVersion:1,matchId,mode:"ranked",rulesetVersion:RULESET_VERSION_V2,
      engineVersion:ENGINE_VERSION_V2,cardDataVersion:CARD_DATA_VERSION_V2,players:[player(0),player(1)],
      finishReason:"game_rule",winnerSeat:0,finalRevision:5,finalStateHash:"test",turnCount:1,cardUsage:[],
      acceptedCommandCount:2,finishedAt:new Date().toISOString(),
      study:{version:1,revision:5,opening:3,seats:[{"SD01-001":{counts:{kept:1},first:{kept:[1,1]}}},
        {"SD01-001":{counts:{returned:2,faceDown:1},first:{returned:[0,1],faceDown:[1,4]}}}]}};
    store.facts.set(matchId,fact);
  }
  const load=(q="",owner=false)=>cardReport(store,catalog,new URLSearchParams("min=1&evidence=1&"+q),"SD01-001",owner);
  return {store,catalog,load};
}
it("merges verified prints, counts both seats and distinguishes zero, unknown and insufficient samples",async()=>{
  const {load,store}=await fixture(30);
  const report=await load();
  expect(report).toMatchObject({seats:60,games:30,participants:2});
  const d=report.detail!;
  expect(d.copies).toMatchObject([{key:"3",n:60,games:30}]);
  expect(d.line).toMatchObject({seen:{n:30,rate:1},unseen:{n:30,rate:0},carried:{rate:.5},idle:0,unknown:0});
  expect(d.history.reduce((n,g)=>n+g.n,0)).toBe(60);
  expect(JSON.stringify(report)).not.toMatch(/private-name|private-id|secret-|deckSnapshot|matchId/);
  expect((await load("seat=first&metric=kept",true)).detail!.evidence[0]).toMatchObject({seat:0,point:[1,1]});
  const [a,b,c,e]=[...store.facts.values()];
  delete a.study;
  b.study!.opening=1;
  c.study!.incomplete=true;
  e.engineVersion="other";
  const filtered=await load();
  expect(filtered.detail!.line).toMatchObject({carried:{n:58},seen:{n:27,rate:null},unseen:{n:26,rate:null},unknown:3,idle:2});
  expect(filtered.excluded.version).toBe(1);
  expect((await load("version="+encodeURIComponent(filtered.versions[1]))).games).toBe(1);
  expect(()=>readScope(new URLSearchParams("from=2026-02-30"))).toThrow();
  expect(()=>readScope(new URLSearchParams("mode=ranked&mode=casual"))).toThrow();
});
it("walks beyond 500 games, invalidates a changed export snapshot and observes review decisions",async()=>{
  const {store,catalog,load}=await fixture(501);
  const start=performance.now(),data=await load();
  expect(data.games).toBe(501);
  expect(data.truncated).toBe(false);
  const cold=performance.now();

  await load();
  console.info("501 games ms",cold-start,performance.now()-cold,"study bytes",JSON.stringify([...store.facts.values()][0].study).length);
  const params=new URLSearchParams({min:"1"});
  const list=await cardReport(store,catalog,params,"cards");
  const query=new URLSearchParams({min:"1",snapshot:list.snapshot,export:"csv"});
  expect((await cardReport(store,catalog,query,"cards")).games).toBe(501);
  await store.reviews.append({action:"void",match_id:"private-id-2",state:"void",reason:"test",version:1,actor:"ref",created_at:new Date().toISOString()});

  await expect(cardReport(store,catalog,query,"cards")).rejects.toThrow();
  expect((await load()).games).toBe(500);
  const controller=new AbortController();
  controller.abort();
  await expect(cardReport(store,catalog,new URLSearchParams(),"cards",false,controller.signal)).rejects.toThrow();
});
it("attributes controlled cards separately and counts an accepted revision only once",()=>{
  const before={revision:0,cards:{a:{owner:0,cardNo:"LP01-001"}},players:[{hand:[]},{hand:[]}]} as unknown as GameStateV2;
  const tracker=new StudyTracker();
  for(let i=0;i<2;i++)tracker.accept(before,{...before,revision:1,turnNumber:2},
    [{type:"EFFECT_PRESENTED",sourceCardId:"a",actor:1,definitionId:"copy",effectId:"copied",effectLabel:"test",activation:"trigger"}],{type:"PASS_PRIORITY"});
  expect(tracker.data.seats[0]).toEqual({});
  expect(tracker.data.seats[1]["SD01-001"].counts).toEqual({"foreign/presented":1,"foreign/effect/copied/trigger":1});
});
it("separates registered tournament tables from ordinary private rooms",async()=>{
  const {store,load}=await fixture(2);
  for(const fact of store.facts.values())fact.mode="private";
  await store.tournaments.save({id:"event",version:1,title:"Cup",format:"swiss",round:1,limit:2,
    phase:"closed",broadcast:false,players:[],tables:[{no:1,round:1,players:[],match:"private-id-1"}],log:[],awards:[]});
  expect((await load("mode=tournament",true)).detail?.evidence.map(e=>e.matchId)).toEqual(["private-id-1","private-id-1"]);
  expect((await load("mode=private",true)).detail?.evidence.map(e=>e.matchId)).toEqual(["private-id-0","private-id-0"]);
});
it.each([1,3])("records the actual number of face-down placements with %i spaces, no phantom draws",async spaces=>{
  const {store,catalog}=await fixture(1);
  const {players}=store.facts.get("private-id-0")!;
  const s=createGameV2({matchId:"study",seed:"study",cardDefinitions:catalog.cards,
    players:[{name:"A",...players[0].deckSnapshot},{name:"B",...players[1].deckSnapshot}]});
  s.status="playing";
  const actor=s.activePlayer,p=s.players[actor];
  const source=p.hand.pop()!;
  s.cards[source].cardNo="SD03-007";
  p.field.rear.push(source);
  p.baseCovered.push(...p.deck.splice(0,6-spaces));
  const effects=collectTriggeredEffectsV2(s,[{type:"BATTLE_BASE_MOVED",actor,cardId:source,from:"base",destination:"rear"}]);
  s.effects.queue=effects;
  const result=resolveEffectQueueV2(s);
  const tracker=new StudyTracker(s.revision);
  tracker.accept(s,{...result.state,revision:s.revision+1},result.events,{type:"PASS_PRIORITY"});
  const counts=tracker.data.seats[actor]["SD03-007"].counts;
  expect(counts["effect/quantum-siphon/base"+spaces]).toBe(1);
  expect(counts["effect/quantum-siphon/"+(spaces===1?"partial":"complete")]).toBe(1);
  expect(Object.values(tracker.data.seats[actor]).some(v=>v.counts.toHand)).toBe(false);
  const drawn=p.deck[0];
  s.effects.queue=[{...effects[0],operations:[{kind:"DRAW",actor,count:1,sourceCardId:source},{kind:"DISCARD",cardIds:[drawn]}]}];
  const immediate=resolveEffectQueueV2(s);
  expect(immediate.state.players[actor].hand).not.toContain(drawn);
  const second=new StudyTracker(s.revision);
  second.accept(s,{...immediate.state,revision:s.revision+1},immediate.events,{type:"PASS_PRIORITY"});
  expect(Object.values(second.data.seats[actor]).some(v=>v.counts.effectDraw===1)).toBe(true);
  expect(JSON.stringify(immediate.events)).not.toContain('"drawn"');
});
