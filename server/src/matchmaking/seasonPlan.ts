import type {SeasonPlan,SeasonRules,SeasonOverview,SitePolicy} from "@hero-rush/protocol";
import {effectNumberV2,type CardDatabase} from "@hero-rush/game-core";
import {z} from "zod";
import {rankedActionLimitMs} from "../game/ThinkingClockV2.js";
import {asWindow,following,proposedWindow,seasonBounds} from "./seasonCalendar.js";
export {seasonBounds} from "./seasonCalendar.js";

export const defaultSeason:SeasonRules = {name:"",initial:1500,factor:32,placement:5,gold:1500,diamond:1600,master:1700,actionMs:120000,restrictions:[]};
const month = z.string().regex(/^20\d\d-(0[1-9]|1[0-2])$/);
const points = z.number().int().min(1).max(9999);
const restriction=z.object({
  cardNo:z.string().min(1).max(32),maxCopies:z.number().int().min(0).max(8),reason:z.string().trim().max(500)
}).strict();
const schema = z.object({
  name:z.string().trim().max(32).regex(/^[^\x00-\x1f\x7f]*$/),
  initial:points,factor:z.number().int().min(1).max(100),placement:z.number().int().min(1).max(20),
  gold:points,diamond:points,master:points,
  restrictions:z.array(restriction),
  actionMs:z.number().int().min(0).max(3600000).refine(v=>v===0||v>=10000)
}).strict().refine(r=>r.gold<r.diamond && r.diamond<r.master);
const stamp=z.iso.datetime({precision:3}).refine(s=>s.startsWith("20"));
const windowSchema=z.object({startsAt:stamp,endsAt:stamp.nullable()}).strict();
const ordered=(w:z.infer<typeof windowSchema>)=>!w.endsAt||w.startsAt<w.endsAt;
const version=windowSchema.extend({rules:schema});
export const seasonPlanSchema = z.object({
  versions:z.record(month,version.extend({automatic:z.boolean()}).refine(ordered)),
  draft:version.extend({month}).refine(ordered).nullable()
}).strict().refine(plan=>{
  const keys=Object.keys(plan.versions).sort();
  return keys.every((k,i)=>!i || ((following(keys[i-1])===k||plan.versions[keys[i-1]].automatic) &&
    plan.versions[keys[i-1]].startsAt<plan.versions[k].startsAt));
});

export function validateRestrictions(rules:SeasonRules,catalog?:CardDatabase){
  if(!rules.restrictions.length)return;
  if(!catalog)throw Error("INVALID_RESTRICTION");
  const cards=new Map(catalog.cards.map(c=>[c.card_no,c]));
  const seen=new Set<string>();
  for(const r of rules.restrictions){
    const no=effectNumberV2(r.cardNo);
    const card=cards.get(no);
    if(!card||no!==r.cardNo||r.maxCopies>=(card.card_type===1?3:9))throw Error("INVALID_RESTRICTION");
    const key=card.card_type===1?card.name:no;
    if(seen.has(key))throw Error("INVALID_RESTRICTION");
    seen.add(key);
  }
}

export function rulesFor(plan:SeasonPlan,key:string):SeasonRules {
  const from=Object.keys(plan.versions).filter(k=>k<=key).sort().pop();
  if(!from)return {...defaultSeason,actionMs:rankedActionLimitMs()};
  const rules=plan.versions[from].rules;
  return from===key?rules:{...rules,name:""};
}
export function seasonOverview(policy:SitePolicy, traffic:{active:number;queued:number},played:boolean,now=new Date()):SeasonOverview{
  const plan=policy.seasons;
  const bounds=seasonBounds(now,plan);
  const month=bounds.season,nextMonth=following(month);
  const current=rulesFor(plan,month);
  const draft=plan.draft?.month===nextMonth?plan.draft:null;
  const scheduled=plan.versions[nextMonth];
  const candidate=scheduled??draft;
  const active=plan.versions[month];
  const currentWindow=active?{startsAt:active.startsAt,endsAt:active.endsAt}:asWindow(bounds);
  const nextWindow=candidate?{startsAt:candidate.startsAt,endsAt:candidate.endsAt}:proposedWindow(currentWindow.endsAt,now);
  return {revision:policy.revision,month,nextMonth,now:now.toISOString(),automatic:active?.automatic??true,currentWindow,nextWindow,
    cutover:asWindow(bounds).endsAt,current,next:candidate?.rules??{...current,name:""},
    drafted:!!draft,scheduled:!!scheduled,locked:played||!!traffic.active||!!traffic.queued,
    ...traffic,history:Object.keys(plan.versions).filter(k=>k<month).sort().reverse()};
}
const scoring=["initial","factor","placement","gold","diamond","master"] as const;
export function reviseSeason(policy:SitePolicy,input:Record<string,unknown>,state:SeasonOverview,catalog?:CardDatabase) {
  if(input.revision!==policy.revision || input.month!==state.month)throw Error("STALE_POLICY");
  const versions={...policy.seasons.versions};
  const {month,nextMonth,current,scheduled,drafted,now}=state;
  let draft=policy.seasons.draft;
  let label:string;
  switch(input.action){
    case "current":{
      const rules=schema.parse(input.rules);
      const window=windowSchema.parse(input.window);
      if(!ordered(window)||window.startsAt!==state.currentWindow.startsAt ||
        (state.cutover&&state.cutover<=now) || (window.endsAt && window.endsAt<=now) ||
        (scheduled && window.endsAt!==state.currentWindow.endsAt))throw Error("INVALID_WINDOW");
      if(state.locked && scoring.some(k=>rules[k]!==current[k]))throw Error("LOCKED");
      validateRestrictions(rules,catalog);
      versions[month]={...window,rules,automatic:state.automatic&&window.endsAt===state.currentWindow.endsAt};
      label="更新本季设置 "+month;
      break;
    }
    case "draft":{
      if(scheduled)throw Error("SCHEDULED");
      const window=windowSchema.parse(input.window);
      if(!ordered(window)||window.startsAt<=now)throw Error("INVALID_WINDOW");
      const rules=schema.parse(input.rules);
      validateRestrictions(rules,catalog);
      draft={month:nextMonth,rules,...window};
      label="保存下季草稿 "+nextMonth;
      break;
    }
    case "schedule":
      if(!drafted||scheduled||!draft||input.confirm!==nextMonth)throw Error("INVALID_SCHEDULE");
      if(draft.startsAt<=now)throw Error("INVALID_WINDOW");
      validateRestrictions(draft.rules,catalog);
      versions[month]??={...state.currentWindow,rules:current,automatic:state.automatic};
      versions[nextMonth]={automatic:false,rules:draft.rules,startsAt:draft.startsAt,endsAt:draft.endsAt};
      draft=null;
      label="预约切季 "+nextMonth;
      break;
    case "cancel":
      if(!scheduled)throw Error("NOT_SCHEDULED");
      draft={month:nextMonth,rules:state.next,...state.nextWindow};
      // A cancellation during a gap must not resurrect automatic seasons or erase this draft.
      if(state.currentWindow.endsAt && state.currentWindow.endsAt<=now)versions[month]={...versions[month],automatic:false};
      delete versions[nextMonth];
      label="撤销切季预约 "+nextMonth;
      break;
    default:throw Error("INVALID_ACTION");
  }
  return {label,next:{...policy,revision:policy.revision+1,seasons:{versions,draft}}};
}
