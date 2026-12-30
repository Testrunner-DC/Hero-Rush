import {asWindow,boundsFor,following} from "./seasonCalendar.js";
import {rulesFor,seasonBounds,defaultSeason} from "./seasonPlan.js";
export {seasonBounds} from "./seasonPlan.js";
import type {BroadcastRules,SeasonPlan} from "@hero-rush/protocol";
import {RankedNews,tiers,tier as rankTier} from "./RankedNews.js";
import type { MatchFactV2 } from "../facts/matchFactsV2.js";
import type { MatchPersistencePortV2 } from "../ports/matchPersistencePortV2.js";
import { RankedEnvironmentV2 } from "./RankedEnvironmentV2.js";
import type { RankedPrintMap } from "./rankedArchetypesV2.js";

const pageSize = 200;
type Score = { name: string; points: number; wins: number; losses: number; draws: number; delta: number };
const fresh = (initial:number): Score => ({ name: "", points: initial, wins: 0, losses: 0, draws: 0, delta: 0 });


// Derive standings exclusively from committed, unique match facts. No second write on settlement.
export class Standings {
  private readonly scores = new Map<string, Score>();
  private readonly seen = new Set<string>();
  private lastKey = "";
  private readonly environment: RankedEnvironmentV2;
  constructor(readonly season: string, prints: RankedPrintMap = new Map(), private range?:{start:string;end:string}, readonly news?:RankedNews, readonly settings=defaultSeason) {
    this.environment = new RankedEnvironmentV2(prints);
  }

  record(fact: MatchFactV2) {
    if (fact.mode !== "ranked" || (this.range ? fact.finishedAt<this.range.start || fact.finishedAt>=this.range.end : fact.finishedAt.slice(0, 7) !== this.season)
      || fact.finishReason === "recovery_timeout" || this.seen.has(fact.matchId)) return true;
    const [a, b] = fact.players;
    if (!a.userId || !b.userId || a.userId === b.userId || fact.players.some(p => p.userId.startsWith("guest:"))) return true;
    const key = fact.finishedAt + "/" + fact.matchId;
    if (key < this.lastKey) return false; // A delayed receipt requires replay in canonical order.
    this.seen.add(fact.matchId);
    this.lastKey = key;
    this.environment.record(fact);
    const first = this.scores.get(a.userId) ?? fresh(this.settings.initial);
    const second = this.scores.get(b.userId) ?? fresh(this.settings.initial);
    const result = fact.winnerSeat === null ? 0.5 : fact.winnerSeat === a.seat ? 1 : 0;
    const delta = Math.round(this.settings.factor * (result - 1 / (1 + 10 ** ((second.points - first.points) / 400))));
    for (const [index, score] of [first, second].entries()) {
      const player = fact.players[index];
      score.name = player.displayName;
      score.delta = index ? -delta : delta;
      score.points += score.delta;
      if (fact.winnerSeat === null) score.draws++;
      else if (fact.winnerSeat === player.seat) score.wins++;
      else score.losses++;
      this.scores.set(player.userId, score);
    }
    const top=result===1?first:second;
    this.news?.record(fact,top.points,top.wins+top.losses+top.draws,top.delta);
    return true;
  }

  rating(id: string) { return this.scores.get(id)?.points ?? this.settings.initial; }

  board(id: string) {
    const sorted = [...this.scores.entries()].sort(([a, x], [b, y]) =>
      y.points - x.points || y.wins - x.wins || (a < b ? -1 : a > b ? 1 : 0));
    const row = (rank: number, score: Score) => {
      const remaining=Math.max(0,this.settings.placement-score.wins-score.losses-score.draws);
      const tier=tiers[rankTier(score.points,score.wins+score.losses+score.draws,this.settings)];
      return {rank,...score,tier,remaining};
    };
    const mine = sorted.findIndex(([key]) => key === id);
    return {
      season: this.season, settings:this.settings, window:asWindow({season:this.season,...(this.range??boundsFor({versions:{},draft:null},this.season))}), players: sorted.length,
      me: row(mine + 1, this.scores.get(id) ?? fresh(this.settings.initial)),
      leaders: sorted.slice(0, 50).map(([, score], i) => row(i + 1, score)),
      environment: this.environment.summary(),
    };
  }
}

