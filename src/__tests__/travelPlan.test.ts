import { expect, it } from "vitest";
import type { BattleViewV2, VisibleCardV2 } from "@hero-rush/game-core";
import { impactProfile } from "../features/battle/presentation/impactProfile";
import { travelPlan } from "../features/battle/presentation/travelPlan";
import { battleCue } from "../features/battle/presentation/battleCues";
import { cardFrames, durationMs } from "../features/battle/presentation/battleMotion";

function frame(revision: number) {
  const players = [0,1].map(() => ({ hand: [], baseCards: [], baseCovered: [], retreat: [], void: [], field: { rear: [] } }));
  return { matchId:"room", revision, players, viewer:0, flow:{kind:"ACTION"} } as unknown as BattleViewV2;
}
const card = (instanceId: string) => ({ instanceId } as VisibleCardV2);

it("routes public transfers by instance, including simultaneous retreat and summon", () => {
  const a = frame(0), b = frame(1);
  a.players[0].hand.push(card("hero"));
  a.players[0].field.rear.push(card("cost"));
  b.players[0].field.rear.push(card("hero"));
  b.players[0].retreat.push(card("cost"));
  expect(travelPlan(a,b,[{ type:"CHARACTER_SUMMONED", actor:0, cardId:"hero" }]).flights)
    .toMatchObject([{from:{area:"rear"},to:{area:"retreat"},back:false},{from:{area:"hand"},to:{area:"rear"},back:false}]);
  expect(travelPlan(b,a,[]).flights).toEqual([]);
  expect(travelPlan(a,{...b, matchId:"other"},[]).flights).toEqual([]);
});

it("does not identify hidden deployments, even if a source event contains private data", () => {
  const a = frame(0), b = frame(1);
  b.players[1].baseCoveredCount = 1;
  const plan = travelPlan(a,b,[{ type:"BASE_DEPLOYED", actor:1, cardId:"private", drawnCount:1 }]);
  expect(plan.flights).toMatchObject([{back:true,to:{area:"base"}},{back:true,to:{area:"hand"}}]);
  expect(JSON.stringify(plan)).not.toContain("private");
});

it("only shuffles after an exchange and staggers visible replacements", () => {
  const a = frame(0), b = frame(1);
  b.players[0].hand.push(card("A"),card("B"));
  const event = {type:"MULLIGAN_SUBMITTED",actor:0,replacedCount:2};
  expect(travelPlan(a,b,[event])).toMatchObject({shuffles:[0], flights:[
    {back:true,to:{area:"deck"}},{delay:300,to:{id:"A"}},{delay:405,to:{id:"B"}},
  ]});
  expect(travelPlan(a,b,[{...event,replacedCount:0}])).toEqual({flights:[],shuffles:[]});
});

it("aims towards a character or an open zone and holds before returning", () => {
  const attack = {type:"ATTACK_DECLARED",actor:1,attackerId:"A"};
  const aim = (target: object) => battleCue([{...attack,target}],frame(0),frame(1),false);
  expect(aim({kind:"character",cardId:"B"})).toMatchObject({target:"B"});
  expect(aim({kind:"breach",zone:"rear"})).toMatchObject({breachZone:"rear"});
  const frames = cardFrames({kind:"attack",x:0,y:0,rotation:0,trail:{angle:0,length:400}},true)!;
  expect(Number.parseFloat(String(frames[1].translate))).toBeLessThan(-10);
  const drive = (Number(frames[2].offset) - Number(frames[1].offset)) * durationMs.attack;
  const hold = (Number(frames[3].offset) - Number(frames[2].offset)) * durationMs.attack;
  expect(drive).toBeLessThan(90);
  expect(hold).toBeGreaterThanOrEqual(65);
  expect(frames[2].translate).toBe("62px 0px");
  expect(frames[2].translate).toBe(frames[3].translate);
  expect(frames[4].translate).toBe("0px 0px");
});

it("keeps transfers on a shared practice table but clears them on a private seat change", () => {
  const a = frame(0), b = frame(1);
  a.players[0].hand.push(card("hero"));
  b.players[0].baseCards.push(card("hero"));
  b.viewer = 1;
  expect(travelPlan(a,b,[]).flights).toEqual([]);
  expect(travelPlan(a,b,[],true).flights).toHaveLength(1);
});

