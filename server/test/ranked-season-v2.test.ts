import {initialPolicy} from "../src/admin/sitePolicy.js";
import {reviseSeason,seasonOverview,rulesFor} from "../src/matchmaking/seasonPlan.js";
import {defaults} from "../src/admin/sitePolicy.js";
import { describe, expect, it } from "vitest";
import { readFile } from "node:fs/promises";
import { RankedSeasonV2, seasonBounds, Standings } from "../src/matchmaking/RankedSeasonV2.js";
import type { MatchFactV2 } from "../src/facts/matchFactsV2.js";
import { InMemoryMatchStoreV2 } from "../src/store/matchStoreV2.js";
import { classifyRankedDeckV2, rankedArchetypesV2, rankedPrintsV2 } from "../src/matchmaking/rankedArchetypesV2.js";
import { loadCardCatalog } from "../src/catalog.js";
import { review } from "../src/matchmaking/rankReview.js";
import { analyze,operationSample } from "../src/operations/matchAnalytics.js";

const bounds = seasonBounds(new Date());
const fact = (id: number, overrides: Partial<MatchFactV2> = {}) => ({
  mode: "ranked", matchId: String(id).padStart(6, "0"), winnerSeat: 0, finishedAt: bounds.start, finishReason: "game_rule",
  players: [{ seat: 0, userId: "a", displayName: "A" }, { seat: 1, userId: "b", displayName: "B" }],
  ...overrides,
} as MatchFactV2);

