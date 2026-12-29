import {Shop,ShopConflict,type Intent} from "./shop.js";
import {CARD_DATA_VERSION_V2,type CardDatabase} from "@hero-rush/game-core";
import type {MatchPersistencePortV2} from "../ports/matchPersistencePortV2.js";
import type {MatchFactV2} from "../facts/matchFactsV2.js";
import {evaluate,issue,periodOf,reroll,type Journal,type ReviewedMatch} from "./preview.js";
import {pool,type Catalog} from "./pool.js";
import type {Wallet,Entry,SavedTask} from "./store.js";

const dayMs=86400000;
const loginPoints=40;
const midnight=(at:number)=>Math.floor((at+28800000)/dayMs)*dayMs-28800000;
const byId=new Map(pool.map(q=>[q.id,q]));
export class RewardConflict extends Error{}
export interface Swap{slot:string;version:number;requestId:string}
function restore(owner:string,w:Wallet):Journal{
  if(w.schema!==1||w.catalog!==CARD_DATA_VERSION_V2)throw Error("unsupported reward journal");
  return {owner,ticks:w.through?[periodOf(w.through).day]:[],items:w.items.map(i=>{
    const quest=byId.get(i.id);
    if(!quest)throw Error("unknown quest");
    return {slot:i.slot,start:i.start,end:i.end??Infinity,replacedAt:i.replacedAt,quest};
  })};
}

export class RewardService{
  private cards:Catalog;
  private shop?:Shop;
  async wardrobe(owner:string){
    const wallet=this.shop&&await this.store.rewards.load(owner);
    return wallet&&this.shop?this.shop.view(wallet,this.now()):undefined;
  }
  constructor(private store:MatchPersistencePortV2,catalog:CardDatabase,
    private eligible:(id:string)=>boolean=()=>true, private now=()=>Date.now(),available?:readonly string[],private demo=false){
    if(available)this.shop=new Shop(catalog,available);
    this.cards=new Map(catalog.cards.map(c=>[c.card_no,c]));
  }

  async enroll(owner:string){
    if(!owner||owner.startsWith("guest:")||!this.eligible(owner))throw new RewardConflict();
    const wallet=await this.store.rewards.load(owner);
    if(wallet?.lastLoginDay==null||wallet.lastLoginDay<midnight(this.now()))return (await this.open(owner)).loginAward;
  }

  open(owner:string,offset=0,trackedMatch?:string){
    return this.settle(owner,{login:true,offset,trackedMatch});
  }

  afterMatch(fact:MatchFactV2){
    if(!["casual","ranked"].includes(fact.mode)||fact.players.some(p=>!this.eligible(p.userId)||p.userId.startsWith("guest:")))return;
    for(const p of fact.players){
      void this.store.rewards.load(p.userId).then(w=>w&&this.sync(p.userId))
        .catch(()=>console.warn("Reward trial deferred until next refresh"));
    }
  }

  async reviewed(matchId:string){
    const [fact]=await this.store.loadMatchFacts({limit:1,archive:{matchId}});
    if(fact)this.afterMatch(fact);
  }

  private async facts(userId:string,start:number,until:number){
    const rows:ReviewedMatch[]=[];
    let before:{finishedAt:string;matchId:string}|undefined;
    for(;;){
      const page:MatchFactV2[]=await this.store.loadMatchFacts({userId,limit:100,before,
        archive:{from:new Date(start).toISOString(),to:new Date(until+1).toISOString()}});
      const valid=page.filter(f=>f.mode!=="private"&&f.players.every(p=>this.eligible(p.userId)&&!p.userId.startsWith("guest:")));
      const ranked=valid.filter(f=>f.mode==="ranked").map(f=>f.matchId);
      const reviews=ranked.length?await this.store.reviews.list(ranked):[];
      for(const fact of valid){
        if(fact.cardDataVersion!==CARD_DATA_VERSION_V2)throw Error("unsupported reward catalog");
        const status=reviews.filter(r=>r.match_id===fact.matchId).sort((a,b)=>b.version-a.version)[0];
        rows.push({fact,state:status?.state??"valid"});
      }
      if(page.length<100)break;
      const last=page[page.length-1];
      before={finishedAt:last.finishedAt,matchId:last.matchId};
    }
    return rows;
  }

  sync(owner:string,swap?:Swap,offset=0,intent?:Intent,trackedMatch?:string){
    return this.settle(owner,{swap,offset,intent,trackedMatch});
  }

