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
  {id:"opening",label:"调度",goal:"选中至少一张起手牌并确认调度。",setup:[],event:"MULLIGAN_SUBMITTED"},
  {id:"call",label:"号召",goal:"将手牌的钢铁侠号召到先锋区。",setup:[...open,place("hand")],event:"CHARACTER_SUMMONED"},
  {id:"deploy",label:"基地部署",goal:"把手牌背面部署进基地并抽卡。",setup:[...open,place("hand")],event:"BASE_DEPLOYED"},
  {id:"move",label:"战基移动",goal:"把基地中明置的钢铁侠移至战区。",setup:[...open,place("baseCards")],event:"BATTLE_BASE_MOVED"},
  {id:"layout",label:"战区调整",goal:"将侧翼钢铁侠调至先锋区，确认布局。",setup:[...open,place("flankLeft"),
    {kind:"GAME",actor:0,command:{type:"END_ACTION_PHASE"}}],event:"BATTLE_LAYOUT_SUBMITTED"},
  {id:"breach",label:"破绽决胜",goal:"确认布局并进攻破绽，再让双方跳过应对，拿下第九分。",setup:[...battle,gm({op:"timeline",actor:0,count:8}),attack],event:"BREACH_HIT"},
  {id:"response",label:"应对",goal:"确认布局并声明攻击破绽，防守方跳过后，应对起动基地的肉搏特化，结附给进攻角色。",
    setup:[...battle,place("baseCards","SD01-016-R"),attack],event:"CARD_ATTACHED"},
  {id:"attach",label:"结附",goal:"起动手牌的红房魅影，结附给先锋区的人类角色。",
    setup:[...battle,place("hand","SD01-010-R")],event:"CARD_ATTACHED"}
] as const satisfies readonly {id:string;label:string;goal:string;setup:readonly Payload[];event:GameEventV2["type"]}[];
export type Puzzle=typeof puzzles[number];
export function solved(p:Puzzle,events:GameEventV2[],vanguard:boolean){
  return events.some(e=>e.type===p.event && (e.type!=="MULLIGAN_SUBMITTED" || e.replacedCount>0)
    && (e.type!=="CHARACTER_SUMMONED" || e.destination==="vanguard")
    && (e.type!=="BATTLE_LAYOUT_SUBMITTED" || vanguard));
}
