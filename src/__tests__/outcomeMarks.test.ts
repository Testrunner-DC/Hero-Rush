import { describe, expect, it } from "vitest";
import type { BattleViewV2, VisibleCardV2 } from "@hero-rush/game-core";
import { battleCue } from "../features/battle/presentation/battleCues";
import { cardFrames } from "../features/battle/presentation/battleMotion";
import { locateOutcomes, outcomeGroups } from "../features/battle/presentation/outcomeMarks";

const card = (instanceId:string):VisibleCardV2 => ({
  instanceId, definitionId:"test", effectivePower:3000, effectiveLevel:3, effectiveRange:1,
  power:3000,level:3,range:1,keywords:[],gainedKeywords:[],effectIds:[],
});
function frame(revision:number) {
  const side = (id:string) => ({field:{vanguard:[card(id)]},baseCards:[],baseCovered:[],void:[],hand:[],attackedCardIds:[]});
  return {
    players:[side("a"),side("b")], flow:{kind:"BATTLE_ATTACK"}, matchId:"test",revision,viewer:0,
    status:"playing",attachments:{},combat:{attacker:{cardId:"a",power:3000},distance:2,target:{kind:"character",zone:"rear"}},
  } as unknown as BattleViewV2;
}
const attack = {type:"ATTACK_DECLARED",actor:0,attackerId:"a",target:{kind:"character",cardId:"b"}};
const change = {type:"CARD_VALUE_CHANGED",sourceCardId:"a",targetCardId:"b",valueType:"power",delta:-8000};

describe("visible combat outcomes",()=>{
  it("shows net changes including expiry, silence and attachments even if the command also summons",()=>{
    const a=frame(0), b=frame(1);
    a.players[1].field.vanguard[0].keywords = ["combo"];
    const target = b.players[1].field.vanguard[0];
    target.effectivePower = 1500;
    target.effectiveRange = 3;
    target.effectiveLevel = 5;
    target.keywords = ["assault"];
    b.attachments.b = ["combined"];
    b.players[0].void.push(card("cut"));
    expect(outcomeGroups(a,b,[change,{type:"CHARACTER_SUMMONED"}])).toEqual([
      {seat:1,card:"b",changes:[
        {kind:"power",delta:-1500},{kind:"range",delta:2},{kind:"level",delta:2},
        {kind:"attachment",delta:1},{kind:"ability",keyword:"combo",delta:-1},{kind:"ability",keyword:"assault",delta:1},
      ]},
      {seat:0,changes:[{kind:"void",delta:1}]},
    ]);
    expect(outcomeGroups(b,frame(2),[])[0].changes[0]).toEqual({kind:"power",delta:1500});
    expect(JSON.stringify(outcomeGroups(a,b,[change]))).not.toContain("cut");
  });
  it("never emits a hidden identity, a nominal modifier without a change, or an expired lock",()=>{
    const a=frame(0), b=frame(1);
    b.players[0].baseCovered.push({...card("private"), effectivePower:5000});
    b.players[1].hand.push({...card("secret"), effectiveLevel:6});
    const lock = {type:"CARD_MOVE_FORBIDDEN",cardId:"b"};
    expect(outcomeGroups(a,b,[change,{...lock,cardId:"private"},{...lock,cardId:"secret"}])).toEqual([]);
    expect(outcomeGroups(a,b,[lock,{type:"TURN_EFFECTS_EXPIRED"}])).toEqual([]);
    expect(outcomeGroups(a,b,[lock,lock,{type:"CARD_ATTACK_FORBIDDEN",cardId:"b"}])).toEqual([
      {seat:1,card:"b",changes:[{kind:"moveLock",delta:-1},{kind:"attackLock",delta:-1}]},
    ]);
    expect(outcomeGroups(b,a,[lock])).toEqual([]);
    expect(outcomeGroups(a,{...b,matchId:"another"},[lock])).toEqual([]);
  });
  it("reads face-up arrivals only after reveal and does not mark departed units",()=>{
    const a=frame(0), b=frame(1);
    b.players[1].field.vanguard = [];
    b.players[0].baseCards.push({...card("new"),effectivePower:3500});
    expect(outcomeGroups(a,b,[change])).toEqual([{seat:0,card:"new",changes:[{kind:"power",delta:500}]}]);
  });
  it("coalesces repeated effects while preserving distinct sources and never marks a hidden source",()=>{
    const beat={type:"EFFECT_PRESENTED",sourceCardId:"b",definitionId:"test",effectId:"sample",actor:1,activation:"trigger"};
    const events=[beat,beat,{...beat,sourceCardId:"a",actor:0},{...beat,sourceCardId:"secret"}];
    const a=frame(0),b=frame(1);
    expect(outcomeGroups(a,b,events)).toMatchObject([
      {card:"b",changes:[{kind:"origin",activation:"trigger"}]},
      {card:"a",changes:[{kind:"origin",activation:"trigger"}]},
    ]);
    const result={...change,sourceCardId:"b",targetCardId:"a"};
    expect(battleCue([beat,beat,result],a,b,false)?.target).toBeUndefined();
    expect(battleCue([beat,result],a,b,false)).toMatchObject({target:"a",tint:"down"});
  });
  it("distinguishes second strikes from retargeting and never predicts a second score",()=>{
    const a=frame(0), b=frame(1);
    const style=()=>battleCue([attack],a,b,false)?.strike;
    expect(style()).toBe("ranged");
    a.players[0].field.vanguard[0].keywords=["combo","airRaid","quickAttack"];
    expect(style()).toBe("quick");
    expect(battleCue([{...attack,target:{kind:"breach",zone:"rear"}}],a,b,false)?.strike).toBe("airRaid");
    a.players[0].attackedCardIds.push("a");
    expect(style()).toBe("followUp");
    a.flow={kind:"BATTLE_TARGET",actor:0,attackerId:"a"};
    expect(style()).not.toBe("followUp");
    const hit={type:"BREACH_HIT",defender:1};
    expect(battleCue([hit],a,b,false)?.breach).toBe("through");
    expect(battleCue([{...hit,rushCount:2}],a,b,false)?.breach).toBe("double");
    const mark={kind:"attack",x:20,y:20,rotation:0,trail:{angle:0,length:320}} as const;
    const path=(strike?:"followUp"|"ranged"|"airRaid")=>cardFrames({...mark,strike},true)!;
    expect(path("ranged").every(frame=>parseFloat(String(frame.translate))<=0)).toBe(true);
    expect(path("followUp").length).toBeGreaterThan(path().length);
    expect(Math.max(...path("airRaid").map(frame=>Number(frame.scale)))).toBeGreaterThan(1.2);
  });
  it("locates projected values on a scaled board and hides missing targets",()=>{
    const board={
      clientWidth:800,getBoundingClientRect:()=>({left:12,top:18,width:400,height:300}),
      querySelectorAll:()=>[{dataset:{cardInstance:"b"},getBoundingClientRect:()=>({left:92,top:106,width:40,height:100})}],
    } as unknown as HTMLElement;
    const groups=outcomeGroups(frame(0),frame(1),[{type:"CARD_MOVE_FORBIDDEN",cardId:"b"}]);
    expect(locateOutcomes(board,groups,()=>240)).toMatchObject([{x:25,y:50,width:88,delay:240}]);
    expect(locateOutcomes(board,[{...groups[0],card:"gone"}])).toEqual([]);
  });
});