  private async settle(owner:string,{login,swap,offset,intent,trackedMatch}:{
    login?:boolean;swap?:Swap;offset:number;intent?:Intent;trackedMatch?:string;
  }){
    if(!owner||owner.startsWith("guest:")||!this.eligible(owner))throw new RewardConflict();
    const repo=this.store.rewards;
    for(let retry=0;retry<4;retry++){
      const stored=await repo.load(owner);
      const now=this.now();
      const wallet:Wallet=stored??{schema:1 as const,catalog:CARD_DATA_VERSION_V2,version:0,
        enrolled:now,through:0,earned:0,balance:0,items:[] as SavedTask[]};
      let log=restore(owner,wallet);
      const repeated=swap&&wallet.items.find(i=>i.command===swap.requestId);
      if(swap&&(repeated?repeated.slot!==swap.slot:swap.version!==wallet.version))throw new RewardConflict();
      const rows=await this.facts(owner,wallet.enrolled,now);
      const today=midnight(now);
      if(!wallet.through)log=issue(log,wallet.enrolled,rows,this.cards);
      for(let at=midnight(wallet.through||wallet.enrolled)+dayMs;at<=today;at+=dayMs){
        log=issue(log,at,rows,this.cards);
      }
      if(swap&&!repeated){
        if(wallet.through!==today||evaluate(log,now,rows,this.cards).some((r,n)=>r.current!==wallet.items[n]?.current))throw new RewardConflict();
        try{log=reroll(log,swap.slot,now,rows,this.cards);}
        catch{throw new RewardConflict();}
      }
      const results=evaluate(log,now,rows,this.cards,trackedMatch);
      const changes:Entry[]=[];
      let balance=wallet.balance,earned=wallet.earned;
      if(this.demo&&!stored){
        balance+=6000;
        changes.push({id:"demo",slot:"demo",at:now,start:now,delta:6000,balance});
      }
      const items=results.map(({item,current,earned:credit,match},index):SavedTask=>{
        const prior=wallet.items[index];
        const delta=credit-(prior?.credited??0);
        if(delta){
          balance+=delta;earned+=delta;
          changes.push({at:now,id:item.quest.id,slot:item.slot,start:item.start,delta,balance,match:match??prior?.match});
        }
        return {slot:item.slot,id:item.quest.id,start:item.start,end:Number.isFinite(item.end)?item.end:null,
          replacedAt:item.replacedAt,credited:credit,current,match,
          command:prior?.command??(swap&&!repeated&&item.replacedAt===now&&item.slot===swap.slot?swap.requestId:undefined)};
      });
      // Task reconciliation may run offline. Only an authenticated visit counts as a login.
      const loginAward=login&&(wallet.lastLoginDay==null||wallet.lastLoginDay<today)
        ?{points:loginPoints,day:today}:undefined;
      if(loginAward){
        wallet.lastLoginDay=today;
        balance+=loginPoints;
        earned+=loginPoints;
        changes.push({slot:"login",id:"login",start:today,at:now,delta:loginPoints,balance});
      }
      wallet.balance=balance;
      if(intent&&(!this.shop||changes.length))throw new ShopConflict();
      const purchased=intent&&this.shop?.change(wallet,intent,now,changes);
      balance=wallet.balance;
      const changed=!!purchased||wallet.through!==today||items.some((i,n)=>i.current!==wallet.items[n]?.current||i.match!==wallet.items[n]?.match)||!!changes.length||!!(swap&&!repeated);
      const next={...wallet,version:wallet.version+Number(changed),through:today,balance,earned,items};
      if(changed&&!await repo.save(owner,next,changes))continue;
      const available=(daily:boolean)=>!items.some(i=>i.replacedAt!==undefined&&i.replacedAt>=today&&
        i.slot.startsWith("day/")===daily);
      // The journal stays chronological. Updating a Map key keeps its original slot position.
      const latestBySlot=new Map(results.map(row=>[row.item.slot,row] as const));
      const tasks=Array.from(latestBySlot.values()).filter(({item,active,earned})=>active||earned&&item.end>now)
        .map(({item,current,earned:points})=>({
          id:item.quest.id,title:item.quest.title,lane:item.quest.lane,slot:item.slot,goal:item.quest.goal,
          current,points:item.quest.points,done:points>0
        }));
      const history=await repo.history(owner,offset);
      const completed=results.filter(r=>r.earned&&r.match&&r.item.end>now)
        .map(r=>({id:r.item.quest.id,title:r.item.quest.title,points:r.earned,match:r.match}));
      return {mode:"shadow" as const,now,version:next.version,balance:Math.max(0,balance),debt:Math.max(0,-balance),earned,shop:this.shop?.view(next,now),nextDay:today+dayMs,
        completed,loginAward,dailyLoginPoints:wallet.lastLoginDay===today?loginPoints:0,
        ...(trackedMatch&&rows.some(row=>row.fact.matchId===trackedMatch)&&{matchProgress:results.flatMap(row=>row.progress?[row.progress]:[])}),
        ...(intent?.action==="buy"&&{receipt:{id:intent.id,order:intent.requestId,
          rewards:Object.keys(next.inventory?.owned??{}).filter(id=>next.inventory?.owned[id]===intent.requestId)}}),
        nextWeek:periodOf(now).weekEnd,daySwap:available(true),weekSwap:available(false),tasks,
        entries:history.slice(0,30).map(e=>({...e,title:e.slot==="login"?"每日登录":byId.get(e.id)?.title??e.id})),more:history.length>30};
    }
    throw new RewardConflict();
  }
}