export class RankedSeasonV2 {
  private current?: Standings;
  private loading?: Promise<Standings>;
  private generation = 0;
  private rules?:BroadcastRules;
  private plan:SeasonPlan={versions:{},draft:null};
  configure(plan:SeasonPlan){
    if(this.plan===plan)return;
    this.plan=plan;
    this.invalidate();
  }
  bounds(now=new Date()){return seasonBounds(now,this.plan);}
  active(now=new Date()){
    const bounds=this.bounds(now);
    return now.toISOString()<bounds.end?bounds.season:null;
  }
  nextStart(key:string){return this.plan.versions[following(key)]?.startsAt??null;}
  history(now=new Date()){
    const key=this.bounds(now).season;
    return Object.keys(this.plan.versions).filter(k=>k<key).sort().reverse().map(k=>({id:k,name:this.plan.versions[k].rules.name}));
  }
  settings(month=this.bounds().season){return rulesFor(this.plan,month);}
  async played(bounds:ReturnType<typeof seasonBounds>){
    return (await this.store.loadMatchFacts({limit:1,rankedSeason:bounds})).length>0;
  }
  async feed(rules:BroadcastRules){
    if(JSON.stringify(this.rules)!==JSON.stringify(rules)){
      this.rules=rules;
      this.invalidate();
    }
    return (await this.standings()).news!.feed();
  }
  constructor(
    private readonly store: Pick<MatchPersistencePortV2, "loadMatchFacts"|"reviews">,
    private readonly prints: RankedPrintMap,
  ) {}

  finished(fact: MatchFactV2) {
    if (fact.mode !== "ranked") return;
    this.generation++;
    if (this.current && !this.current.record(fact)) this.current = undefined;
  }

  invalidate(){
    this.current=undefined;
    this.generation++;
  }

  async period(period:string,id:string,now=new Date()){
    const rolling=period==="7" || period==="30";
    if(!rolling && (!/^20\d\d-(0[1-9]|1[0-2])$/.test(period) || period>this.bounds(now).season))throw Error("invalid month");
    const bounds=rolling?{season:period,start:new Date(+now-Number(period)*86400000).toISOString(),end:now.toISOString()}
      :boundsFor(this.plan,period);
    const board=(await this.load(bounds,false)).board(id);
    // A closed season's honorary badge is a single computed entitlement, never an additive grant.
    const closed=!rolling && bounds.end<=now.toISOString();
    return {...board,closed,award:closed && !board.me.remaining?
      {id:period+":tier",label:period+" · "+board.me.tier}:null};
  }

  async standings(): Promise<Standings> {
    const bounds = this.bounds();
    if (this.current?.season === bounds.season) return this.current;
    if (!this.loading) this.loading = this.load(bounds).finally(() => { this.loading = undefined; });
    const result = await this.loading;
    return result === this.current && result.season === this.bounds().season ? result : this.standings();
  }

  private async load(bounds: ReturnType<typeof seasonBounds>,cache=true) {
    const version = this.generation;
    const settings=this.settings(bounds.season.includes("-")?bounds.season:undefined);
    const standings = new Standings(bounds.season,this.prints,bounds,cache && this.rules ? new RankedNews(this.rules,settings) : undefined,settings);
    let after: { finishedAt: string; matchId: string } | undefined;
    for (;;) {
      const page = await this.store.loadMatchFacts({ limit: pageSize, rankedSeason: { ...bounds, after } });
      const decisions=new Map((await this.store.reviews.list(page.map(f=>f.matchId))).reverse().map(d=>[d.match_id,d.state]));
      for (const fact of page) {
        if((decisions.get(fact.matchId)??"valid")!=="valid") continue;
        if (!standings.record(fact)) throw Error("Unordered ranked facts");
      }
      if (page.length < pageSize) break;
      const { finishedAt, matchId } = page[page.length - 1];
      if (after?.matchId === matchId) throw Error("Ranked pagination stalled");
      after = { finishedAt, matchId };
    }
    if (cache && version === this.generation) this.current = standings;
    return standings;
  }
}
