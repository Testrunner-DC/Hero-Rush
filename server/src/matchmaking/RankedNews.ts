import {defaultSeason} from "./seasonPlan.js";
import {createHash} from "node:crypto";
import type {BroadcastRules,RankedBulletin,RankedFeed} from "@hero-rush/protocol";
import type {MatchFactV2} from "../facts/matchFactsV2.js";

export const tiers=["定级中","白银","黄金","钻石","大师"];
export function tier(points:number,games:number,settings=defaultSeason){
  return games<settings.placement?0:points>=settings.master?4:points>=settings.diamond?3:points>=settings.gold?2:1;
}

// Fold the same ordered, reviewed results as the leaderboard. Never persist a second match log.
export class RankedNews {
  private readonly streaks=new Map<string,number>();
  private readonly items:RankedBulletin[]=[];
  constructor(private readonly rules:BroadcastRules,private readonly settings=defaultSeason){}
  record(fact:MatchFactV2,points:number,games:number,delta:number){
    const {winnerSeat,players}=fact;
    if(winnerSeat===null){for(const p of players)this.streaks.delete(p.userId);return;}
    const winner=players[winnerSeat],loser=players[1-winnerSeat];
    const count=(this.streaks.get(winner.userId)??0)+1;
    const ended=this.streaks.get(loser.userId)??0;
    this.streaks.set(winner.userId,count);
    this.streaks.delete(loser.userId);
    const rules=this.rules;
    const rank=tier(points,games,this.settings);
    if(!rules.enabled||rank<rules.tier)return;
    const push=(kind:RankedBulletin["kind"],n:number,opponent?:string)=>{
      const id=createHash("sha256").update(fact.matchId+":"+kind).digest("hex").slice(0,24);
      this.items.unshift({id,kind,name:winner.displayName,opponent,count:n,at:fact.finishedAt});
      if(this.items.length>5)this.items.pop();
    };
    if(rules.streak&&count>=rules.streakMin)push("streak",count);
    if(rules.breaker&&ended>=rules.breakerMin)push("breaker",ended,loser.displayName);
    if(rules.promotion&&rank===4&&tier(points-delta,games-1,this.settings)<4)push("promotion",0);
  }
  feed():RankedFeed{
    const {duration,delay,interval}=this.rules;
    return {enabled:this.rules.enabled,items:[...this.items],playback:{duration,delay,interval}};
  }
}
