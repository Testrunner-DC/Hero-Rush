import type {BroadcastRules} from "@hero-rush/protocol";
import {RankedNews,tiers,tier as rankTier} from "./RankedNews.js";
import type { MatchFactV2 } from "../facts/matchFactsV2.js";
import type { MatchPersistencePortV2 } from "../ports/matchPersistencePortV2.js";
import { RankedEnvironmentV2 } from "./RankedEnvironmentV2.js";
import type { RankedPrintMap } from "./rankedArchetypesV2.js";

const initial = 1500;
const pageSize = 200;
type Score = { name: string; points: number; wins: number; losses: number; draws: number; delta: number };
const fresh = (): Score => ({ name: "", points: initial, wins: 0, losses: 0, draws: 0, delta: 0 });

export function seasonBounds(now: Date) {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  return { season: start.toISOString().slice(0, 7), start: start.toISOString(), end: end.toISOString() };
}

// Derive standings exclusively from committed, unique match facts. No second write on settlement.
export class Standings {
  private readonly scores = new Map<string, Score>();
  private readonly seen = new Set<string>();
  private lastKey = "";
  private readonly environment: RankedEnvironmentV2;
  constructor(readonly season: string, prints: RankedPrintMap = new Map(), private range?:{start:string;end:string}, readonly news?:RankedNews) {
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
    const first = this.scores.get(a.userId) ?? fresh();
    const second = this.scores.get(b.userId) ?? fresh();
    const result = fact.winnerSeat === null ? 0.5 : fact.winnerSeat === a.seat ? 1 : 0;
    const delta = Math.round(32 * (result - 1 / (1 + 10 ** ((second.points - first.points) / 400))));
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

  rating(id: string) { return this.scores.get(id)?.points ?? initial; }

  board(id: string) {
    const sorted = [...this.scores.entries()].sort(([a, x], [b, y]) =>
      y.points - x.points || y.wins - x.wins || (a < b ? -1 : a > b ? 1 : 0));
    const row = (rank: number, score: Score) => {
      const remaining=Math.max(0,5-score.wins-score.losses-score.draws);
      const tier=tiers[rankTier(score.points,score.wins+score.losses+score.draws)];
      return {rank,...score,tier,remaining};
    };
    const mine = sorted.findIndex(([key]) => key === id);
    return {
      season: this.season, players: sorted.length,
      me: row(mine + 1, this.scores.get(id) ?? fresh()),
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
    if(!rolling && (!/^20\d\d-(0[1-9]|1[0-2])$/.test(period) || period>seasonBounds(now).season))throw Error("invalid month");
    const bounds=rolling?{season:period,start:new Date(+now-Number(period)*86400000).toISOString(),end:now.toISOString()}
      :seasonBounds(new Date(period+"-01T00:00:00Z"));
    const board=(await this.load(bounds,false)).board(id);
    // A closed season's honorary badge is a single computed entitlement, never an additive grant.
    const closed=!rolling && bounds.end<=now.toISOString();
    return {...board,closed,award:closed && !board.me.remaining?
      {id:period+":tier",label:period+" · "+board.me.tier}:null};
  }

  async standings(): Promise<Standings> {
    const bounds = seasonBounds(new Date());
    if (this.current?.season === bounds.season) return this.current;
    if (!this.loading) this.loading = this.load(bounds).finally(() => { this.loading = undefined; });
    const result = await this.loading;
    return result === this.current && result.season === seasonBounds(new Date()).season ? result : this.standings();
  }

  private async load(bounds: ReturnType<typeof seasonBounds>,cache=true) {
    const version = this.generation;
    const standings = new Standings(bounds.season, this.prints,bounds,cache && this.rules ? new RankedNews(this.rules) : undefined);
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
