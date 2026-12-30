import type { BroadcastRules, SiteAccess, SitePolicy } from "@hero-rush/protocol";
import { z } from "zod";

const hour = 3600000;
const hours = z.number().int().min(1).max(168);
const threshold = z.number().int().min(2).max(100);
const rules = z.object({
  enabled:z.boolean(), promotion:z.boolean(), streak:z.boolean(), breaker:z.boolean(),
  streakMin:threshold, breakerMin:threshold, tier:z.number().int().min(0).max(4),
  delay:z.number().int().min(0).max(120), duration:z.number().int().min(5).max(120),
  interval:z.number().int().min(3).max(600),
}).strict();

export const defaults:BroadcastRules = {enabled:true,promotion:true,streak:true,breaker:true,
  streakMin:5,breakerMin:5,tier:0,delay:3,duration:16,interval:15};
export function initialPolicy():SitePolicy {
  return {revision:0,notice:"",estimate:null,schedule:null,seasons:{versions:{},draft:null},broadcast:{...defaults}};
}

export function revise(current:SitePolicy,input:Record<string,unknown>,reason:string,now=Date.now()) {
  if(input.revision!==current.revision) throw Error("STALE_POLICY");
  const next={...current,revision:current.revision+1};
  const enabled=input.enabled;
  if(input.action==="broadcast"){
    next.broadcast=rules.parse(input.broadcast);
    if(next.broadcast.enabled!==enabled)throw Error();
    return {next,label:"更新排位广播"};
  }
  if(input.action==="immediate"){
    if(Boolean(current.notice)===enabled)throw Error();
    next.notice=enabled?reason:"";
    next.estimate=enabled?now+hours.parse(input.hours)*hour:null;
    return {next,label:enabled?"开启即时维护":"解除即时维护"};
  }
  if(input.action!=="schedule")throw Error();
  if(enabled){
    const start=z.number().int().gt(now).max(now+366*24*hour).parse(input.start);
    const end=z.number().int().gt(start).max(start+168*hour).parse(input.end);
    next.schedule={start,end,hours:hours.parse(input.hours),message:reason};
  } else {
    if(!current.schedule)throw Error();
    next.schedule=null;
  }
  return {next,label:enabled?"预约维护":"取消预约维护"};
}

export function accessAt(policy:SitePolicy, now=Date.now()):SiteAccess {
  if(policy.notice)return {now,phase:"immediate",notice:policy.notice,message:policy.notice,estimate:policy.estimate};
  const plan=policy.schedule;
  if(!plan || now>=plan.end || now<plan.start-plan.hours*hour)return {now,phase:"open",notice:"",message:""};
  const {start,end,message}=plan;
  const lock=start-hour;
  return {now,phase:now>=start?"active":"scheduled",start,end,message,lock,notice:now>=lock?message:""};
}