it("still animates an anonymous deployment beside an existing cover", () => {
  const a = frame(0), b = frame(1);
  for (const view of [a,b]) view.players[0].baseCovered.push(card("prior"));
  const event = {type:"BASE_DEPLOYED",actor:0,drawnCount:0};
  expect(travelPlan(a,b,[event]).flights).toMatchObject([{back:true,to:{area:"base"}}]);
  a.players[0].hand.push(card("next"));
  b.players[0].baseCovered.push(card("next"));
  expect(travelPlan(a,b,[event]).flights).toHaveLength(1);
});

it("uses the public effective power at entry and the attacker snapshot at declaration", () => {
  const a = frame(0), b = frame(1);
  a.players[0].hand.push({...card("unit"),power:1000,effectivePower:1000});
  b.players[0].field.rear.push({...card("unit"),power:1000,effectivePower:4500});
  const summon = {type:"CHARACTER_SUMMONED",actor:0,cardId:"unit",destination:"rear"};
  expect(battleCue([summon],a,b,false)).toMatchObject({kind:"summon",power:4500});
  expect(travelPlan(a,b,[summon]).flights[0].power).toBe(4500);
  const attack = {type:"ATTACK_DECLARED",actor:0,attackerId:"unit"};
  const combat = {attacker:{cardId:"unit",seat:0,power:6500}} as BattleViewV2["combat"];
  expect(battleCue([attack],b,{...b,combat},false)).toMatchObject({kind:"attack",power:6500});
  expect(battleCue([attack],b,b,false)).toMatchObject({power:4500});
});

it("never derives visible impact strength from a face-down deployment or a hidden source", () => {
  const a = frame(0), b = frame(1);
  const hidden = {...card("hidden"),power:6500,effectivePower:6500};
  a.players[0].hand.push(hidden);
  b.players[0].baseCovered.push(hidden);
  const event = {type:"BASE_DEPLOYED",actor:0,drawnCount:0};
  expect(travelPlan(a,b,[event]).flights[0]).not.toHaveProperty("power");
  expect(battleCue([event],a,b,true)).not.toHaveProperty("power");
  expect(battleCue([{type:"CHARACTER_PLACED",actor:0,cardId:"hidden"}],a,b,true)).not.toHaveProperty("power");
});

it("scales charge, contact hold and entry with bounded impact strength", () => {
  const tiers = [1000,3500,5000,6500].map(power => impactProfile(power)!);
  expect(tiers.map(p => p.tier)).toEqual(["light","medium","heavy","massive"]);
  for (const [i,p] of tiers.entries()) {
    const frames = cardFrames({kind:"attack",x:0,y:0,rotation:0,impact:p,trail:{length:400,angle:0}},true)!;
    expect(parseFloat(String(frames[2].translate))).toBeCloseTo(p.thrust);
    const hold = (Number(frames[3].offset) - Number(frames[2].offset)) * p.attackMs;
    expect(hold).toBeCloseTo(.18*p.attackMs);
    if (!i) continue;
    for (const key of ["summonMs","attackMs","flightMs","windup","thrust","size"] as const) {
      expect(p[key]).toBeGreaterThan(tiers[i-1][key]);
    }
  }
  expect(impactProfile(99999)).toEqual(impactProfile(7500));
  expect(impactProfile(undefined)).toBeUndefined();
});

it("stages the two top discards before Grappling Arrow draws, even for a hidden deck", () => {
  const a=frame(1), b=frame(2);
  a.players[0].deckCount=30; b.players[0].deckCount=27;
  b.players[0].retreat.push(card("d1"),card("d2")); b.players[0].hand.push(card("fresh"));
  const {flights}=travelPlan(a,b,[{type:"CARDS_DISCARDED",cardIds:["d1","d2"]},{type:"TURN_CARDS_DRAWN",actor:0,count:1}]);
  expect(flights).toMatchObject([
    {from:{area:"deck"},to:{area:"retreat"},back:true,delay:0},
    {from:{area:"deck"},to:{area:"retreat"},back:true,delay:105},
    {from:{area:"deck"},to:{area:"hand"},delay:390}
  ]);
});

it("animates a discard once per card and never locates a hidden hand by ID", () => {
  const a=frame(1), b=frame(2);
  a.players[0].hand.push(card("own"));
  b.players[0].retreat.push(card("own")); b.players[1].retreat.push(card("other"));
  for(const type of ["CARDS_DISCARDED_TO_LIMIT","CARDS_DISCARDED"]){
    const {flights}=travelPlan(a,b,[{type,cardIds:["own"]},{type,cardIds:["other"]}]);
    expect(flights).toHaveLength(2);
    expect(flights[0]).toMatchObject({from:{area:"hand",id:"own"},back:false});
    expect(flights[1].from).toEqual({area:"hand",seat:1});
    expect(flights[1].back).toBe(true);
  }
});