describe("monthly ranked standings", () => {
  it("reconciles operational and deck denominators without exposing players or inflating old samples",async()=>{
    const db=await loadCardCatalog();
    const store=new InMemoryMatchStoreV2();
    const base=fact(1,{turnCount:7,disconnected:true,waitMs:[200,100],
      observed:[{seat:0,kind:"placed",no:"SD01-007"},{seat:0,kind:"effect",no:"SD01-007"}]});
    for(const p of base.players){
      p.displayName="private-name";
      p.firstPlayer=p.seat===0;
      p.deckSnapshot={mainDeck:Array(50).fill("SD01-007-R"),rushDeck:[]};
    }
    const older={...base,matchId:"000002",finishedAt:new Date(Date.parse(bounds.start)+86400000).toISOString(),
      observed:undefined,waitMs:undefined,disconnected:undefined};
    const [group]=analyze([base,older,base],db);
    expect(group).toMatchObject({games:2,waitSeats:2,waitMs:300,first:2,second:0,participants:2,returning:2,tracked:1,dropped:1,known:4});
    expect(group.cards[0]).toMatchObject({carried:4,observed:2,placed:1,presented:1,total:4});
    expect(JSON.stringify(group)).not.toContain("private-name");
    expect(JSON.stringify(group)).not.toContain("deckSnapshot");
    store.facts.set(base.matchId,base);store.facts.set(older.matchId,older);
    await review(store,"judge",true,{matchId:older.matchId,action:"void",reason:"test",version:0});
    expect(await operationSample(store,db)).toMatchObject({sample:2,excluded:1,groups:[{games:1}]});
  });
  it("keeps monthly awards idempotent, folds across UTC months, and adjudicates without rewriting facts",async()=>{
    const store=new InMemoryMatchStoreV2();
    const now=new Date("2026-04-02T00:00:00Z");
    for(let n=1;n<=6;n++){
      const row=fact(n,{finishedAt:n===6?"2026-04-01T00:00:00Z":"2026-03-31T00:00:00Z"});
      store.facts.set(row.matchId,row);
    }
    const service=new RankedSeasonV2(store,new Map());
    const month=()=>service.period("2026-03","a",now);
    const original=await month();
    expect(original.award?.id).toBe("2026-03:tier");
    expect(await month()).toEqual(original);
    expect((await service.period("7","a",now)).me.wins).toBe(6);
    const submit=(actor:string,staff:boolean,action:string,version:number)=>review(store,actor,staff,
      {matchId:"000001",version,action,reason:"details"});
    await expect(submit("c",false,"appeal",0)).rejects.toThrow();
    await expect(submit("a",false,"void",0)).rejects.toThrow();
    await submit("ref",true,"hold",0);
    expect((await month()).award).toBeNull();
    await expect(submit("ref",true,"restore",0)).rejects.toThrow();
    const rows=await submit("b",false,"appeal",1);
    expect(JSON.stringify(rows)).not.toContain("details");
    await submit("ref",true,"void",2);
    expect((await month()).me.wins).toBe(4);
    await submit("ref",true,"restore",3);
    expect(await month()).toEqual(original);
    expect(store.facts.size).toBe(6);
  });
  it("resets at UTC month boundaries including year change", () => {
    expect(seasonBounds(new Date("2026-12-31T23:59:59Z"))).toEqual({
      season: "2026-12", start: "2026-12-01T00:00:00.000Z", end: "2027-01-01T00:00:00.000Z",
    });
  });
  it("ignores duplicate, casual, private, recovery and past results", () => {
    const scores = new Standings(bounds.season);
    scores.record(fact(1));
    scores.record(fact(1));
    scores.record(fact(2, { mode: "casual" }));
    scores.record(fact(3, { mode: "private" }));
    scores.record(fact(4, { finishReason: "recovery_timeout" }));
    scores.record(fact(5, { finishedAt: bounds.end }));
    expect(scores.rating("a")).toBe(1516);
    scores.record(fact(6, { winnerSeat: null }));
    expect(scores.rating("a") + scores.rating("b")).toBe(3000);
    expect(scores.board("b").me.draws).toBe(1);
    expect(scores.board("c").me.rank).toBe(0);
  });
  it("rebuilds across pages, late receipts and simultaneous requests", async () => {
    const store = new InMemoryMatchStoreV2();
    for (let i = 1; i <= 205; i++) {
      const result = fact(i, { winnerSeat: i % 2 ? 1 : 0 });
      store.facts.set(result.matchId, result);
    }
    const service = new RankedSeasonV2(store, new Map());
    const [first, second] = await Promise.all([service.standings(), service.standings()]);
    expect(first).toBe(second);
    expect(first.board("a").me).toMatchObject({ wins: 102, losses: 103 });
    const late = fact(0);
    store.facts.set(late.matchId, late);
    service.finished(late);
    expect((await service.standings()).board("a").me.wins).toBe(103);
  });

  it("counts both seats once, hides small samples, and keeps unclassified slots in the denominator", () => {
    const colors = new Map([["red-print", { number: "red", color: 1 }], ["blue-print", { number: "blue", color: 3 }]]);
    const scores = new Standings(bounds.season, colors);
    const players = fact(1).players.map((player, seat) => ({
      ...player,
      deckSnapshot: {
        mainDeck: seat ? [...Array(25).fill("blue-print"), ...Array(25).fill("red-print")] : Array(50).fill("red-print"),
        rushDeck: ["not-a-main-deck-color"],
      },
    })) as MatchFactV2["players"];
    for (let i = 1; i <= 10; i++) scores.record(fact(i, { players, winnerSeat: i <= 6 ? 0 : 1 }));
    scores.record(fact(10, { players }));
    scores.record(fact(11, { players, mode: "private" }));
    scores.record(fact(12, { players, finishReason: "recovery_timeout" }));
    scores.record(fact(13, { players, winnerSeat: null }));
    const olderPrint = { ...players[0], deckSnapshot: { ...players[0].deckSnapshot, mainDeck: Array(50).fill("old-print") } };
    scores.record(fact(14, { players: [olderPrint, players[1]], winnerSeat: null }));
    expect(scores.board("a").environment).toEqual({
      matches: 12, totalAppearances: 24, classifiedAppearances: 23, minimumDecided: 10,
      rows: [
        { id: "unclassified", name: { zh: "未识别体系", en: "Unclassified", th: "ไม่ทราบสายเด็ค" },
          colorVariants: [{ colors: [1, 3], appearances: 12 }, { colors: [1], appearances: 11 }],
          appearances: 23, decided: 20, playRate: 23 / 24, winRate: 0.5 },
      ],
    });
    const small = new Standings(bounds.season, colors);
    small.record(fact(1, { players }));
    expect(small.board("a").environment.rows.every(row => row.winRate === null)).toBe(true);
  });

  it("classifies real prints by card packages, distinguishing same-color builds and ignoring reprint differences", async () => {
    const catalog = await loadCardCatalog();
    const prints = rankedPrintsV2(catalog);
    const signatureCards = new Set(rankedArchetypesV2.flatMap(({ cores, support }) => [...cores, ...support]));
    const canonical = new Set([...prints.values()].map(print => print.number));
    for (const number of signatureCards) expect(canonical, number).toContain(number);
    const deck = (color: number, numbers: readonly string[]) => {
      const options = [...prints];
      const signatures = numbers.map(number => catalog.cards.find(card => card.card_no === number && card.attribute === color)!.id);
      const filler = new Map<string, string>();
      for (const [id, print] of options) {
        if (print.color === color && !signatureCards.has(print.number)) filler.set(print.number, id);
      }
      return [...signatures, ...filler.values()].flatMap(id => [id, id, id]).slice(0, 50);
    };
    const armor = ["SD01-001", "SD01-002", "SD01-009", "SD01-003", "SD01-004", "SD01-007"];
    const thor = ["BP02-001", "BP01-003", "BP02-002", "SD01-003", "SD01-007", "SD01-014"];
    const ultron = ["SD02-001", "SD02-002", "SD02-010", "SD02-005", "SD02-008", "SD02-009"];
    const web = ["SP01-021", "SP01-022", "SP01-033", "SP01-025", "SP01-026", "SP01-029"];
    for (const [color, numbers, id] of [[1, armor, "iron-man-armor"], [1, thor, "thor-power-drain"],
      [2, ultron, "ultron-machine"], [2, web, "web-attachments"]] as const) {
      expect(classifyRankedDeckV2(deck(color, numbers), prints)).toMatchObject({ id, colors: [color] });
    }
    for (const [set, id] of [["sd01", "iron-man-armor"], ["sd02", "ultron-machine"],
      ["sd03", "avengers-response"], ["sd04", "quantum-maneuvers"]] as const) {
      const path = new URL(`../../public/precon_${set}.json`, import.meta.url);
      const { cards } = JSON.parse(await readFile(path, "utf8")) as { cards: string[] };
      expect(classifyRankedDeckV2(cards, prints)?.id, set).toBe(id);
    }
    const red = deck(1, armor);
    const armorReprint = catalog.cards.find(card => card.card_no === "LP01-001")!.id;
    const original = red[0];
    expect(classifyRankedDeckV2(red.map(id => id === original ? armorReprint : id), prints))
      .toEqual(classifyRankedDeckV2(red, prints));
    expect(classifyRankedDeckV2(deck(1, ["BP02-001"]), prints)?.id).toBe("unclassified");
    expect(classifyRankedDeckV2(deck(1, [...new Set([...armor, ...thor])]), prints)?.id).toBe("hybrid");
    expect(classifyRankedDeckV2(red.slice(1), prints)).toBeNull();
    const standings = new Standings(bounds.season, prints);
    const seat = (index: 0 | 1, mainDeck: string[]) => ({
      ...fact(1).players[index], deckSnapshot: { mainDeck, rushDeck: [] },
    });
    standings.record(fact(1, { players: [seat(0, red), seat(1, deck(1, thor))] }));
    expect(standings.board("a").environment.rows).toMatchObject([
      { id: "iron-man-armor", colorVariants: [{ colors: [1], appearances: 1 }], playRate: 0.5, winRate: null },
      { id: "thor-power-drain", colorVariants: [{ colors: [1], appearances: 1 }], playRate: 0.5, winRate: null },
    ]);
  });

  it("rebuilds the same season from compact deck classifications without the original lists", async () => {
    const prints = rankedPrintsV2(await loadCardCatalog());
    const { cards } = JSON.parse(await readFile(new URL("../../public/precon_sd01.json", import.meta.url), "utf8"));
    const before = fact(1);
    for (const player of before.players) player.deckSnapshot = { mainDeck: cards, rushDeck: [] };
    const compact = structuredClone(before);
    for (const player of compact.players) {
      player.rankedDeck = classifyRankedDeckV2(player.deckSnapshot.mainDeck, prints);
      player.deckSnapshot = { mainDeck: [], rushDeck: [] };
    }
    const original = new Standings(bounds.season, prints);
    original.record(before);
    const restored = new Standings(bounds.season);
    restored.record(compact);
    expect(restored.board("a")).toEqual(original.board("a"));
  });
});

