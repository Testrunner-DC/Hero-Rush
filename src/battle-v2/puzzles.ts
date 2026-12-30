import type { GameEventV2 } from "@hero-rush/game-core";
import type { GmEdit,SandboxCommandPayloadV2Message as Payload } from "@hero-rush/protocol";
type Zone=Extract<GmEdit,{op:"place"}>["zone"];
const gm=(edit:GmEdit):Payload=>({kind:"GM",edit});
const place=(zone:Zone,definition="SD01-007-R")=>gm({op:"place",actor:0,zone,summon:false,source:{definition,count:1}});
const open:Payload[]=[{kind:"FINISH_MULLIGAN"},gm({op:"jump",actor:0,turn:3,phase:"ACTION"}),
  gm({op:"clear",actor:0,zone:"hand"}),gm({op:"clear",actor:1,zone:"hand"})];
const battle=[...open,place("vanguard")];
const attack=gm({op:"jump",actor:0,turn:3,phase:"BATTLE_START"});
export const puzzles=[
  {id:"opening",setup:[],event:"MULLIGAN_SUBMITTED"},
  {id:"deploy",setup:[...open,place("hand")],event:"BASE_DEPLOYED"},
  {id:"call",setup:[...open,place("hand")],event:"CHARACTER_SUMMONED"},
  {id:"move",setup:[...open,place("baseCards")],event:"BATTLE_BASE_MOVED"},
  {id:"attach",
    setup:[...battle,place("hand","SD01-010-R")],event:"CARD_ATTACHED"},
  {id:"layout",setup:[...open,place("flankLeft"),
    {kind:"GAME",actor:0,command:{type:"END_ACTION_PHASE"}}],event:"BATTLE_LAYOUT_SUBMITTED"},
  {id:"response",
    setup:[...battle,place("baseCards","SD01-016-R"),attack],event:"CARD_ATTACHED"},
  {id:"breach",setup:[...battle,gm({op:"timeline",actor:0,count:8}),attack],event:"BREACH_HIT"}
] as const satisfies readonly {id:string;setup:readonly Payload[];event:GameEventV2["type"]}[];
export type Puzzle=typeof puzzles[number];
export function solved(p:Puzzle,events:GameEventV2[],vanguard:string | undefined){
  return events.some(e=>e.type===p.event && (!("actor" in e) || e.actor===0) && (e.type!=="MULLIGAN_SUBMITTED" || e.replacedCount>0)
    && (e.type!=="CHARACTER_SUMMONED" || (e.destination==="vanguard" && e.summonKind==="action"))
    && (e.type!=="BATTLE_BASE_MOVED" || (e.from==="base" && e.destination!=="base" && !e.sourceCardId))
    && (e.type!=="CARD_ATTACHED" || e.hostCardId===vanguard)
    && (e.type!=="BATTLE_LAYOUT_SUBMITTED" || !!vanguard));
}
