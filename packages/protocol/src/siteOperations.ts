export interface SeasonRestriction { cardNo:string; maxCopies:number; reason:string }
export interface SeasonWindow { startsAt:string; endsAt:string|null }
export interface SeasonRules {
  restrictions:SeasonRestriction[];
  name:string;
  initial:number;
  factor:number;
  placement:number;
  gold:number;
  diamond:number;
  master:number;
  actionMs:number;
}
export interface SeasonPlan {
  versions:Record<string,SeasonWindow & {rules:SeasonRules;automatic:boolean}>;
  draft:(SeasonWindow & {month:string;rules:SeasonRules})|null;
}
export interface SeasonOverview {
  revision:number;
  month:string;
  nextMonth:string;
  now:string;
  automatic:boolean;
  currentWindow:SeasonWindow;
  nextWindow:SeasonWindow;
  cutover:string|null;
  current:SeasonRules;
  next:SeasonRules;
  drafted:boolean;
  scheduled:boolean;
  locked:boolean;
  active:number;
  queued:number;
  history:string[];
}
export interface BroadcastRules {
  enabled:boolean; promotion:boolean; streak:boolean; breaker:boolean;
  streakMin:number; breakerMin:number; tier:number;
  delay:number; duration:number; interval:number;
}
export interface SitePolicy {
  revision:number;
  notice:string;
  estimate:number | null;
  schedule:{start:number; end:number; hours:number; message:string} | null;
  broadcast:BroadcastRules;
  seasons:SeasonPlan;
}
export interface SiteAccess {
  now:number; phase:"open"|"scheduled"|"active"|"immediate";
  notice:string; message:string; start?:number; end?:number; lock?:number; estimate?:number|null;
}
export interface RankedBulletin {
  id:string; kind:"promotion"|"streak"|"breaker";
  name:string; opponent?:string; count:number; at:string;
}
export interface RankedFeed {
  enabled:boolean;
  items:RankedBulletin[];
  playback:Pick<BroadcastRules,"delay"|"duration"|"interval">;
}
