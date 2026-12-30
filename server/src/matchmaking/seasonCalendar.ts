import type {SeasonPlan,SeasonWindow} from "@hero-rush/protocol";

// Month codes are stable season identifiers, including when two seasons start in one month.
export const openEnd="9999-12-31T23:59:59.999Z";
export function monthBounds(now:Date) {
  const start = new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),1));
  const end = new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth()+1,1));
  return {season:start.toISOString().slice(0,7),start:start.toISOString(),end:end.toISOString()};
}
export const following=(key:string)=>monthBounds(new Date(key+"-01T00:00:00Z")).end.slice(0,7);
export function boundsFor(plan:SeasonPlan,key:string) {
  const version=plan.versions[key];
  if(!version){
    const prior=Object.keys(plan.versions).filter(k=>k<key).sort().pop();
    if(prior&&!plan.versions[prior].automatic)throw Error("UNKNOWN_SEASON");
    return monthBounds(new Date(key+"-01T00:00:00Z"));
  }
  const next=plan.versions[following(key)];
  const end=version.endsAt??openEnd;
  return {season:key,start:version.startsAt,end:next&&next.startsAt<end?next.startsAt:end};
}
export function seasonBounds(now:Date,plan?:SeasonPlan) {
  if(plan){
    const time=now.toISOString();
    const key=Object.keys(plan.versions).filter(k=>plan.versions[k].startsAt<=time).sort().pop();
    if(key){
      const bounds=boundsFor(plan,key);
      if(!plan.versions[key].automatic || plan.versions[following(key)] || time<bounds.end)return bounds;
    }
  }
  return monthBounds(now);
}
export function asWindow(bounds:ReturnType<typeof monthBounds>):SeasonWindow{
  return {startsAt:bounds.start,endsAt:bounds.end===openEnd?null:bounds.end};
}
export function proposedWindow(end:string|null,now:Date):SeasonWindow{
  const startsAt=end && end>now.toISOString()?end:monthBounds(now).end;
  return {startsAt,endsAt:monthBounds(new Date(startsAt)).end};
}
