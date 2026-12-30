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
