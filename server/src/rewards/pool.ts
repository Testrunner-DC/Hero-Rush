import type {Card} from "@hero-rush/game-core";
import type {CardUsageFactV2} from "../facts/matchFactsV2.js";

import {identity} from "./identity.js";
type Face=Pick<Card,"card_no"|"attribute"|"cost"|"feature"|"r"|"card_type"|"name"|"effect">;
export type Catalog=ReadonlyMap<string,Face>;
export type Play={day:string;opponent:string;actions:CardUsageFactV2[]};
type Count=(plays:Play[],cards:Catalog)=>number;
type Lane="day"|"campaign"|"tactics"|"explore";

const total=(action:CardUsageFactV2["action"],filter?:(c:Face)=>boolean):Count=>(plays,cards)=>{
  let sum=0;
  for(const p of plays)for(const a of p.actions){
    if(a.action!==action)continue;
    const face=cards.get(a.cardNo);
    if(!filter||face&&face.card_type===1&&filter(face))sum+=a.count;
  }
  return sum;
};
const distinct=(action:CardUsageFactV2["action"]):Count=>(plays,cards)=>{
  const seen=new Set<string>();
  for(const p of plays)for(const a of p.actions){
    const card=cards.get(a.cardNo);
    if(a.action===action&&card?.card_type===1)seen.add(identity(card));
  }
  return seen.size;
};
const colors=(...ids:number[])=>total("summon",c=>ids.includes(c.attribute));
const traits=(...ids:string[])=>total("summon",c=>!!c.feature?.split(",").some(id=>ids.includes(id)));
const battles:Count=plays=>plays.length;
const paired=(a:CardUsageFactV2["action"],b:CardUsageFactV2["action"]):Count=>
  plays=>plays.filter(p=>[a,b].every(k=>p.actions.some(item=>item.action===k))).length;
const levelLow=total("summon",c=>c.cost<=2);
const levelHigh=total("summon",c=>c.cost>=4);
const ranged=total("attack",c=>(c.r??1)>=2);
const basePower=total("attack",c=>c.r===1);
// Four families per daily tier keep a same-value replacement available even with three occupied slots.
const dailyPoints={
  attack:80, summon:80, base:80, combo:80,
  play:85, move:85, level:85, range:85,
  effect:90, roster:90, color:90, trait:90,
} as const;
const weeklyPoints={campaign:120,tactics:100,explore:90} as const;
type QuestArgs =
  | ["day",string,string,keyof typeof dailyPoints,number,Count]
  | [Exclude<Lane,"day">,string,string,string,number,Count];
function q(...[lane,id,title,family,goal,count]:QuestArgs){
  const points=lane==="day"?dailyPoints[family]:weeklyPoints[lane];
  return {lane,id,title,family,goal,count,points};
}

export const pool=[
  q("day","contact","初次交锋 · 完成对局","play",2,battles),
  q("day","attack","全线出击 · 宣告攻击","attack",5,total("attack")),
  q("day","summon","集结令 · 号召角色","summon",5,total("summon")),
  q("day","base","未雨绸缪 · 基地部署","base",3,total("deploy")),
  q("day","move","灵活换防 · 进行战基移动","move",2,total("move")),
  q("day","skill","把握时机 · 主动发动卡牌效果","effect",2,total("effect")),
  q("day","light","轻装上阵 · 号召原等级不高于 2 的角色","level",3,levelLow),
  q("day","heavy","强援登场 · 号召原等级至少为 4 的角色","level",1,levelHigh),
  q("day","ranged","远程支援 · 用原距离至少 R2 的角色宣告攻击","range",2,ranged),
  q("day","close","短兵相接 · 用原距离 R1 的角色宣告攻击","range",3,basePower),
  q("day","squad","各显所长 · 号召不同的角色卡","roster",4,distinct("summon")),
  q("day","relay","轮番上阵 · 用不同的角色卡宣告攻击","roster",3,distinct("attack")),
  q("day","warm","烈焰行动 · 号召红、黄或橙色角色","color",4,colors(1,2,6)),
  q("day","cool","潜伏行动 · 号召蓝、绿或紫色角色","color",4,colors(3,4,5)),
  q("day","earth","地球守卫 · 号召复仇者联盟或神盾局角色","trait",2,traits("2","7")),
  q("day","tech","科技前沿 · 号召机械或瓦坎达角色","trait",2,traits("3","5")),
  q("day","myth","跨界援军 · 号召阿斯加德或变种人角色","trait",2,traits("4","8")),
  q("day","setup","攻守兼备 · 同局完成基地部署和宣告攻击","combo",1,paired("deploy","attack")),

  q("campaign","journey","持续作战 · 完成对局","play",8,battles),
  q("campaign","days","常来切磋 · 不同日期完成对局","days",3,p=>new Set(p.map(x=>x.day)).size),
  q("campaign","rivals","群英会 · 对阵不同玩家","rivals",4,p=>new Set(p.map(x=>x.opponent)).size),
  q("campaign","initiative","稳步进军 · 同局号召并宣告攻击","combo",5,paired("summon","attack")),

  q("tactics","assault","连续攻势 · 宣告攻击","attack",24,total("attack")),
  q("tactics","support","后勤保障 · 基地部署","base",12,total("deploy")),
  q("tactics","adapt","机动战术 · 进行战基移动","move",6,total("move")),
  q("tactics","powers","掌握能力 · 主动发动卡牌效果","effect",8,total("effect")),
  q("tactics","build","积蓄力量 · 同局完成基地部署和号召","combo",4,paired("deploy","summon")),

  q("explore","lineup","百变阵容 · 号召不同的角色卡","roster",10,distinct("summon")),
  q("explore","veteran","精锐集结 · 号召原等级至少为 4 的角色","level",5,levelHigh),
  q("explore","distance","远程压制 · 用原距离至少 R2 的角色宣告攻击","range",10,ranged),
  q("explore","allies","联盟协作 · 号召复仇者联盟或神盾局角色","trait",10,traits("2","7")),
  q("explore","speed","快速铺场 · 号召原等级不高于 2 的角色","level",12,levelLow),
];
export type Quest=typeof pool[number];