it("broadcasts only valid ranked streaks, streak breakers and promotions; replays decisions",async()=>{
  const store=new InMemoryMatchStoreV2();
  const service=new RankedSeasonV2(store,new Map());
  for(let n=1;n<=8;n++){
    const row=fact(n,n===7?{mode:"casual"}:n===8?{winnerSeat:1}:{});
    store.facts.set(row.matchId,row);
  }
  const news=await service.feed(defaults);
  expect(news.items.map(x=>[x.kind,x.count])).toEqual([["breaker",6],["streak",6],["streak",5]]);
  expect(news.items[0]).toMatchObject({name:"B",opponent:"A"});
  expect(JSON.stringify(news)).not.toMatch(/userId|matchId/);
  await review(store,"judge",true,{matchId:"000006",action:"void",version:0,reason:"test"});
  service.invalidate();
  expect((await service.feed(defaults)).items[0].count).toBe(5);
  expect((await service.feed({...defaults,enabled:false})).items).toEqual([]);
  expect((await service.feed({...defaults,tier:4})).items).toEqual([]);
  for(let n=9;n<89;n++)service.finished(fact(n));
  expect((await service.feed({...defaults,tier:4})).items).toHaveLength(5);
});

describe("season scheduling",()=>{
  const now=new Date("2026-12-25T00:00:00Z");
  const read=(p=initialPolicy())=>seasonOverview(p,{active:0,queued:0},false,now);
  const start=initialPolicy();
  const base={revision:0,month:"2026-12",window:read().currentWindow};
  const rules={...read().current,initial:1800,name:"Winter",placement:1,factor:40,actionMs:45000};
  const draft=reviseSeason(start,{...base,window:read().nextWindow,action:"draft",rules},read()).next;
  const schedule={...base,action:"schedule",revision:1,confirm:"2027-01"};
  const booked=reviseSeason(draft,schedule,read(draft)).next;
  it("keeps drafts inert, confirms the month, cancels and restores without losing edits",()=>{
    expect(rulesFor(draft.seasons,"2027-01").initial).toBe(1500);
    expect(()=>reviseSeason(draft,{...schedule,confirm:"2026-12"},read(draft))).toThrow();
    expect(()=>reviseSeason(draft,{...schedule,revision:0},read(draft))).toThrow();
    expect(()=>reviseSeason(draft,schedule,seasonOverview(draft,{active:0,queued:0},false,new Date("2027-01-01Z")))).toThrow();
    expect(read(booked)).toMatchObject({current:{initial:1500},scheduled:true,next:rules});
    const cancelled=reviseSeason(booked,{...base,revision:2,action:"cancel"},read(booked)).next;
    expect(read(cancelled)).toMatchObject({scheduled:false,drafted:true,next:rules});
    expect(rulesFor(cancelled.seasons,"2027-01").initial).toBe(1500);
    expect(rulesFor(booked.seasons,"2027-02")).toEqual({...rules,name:""});
  });
  it("uses the booked Elo and placement rules in the new month and preserves the previous month",async()=>{
    const store=new InMemoryMatchStoreV2();
    for(const [i,end] of ["2026-12-31T23:59:59.999Z","2027-01-01T00:00:00.000Z"].entries()){
      const f=fact(i,{finishedAt:end});store.facts.set(f.matchId,f);
    }
    const service=new RankedSeasonV2(store,new Map());
    service.configure(booked.seasons);
    const jan=new Date("2027-01-02T00:00:00Z");
    expect((await service.period("2026-12","a",jan)).me).toMatchObject({points:1516,remaining:4});
    expect((await service.period("2027-01","a",jan)).me).toMatchObject({points:1820,remaining:0,tier:"大师"});
  });
  it("locks scores for queue, live games and existing results, keeping time limits editable",()=>{
    for(const [active,queued,played] of [[1,0,false],[0,1,false],[0,0,true]] as const){
      const state=seasonOverview(start,{active,queued},played,now);
      expect(()=>reviseSeason(start,{...base,action:"current",rules},state)).toThrow("LOCKED");
      expect(reviseSeason(start,{...base,action:"current",rules:{...state.current,actionMs:60000}},state)
        .next.seasons.versions[base.month].rules.actionMs).toBe(60000);
    }
    for(const invalid of [{gold:1800},{actionMs:9000},{factor:0},{placement:21},{initial:-1},{name:"a".repeat(33)}]){
      expect(()=>reviseSeason(start,{...base,window:read().nextWindow,action:"draft",rules:{...rules,...invalid}},read())).toThrow();
    }
  });
  it("supports arbitrary cutovers, an open-ended next season and canonical, disjoint historical windows",async()=>{
    const window={startsAt:"2026-12-26T04:30:00.000Z",endsAt:null};
    const saved=reviseSeason(start,{...base,action:"draft",window,rules},read()).next;
    expect(read(saved).cutover).toBe("2027-01-01T00:00:00.000Z");
    const next=reviseSeason(saved,schedule,read(saved)).next;
    expect(read(next).cutover).toBe(window.startsAt);
    const store=new InMemoryMatchStoreV2();
    const service=new RankedSeasonV2(store,new Map());
    service.configure(next.seasons);
    for(const [i,finishedAt] of ["2026-12-26T04:29:59.999Z",window.startsAt,"2027-03-01T00:00:00.000Z"].entries()){
      const f=fact(i,{finishedAt});store.facts.set(f.matchId,f);
    }
    const later=new Date("2027-04-01Z");
    expect(service.active(later)).toBe("2027-01");
    expect((await service.period("2026-12","a",later)).me.wins).toBe(1);
    expect((await service.period("2027-01","a",later)).me.wins).toBe(2);
    await expect(service.period("2027-02","a",later)).rejects.toThrow();
    expect(read(reviseSeason(next,{...base,action:"cancel",revision:2},read(next)).next).cutover).toBe(read().cutover);
  });
  it("pauses in the gap, rejects retroactive starts, invalid ordering and expired bookings",()=>{
    const window={startsAt:"2027-02-02T03:00:00.000Z",endsAt:"2027-03-01T00:00:00.000Z"};
    const saved=reviseSeason(start,{...base,action:"draft",window,rules},read()).next;
    const plan=reviseSeason(saved,schedule,read(saved)).next.seasons;
    const service=new RankedSeasonV2(new InMemoryMatchStoreV2(),new Map());
    service.configure(plan);
    const gap=new Date("2027-01-30Z");
    expect(service.active(gap)).toBeNull();
    const owner={...start,revision:2,seasons:plan};
    const inspect=()=>seasonOverview(owner,{active:0,queued:0},false,gap);
    const cancelled=reviseSeason(owner,{...base,revision:2,action:"cancel"},inspect()).next;
    expect(seasonOverview(cancelled,{active:0,queued:0},false,gap)).toMatchObject({drafted:true,month:"2026-12",automatic:false});
    expect(service.active(new Date(window.startsAt))).toBe("2027-01");
    expect(service.active(new Date(window.endsAt))).toBeNull();
    for(const startsAt of [now.toISOString(),window.endsAt,"bad"]){
      expect(()=>reviseSeason(start,{...base,action:"draft",window:{...window,startsAt},rules},read())).toThrow();
    }
    expect(()=>reviseSeason(start,{...base,action:"current",window,rules},read())).toThrow("INVALID_WINDOW");
    const manual=reviseSeason(start,{...base,action:"current",rules,window:{...base.window,endsAt:null}},read()).next;
    const expired=reviseSeason(manual,{...base,revision:1,action:"draft",window,rules},read(manual)).next;
    const late=seasonOverview(expired,{active:0,queued:0},false,new Date(window.startsAt));
    expect(()=>reviseSeason(expired,{...schedule,revision:2},late)).toThrow("INVALID_WINDOW");
  });
  it("does not stop automatic months for rule-only edits and checks persisted plans",async()=>{
    const {seasonPlanSchema}=await import("../src/matchmaking/seasonPlan.js");
    const edited=reviseSeason(start,{...base,action:"current",rules},read()).next;
    const later=new Date("2027-05-25T11:20:00Z");
    const state=seasonOverview(edited,{active:0,queued:0},false,later);
    expect(state).toMatchObject({automatic:true,month:"2027-05",current:{initial:1800}});
    const updated=reviseSeason(edited,{revision:1,month:state.month,window:state.currentWindow,action:"current",rules},state).next;
    expect(seasonPlanSchema.parse(updated.seasons)).toEqual(updated.seasons);
    expect(seasonPlanSchema.parse(booked.seasons)).toEqual(booked.seasons);
    expect(seasonPlanSchema.parse(draft.seasons)).toEqual(draft.seasons);
  });
  it("refreshes cached ratings and promotion broadcasts together",async()=>{
    const store=new InMemoryMatchStoreV2();
    const service=new RankedSeasonV2(store,new Map());
    expect((await service.standings()).rating("a")).toBe(1500);
    service.configure({versions:{[bounds.season]:{automatic:false,rules,startsAt:bounds.start,endsAt:bounds.end}},draft:null});
    const f=fact(1);store.facts.set(f.matchId,f);
    expect((await service.feed(defaults)).items[0]?.kind).toBe("promotion");
    expect((await service.standings()).rating("a")).toBe(1820);
  });
});
