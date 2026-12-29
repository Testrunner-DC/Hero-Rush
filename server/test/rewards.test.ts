import {readFileSync} from "node:fs";
import type {CardDatabase} from "@hero-rush/game-core";
import {describe,expect,it} from "vitest";
import {evaluate,issue,periodOf,reroll,type Journal,type ReviewedMatch} from "../src/rewards/preview.js";
import {pool,type Play} from "../src/rewards/pool.js";

const db:CardDatabase=JSON.parse(readFileSync(new URL("../../public/cards.json",import.meta.url),"utf8"));
const cards=new Map(db.cards.map(c=>[c.card_no,c]));
const monday=Date.parse("2026-12-28T00:00:00+08:00");
const day=86400000;
const end=monday+7*day-1;
function game(id:string,opponent="b",at=monday,attacks=5):ReviewedMatch{
  return {state:"valid",fact:{
    matchId:id,mode:"casual",finishReason:"game_rule",finishedAt:new Date(at).toISOString(),
    players:[{seat:0,userId:"a"},{seat:1,userId:opponent}],winnerSeat:1,turnCount:6,
    cardUsage:[{seat:0,cardNo:"BP01-001",action:"attack",count:attacks}]
  }};
}
const blank=():Journal=>({owner:"a",items:[],ticks:[]});
function fixed(ids:string[],owner="a"):Journal{
  return {owner,ticks:["2026-12-28"],items:ids.map(id=>({slot:id,quest:pool.find(q=>q.id===id)!,start:monday,end:end+1}))};
}
const count=(id:string,...rows:ReviewedMatch[])=>evaluate(fixed([id]),end,rows,cards)[0].current;
describe("reward mission journal",()=>{
  it("uses UTC+8 Monday and midnight even across New Year, ignores future rows",()=>{
    expect(periodOf(monday-1).week).toBe("2026-12-21");
    expect(periodOf(end)).toMatchObject({day:"2027-01-03",week:"2026-12-28",weekStart:monday,weekEnd:end+1});
    expect(periodOf(end+1).week).toBe("2027-01-04");
    expect(count("attack",game("old","b",monday-1),game("new","c",end+1))).toBe(0);
    expect(evaluate(fixed(["attack"]),monday,[game("future","b",monday+1)],cards)[0].earned).toBe(0);
  });
  it("credits own actions only once without requiring a win",()=>{
    const r=game("one");
    expect(count("contact",r,r)).toBe(1);
    expect(count("attack",r)).toBe(5);
    expect(evaluate(fixed(["attack"],"b"),end,[r],cards)[0].earned).toBe(0);
    expect(count("attack",game("self","a"),game("guest","guest:1"))).toBe(0);
    r.fact.mode="private";
    expect(count("attack",r)).toBe(0);
  });
  it("recomputes the two-per-opponent daily cap in stable order after review",()=>{
    const first=game("1","b",monday,0),second=game("2","b",monday+1,0),third=game("3","b",monday+2);
    expect(count("attack",third,second,first)).toBe(0);
    expect(count("journey",first,second,third,game("4","c"))).toBe(3);
    expect(count("attack",first,second,third,game("5","b",monday+day))).toBe(5);
    first.fact.mode="ranked";
    first.state="hold";expect(count("attack",first,second,third)).toBe(5);
    first.state="void";expect(count("attack",first,second,third)).toBe(5);
    first.state="valid";expect(count("attack",first,second,third)).toBe(0);
  });
  it("excludes timeouts and early surrenders",()=>{
    const r=game("one");
    for(const reason of ["disconnect_timeout","recovery_timeout","action_timeout","surrender"] as const){
      r.fact.finishReason=reason;expect(count("contact",r)).toBe(0);
    }
    r.fact.winnerSeat=0;r.fact.turnCount=3;expect(count("contact",r)).toBe(0);
    r.fact.turnCount=4;expect(count("contact",r)).toBe(1);
  });
  it("banks three dailies across Mondays, rotates weeklies and never duplicates a family in a tab",()=>{
    let log=blank();
    for(let n=0;n<28;n++){
      const at=monday+n*day;
      log=issue(log,at,[],cards);
      expect(issue(log,at,[],cards)).toBe(log);
      const active=evaluate(log,at,[],cards).filter(x=>x.active);
      const daily=active.filter(x=>x.item.quest.lane==="day");
      const weekly=active.filter(x=>x.item.quest.lane!=="day");
      expect(new Set(daily.map(x=>x.item.quest.family)).size).toBe(Math.min(3,n+1));
      expect(new Set(weekly.map(x=>x.item.quest.family)).size).toBe(3);
      expect(weekly.map(x=>x.item.quest.points)).toEqual([120,100,90]);
    }
    expect(log.items.filter(i=>i.quest.lane==="day")).toHaveLength(3);
    expect(log.items.filter(i=>i.quest.lane!=="day")).toHaveLength(12);
  });
  it("keeps each daily reward available for swaps even when three slots share its tier",()=>{
    const daily=pool.filter(q=>q.lane==="day");
    expect(new Set(daily.map(q=>q.points))).toEqual(new Set([80,85,90]));
    for(const task of daily){
      const peers=new Map(daily.filter(q=>q.points===task.points&&q.family!==task.family).map(q=>[q.family,q.id]));
      expect(peers.size).toBeGreaterThanOrEqual(3);
      const log=fixed([task.id,...Array.from(peers.values()).slice(0,2)]);
      const replacement=reroll(log,task.id,monday+1,[],cards).items.at(-1)!;
      expect(replacement.quest.points).toBe(task.points);
      expect(log.items.map(i=>i.quest.family)).not.toContain(replacement.quest.family);
    }
  });
  it("rerolls independently once a day, without crediting prior games",()=>{
    const log=issue(blank(),monday,[],cards);
    const [d,w]=log.items;
    const first=reroll(log,d.slot,monday+100,[],cards);
    const next=reroll(first,w.slot,monday+200,[],cards);
    expect(()=>reroll(next,d.slot,monday+300,[],cards)).toThrow();
    expect(()=>reroll(next,log.items[2].slot,monday+300,[],cards)).toThrow();
    const result=evaluate(next,end,[game("old")],cards);
    for(const item of [d,w]){
      const changed=result.find(x=>x.item.slot===item.slot&&x.active)!;
      expect(changed.item.quest.family).not.toBe(item.quest.family);
      expect(changed.item.quest.points).toBe(item.quest.points);
      expect(changed.current).toBe(0);
    }
    expect(()=>reroll(fixed(["attack"]),"attack",monday+1,[game("win")],cards)).toThrow();
    const tomorrow=issue(next,monday+day,[],cards);
    expect(()=>reroll(tomorrow,d.slot,monday+day+1,[],cards)).not.toThrow();
  });
  it("keeps completed daily slots closed after a retroactive void, even with later plays",()=>{
    const r=game("one");
    const log=issue(fixed(["attack"]),monday+day,[r],cards);
    expect(evaluate(log,end,[r],cards)[0].earned).toBe(80);
    r.state="void";
    expect(evaluate(log,end,[r,game("later","b",monday+day)],cards)[0]).toMatchObject({active:false,earned:0});
  });
  it("counts combos and traits once, combining equivalent reprints across numbers",()=>{
    const r=game("one"),s=game("two","c");
    const dual={...db.cards[0],card_no:"test-dual",feature:"3,5",card_type:1 as const};
    const testCatalog=new Map(cards).set(dual.card_no,dual);
    const summon={seat:0 as const,cardNo:dual.card_no,action:"summon" as const,count:1};
    s.fact.cardUsage=[{...summon,action:"deploy"},summon];
    expect(count("setup",r,s)).toBe(0);
    expect(evaluate(fixed(["tech"]),end,[s],testCatalog)[0].current).toBe(1);
    r.fact.cardUsage.push({...summon,count:3},{...summon,action:"deploy"});
    expect(evaluate(fixed(["squad"]),end,[r,s],testCatalog)[0].current).toBe(1);
    s.fact.cardUsage=["BP01-018","SD01-014","LP01-014","BP01-001"].map(cardNo=>({...summon,cardNo}));
    expect(count("squad",s)).toBe(2);
    expect(count("setup",r,s)).toBe(1);
  });
  it("allows three banked dailies to pay alongside new Monday weeklies",()=>{
    const log=fixed(["attack","base","summon"]);
    log.items.forEach(i=>i.end=Infinity);
    const next=issue(log,end+1,[],cards);
    expect(next.items).toHaveLength(6);
    const r=game("monday","b",end+2);
    for(const action of ["deploy","summon"] as const)r.fact.cardUsage.push({...r.fact.cardUsage[0],action});
    const result=evaluate(next,end+2,[r],cards);
    expect(result.slice(0,3).map(x=>x.earned)).toEqual([80,80,80]);
    const weekly=result.slice(3);
    expect(weekly.map(x=>x.item.quest.lane)).toEqual(["campaign","tactics","explore"]);
    for(const x of weekly){
      const done=x.item.quest.id==="veteran";
      expect(x.earned).toBe(done?90:0);
      expect(x.active).toBe(!done);
    }
    expect(count("veteran",game("attack"))).toBe(0);
    const overlap=evaluate(fixed(["attack","base","summon","veteran"]),end,
      [{...r,fact:{...r.fact,finishedAt:new Date(monday).toISOString()}}],cards);
    expect(overlap.map(x=>x.earned)).toEqual([80,80,80,90]);
  });
  it("balances seven new dailies and three weekly slots, regardless of draw",()=>{
    for(let i=0;i<8;i++){
      let log=blank();
      log.owner="pilot"+i;
      const rows:ReviewedMatch[]=[];
      for(let n=0;n<7;n++){
        const at=monday+n*day;
        log=issue(log,at,rows,cards);
        for(let j=0;j<2;j++){
          const r=game(n+"-"+j,"b"+n,at+j+1);
          r.fact.players[0].userId=log.owner;
          r.fact.cardUsage=db.cards.filter(c=>c.card_type===1).flatMap(c=>
            (["attack","summon","effect","deploy","move"] as const).map(action=>({cardNo:c.card_no,action,count:1,seat:0})));
          rows.push(r);
        }
      }
      const results=evaluate(log,end,rows,cards);
      expect(results).toHaveLength(10);
      expect(results.map(r=>r.earned)).toEqual(log.items.map(i=>i.quest.points));
      const sum=results.reduce((sum,r)=>sum+r.earned,0);
      expect(sum).toBeGreaterThanOrEqual(870);
      expect(sum).toBeLessThanOrEqual(940);
    }
  });
  it("covers all proposed actions with candidate cards from the four starter decks",()=>{
    const ids=new Set<string>();
    for(let i=1;i<=4;i++){
      const sample=JSON.parse(readFileSync(new URL("../../public/precon_sd0"+i+".json",import.meta.url),"utf8"));
      const actions:Play["actions"]=[];
      for(const id of sample.cards){
        const card=db.cards.find(c=>c.id===id)!;
        for(const action of ["attack","summon","effect","deploy","move"] as const){
          actions.push({cardNo:card.card_no,seat:0,count:1,action});
        }
      }
      for(const q of pool)if(q.count([{day:"1",opponent:"2",actions}],cards)>0)ids.add(q.id);
    }
    expect(pool.length).toBe(32);
    expect(ids.size).toBe(pool.length);
  });
});
