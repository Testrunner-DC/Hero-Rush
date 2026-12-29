import {season,type Offer} from "../src/rewards/rotation.js";
import {expect,it} from "vitest";
import {createGameV2,projectBattleViewV2,hashStateV2} from "@hero-rush/game-core";
import {publicBoardV2} from "@hero-rush/protocol";
import {ShopConflict,costume,parseIntent} from "../src/rewards/shop.js";
import {RewardService} from "../src/rewards/service.js";
import {InMemoryMatchStoreV2} from "../src/store/matchStoreV2.js";
import {loadCardCatalog} from "../src/catalog.js";
import {dressEvent,publicReplayEventsV2} from "../src/access/receiverEventsV2.js";

const artList=["SD01-001-MR","SD02-001-MR","SD03-001-MR","BP01-018-MR","SD01-001-SEC","SD02-001-SEC"];
const db=await loadCardCatalog();
const make=(credit=true)=>new RewardService(new InMemoryMatchStoreV2(),db,undefined,()=>Date.parse("2026-12-28T00:00:00+08:00"),artList,credit);
const buy=(id:string,price:number,version=1,requestId="purchase-1")=>({action:"buy" as const,id,price,version,requestId});
it("credits login separately from preview funds and retains earned points after redemption",async()=>{
 const service=make();
 await service.enroll("a");
 const view=await service.open("a");
 expect(view).toMatchObject({balance:6040,earned:40,entries:[{slot:"login",delta:40},{slot:"demo",delta:6000}]});
 await service.sync("a",undefined,0,buy("poster-01",1200,view.version));
 expect(await service.open("a")).toMatchObject({balance:4840,earned:40});
});
it("spends once across competing devices and never counts trial credit as earned",async()=>{
 const service=make();
 const a=await service.sync("a");
 expect(a.balance).toBe(6000);expect(a.earned).toBe(0);
 const order=buy("poster-01",1200);
 const views=await Promise.all([service.sync("a",undefined,0,order),service.sync("a",undefined,0,order)]);
 for(const v of views){
   expect(v.balance).toBe(4800);
   expect(v.entries.filter(e=>e.order)).toHaveLength(1);
   expect(v.shop?.owned).toEqual(["poster-01"]);
 }
 await expect(service.sync("a",undefined,0,buy("poster-02",1200,2))).rejects.toThrow(ShopConflict);
 await expect(service.sync("a",undefined,0,buy("poster-01",1200,2,"purchase-2"))).rejects.toThrow(ShopConflict);
 const options=a.shop!.catalog.filter(p=>p.tier==="standard");
 expect(options).toHaveLength(2);
 const race=await Promise.allSettled(options.map(({id})=>service.sync("a",undefined,0,buy(id,80,2,"purchase-"+id))));
 expect(race.filter(r=>r.status==="fulfilled")).toHaveLength(1);
 expect((await service.sync("a")).balance).toBe(4720);
 expect((await service.sync("b")).shop?.owned).toEqual([]);
});
it("fails closed for unknown art, insufficient balance, forged prices, owner, or incompatible equipment",async()=>{
 const service=make(false);
 await service.sync("a");
 for(const cmd of [buy("nova",100),buy("nova",0),buy("unknown",500),
  {action:"equip" as const,id:"nova",slot:"avatar",version:1}]){
   await expect(service.sync("a",undefined,0,cmd)).rejects.toThrow(ShopConflict);
 }
 expect(()=>parseIntent({...buy("nova",100),owner:"b"})).toThrow();
 const empty=new RewardService(new InMemoryMatchStoreV2(),db,undefined,undefined,[],true);
 expect((await empty.sync("a")).shop?.catalog.some(p=>p.kind==="art"&&!p.tier?.startsWith("rush"))).toBe(false);
 await expect(empty.sync("a",undefined,0,buy(artList[0],200))).rejects.toThrow();
});
it("selects cross-set art without changing rule identity or revealing a hidden card",async()=>{
 const service=make(),id="BP01-018-MR";
 const initial=await service.sync("a");
 const p=initial.shop!.catalog.find(p=>p.id===id)!;
 expect(p.numbers).toContain("SD01-014");
 const slot="art:"+p.numbers[0];
 const dressed=await service.sync("a",undefined,0,buy(id,200));
 await expect(service.sync("a",undefined,0,{action:"equip",version:2,id,slot})).rejects.toThrow(ShopConflict);
 const art=Array<string>(50).fill("-");
 art[0]=id; // wrong card: must not change it
 art[39]=id;
 const look=costume(dressed.shop,"X",art)!;
 expect(costume(dressed.shop,"X")).toBeUndefined();
 expect(costume((await service.sync("b")).shop,"X",[id])).toBeUndefined();
 expect(costume(dressed.shop,"Y",art)).toEqual(look);
 const mainDeck=db.cards.filter(c=>c.card_type===1&&c.id.startsWith("SD01-")).flatMap(c=>[c.id,c.id,c.id]);
 const first=[...new Set(mainDeck.map(id=>db.cards.find(c=>c.id===id)!.card_no))];
 const deck=first.map(no=>db.cards.filter(c=>c.card_no===no).sort((a,b)=>a.rarity-b.rarity)[0]).flatMap(c=>[c.id,c.id,c.id]).slice(0,50);
 const player={name:"one",mainDeck:deck,rushDeck:Array(9).fill(db.cards.find(c=>c.card_type===2)!.id)};
 const state=createGameV2({matchId:"trial",seed:"outfits",openingOrder:"first",cardDefinitions:db.cards,players:[{...player,look},{...player,name:"two"}]});
 const hand=state.players[0];
 const key=Object.keys(state.cards).find(k=>state.cards[k].cardNo==="SD01-014"&&state.cards[k].owner===0)!;
 expect(state.cards[key].definitionId).toBe("SD01-014-R");
 expect(Object.values(state.cards).filter(c=>c.artworkId).map(c=>c.instanceId)).toEqual([key]);
 if(!hand.hand.includes(key)){hand.deck.splice(hand.deck.indexOf(key),1,hand.hand[0]);hand.hand[0]=key;}
 const project=(seat:0|1)=>projectBattleViewV2(state,seat,hashStateV2(state));
 expect(project(0).players[0].hand.find(c=>c.instanceId===key)?.definitionId).toBe(id);
 expect(JSON.stringify(project(1))).not.toContain(id);
 const reveal={type:"CARDS_REVEALED" as const,cards:[{instanceId:key,definitionId:"SD01-014-R"}]};
 const beat={type:"EFFECT_PRESENTED" as const,sourceCardId:key,definitionId:"SD01-014-R",actor:0 as const,effectId:"test",effectLabel:"test",activation:"action" as const};
 expect(dressEvent(beat,state)).toMatchObject({definitionId:id});
 expect(publicReplayEventsV2([reveal],state)).toEqual([{type:"CARDS_REVEALED",cards:[{definitionId:id}]}]);
 expect(reveal.cards[0].definitionId).toBe("SD01-014-R");
 hand.hand.splice(hand.hand.indexOf(key),1);hand.field.vanguard.push(key);
 expect(publicBoardV2(project(1)).sides[0].vanguard[0][0]).toBe(id);
});
it("lists six Rush offers, charges by rarity and draws three unowned Rush prints independently",async()=>{
 const service=make();
 const initial=await service.sync("a");
 const goods=initial.shop!.catalog.filter(p=>p.tier?.startsWith("rush"));
 expect(goods.map(p=>p.price)).toEqual([80,80,80,80,120,120]);
 const pack=(page:typeof initial)=>page.shop!.packs.find(p=>p.id==="rush-pack");
 expect(pack(initial)).toMatchObject({count:3,price:180,left:138});
 await expect(service.sync("a",undefined,0,buy(goods[4].id,80))).rejects.toThrow(ShopConflict);
 const low=await service.sync("a",undefined,0,buy(goods[0].id,80));
 const high=await service.sync("a",undefined,0,buy(goods[4].id,120,low.version,"high-order"));
 const cmd=buy("rush-pack",180,high.version,"rush-order");
 const result=await service.sync("a",undefined,0,cmd);
 expect((await service.sync("a",undefined,0,cmd)).receipt).toEqual(result.receipt);
 expect(result.balance).toBe(5620);
 expect(pack(result)?.left).toBe(133);
 expect(result.shop!.packs.find(p=>p.id==="art-pack")?.left).toBe(artList.length);
 const owned=result.shop!.owned;
 expect(new Set(owned).size).toBe(5);
 for(const id of owned){
   const card=db.cards.find(c=>c.id===id)!;
   expect(card.card_type).toBe(2);
   expect(card.package_short).not.toMatch(/^SD/);
   expect(result.shop!.catalog.find(p=>p.id===id)?.numbers).toEqual([card.card_no]);
 }
});
it("grants three distinct prints atomically, replays the receipt and never sells an incomplete pack",async()=>{
 const service=make();
 await service.sync("a");
 const order=buy("art-pack",600);
 const [a,b]=await Promise.all([service.sync("a",undefined,0,order),service.sync("a",undefined,0,order)]);
 expect(a.balance).toBe(5400);
 expect(a.receipt).toEqual(b.receipt);
 expect(new Set(a.receipt?.rewards).size).toBe(3);
 expect(a.entries[0].rewards).toEqual(a.receipt?.rewards);
 await expect(service.sync("a",undefined,0,buy("avatar-draw",200,2))).rejects.toThrow(ShopConflict);
 const all=await service.sync("a",undefined,0,buy("art-pack",600,2,"second-pack"));
 expect(new Set(all.shop!.owned)).toEqual(new Set(artList));
 await expect(service.sync("a",undefined,0,buy("art-pack",600,3,"last-pack"))).rejects.toThrow(ShopConflict);
 expect((await service.sync("a")).balance).toBe(4800);
});
it("draws one unowned poster pair and equips both slots from the same purchase",async()=>{
 const service=make();
 const initial=await service.sync("a");
 expect(initial.shop?.catalog.filter(p=>p.kind==="pair").map(p=>p.id)).toEqual(["poster-01"]);
 expect(initial.shop?.catalog.some(p=>p.id==="solar"||p.id==="lunar")).toBe(false);
 expect(initial.shop?.packs.find(p=>p.id==="back-draw")).toMatchObject({left:60,count:1,price:1800});
 const direct=await service.sync("a",undefined,0,buy("poster-01",1200));
 const order=buy("back-draw",1800,direct.version,"random-back");
 const [first,retried]=await Promise.all([service.sync("a",undefined,0,order),service.sync("a",undefined,0,order)]);
 expect(first.receipt).toEqual(retried.receipt);
 const [id]=first.receipt!.rewards;
 expect(id).toMatch(/^poster-\d{2}$/);
 expect(id).not.toBe("poster-01");
 expect(first.balance).toBe(3000);
 expect(first.shop?.packs.find(p=>p.id==="back-draw")?.left).toBe(58);
 const equipped=await service.sync("a",undefined,0,{action:"equip",id,slot:"pair",version:first.version});
 expect(costume(equipped.shop,undefined,[],false,"a")).toMatchObject({avatar:expect.stringMatching(/^default-avatar-\d{2}$/),main:id,rush:id});
 const restored=await service.sync("a",undefined,0,{action:"equip",id:"",slot:"main",version:equipped.version});
 expect(costume(restored.shop)).toEqual({rush:id});
 const resetAvatar=await service.sync("a",undefined,0,{action:"equip",id:"default",slot:"avatar",version:restored.version});
 expect(resetAvatar.shop?.equipped.avatar).toBe("default");
 expect(costume(resetAvatar.shop,undefined,[],false,"a")?.avatar).toMatch(/^default-avatar-\d{2}$/);
});
it("rotates one direct card back at the weekly boundary and rejects the expired offer",async()=>{
 let now=Date.parse("2027-01-04T00:00:00+08:00")-1;
 const service=new RewardService(new InMemoryMatchStoreV2(),db,undefined,()=>now,artList,true);
 const prior=await service.sync("a");
 expect(prior.shop?.catalog.filter(p=>p.kind==="pair").map(p=>p.id)).toEqual(["poster-01"]);
 now++;
 const next=await service.sync("a");
 expect(next.shop?.catalog.filter(p=>p.kind==="pair").map(p=>p.id)).toEqual(["poster-02"]);
 await expect(service.sync("a",undefined,0,buy("poster-01",1200,next.version))).rejects.toThrow(ShopConflict);
 const bought=await service.sync("a",undefined,0,buy("poster-02",1200,next.version));
 expect(bought.shop?.owned).toEqual(["poster-02"]);
});
it("rotates weekly, protects old unlocks and sees all 70 portraits in the draw",async()=>{
 let at=Date.parse("2026-12-28T00:00:00+08:00");
 const prints=db.cards.filter(c=>c.card_type===1&&["MR","SEC"].includes(c.rarity_code)).map(c=>c.id);
 const service=new RewardService(new InMemoryMatchStoreV2(),db,undefined,()=>at,prints,true);
 const v=await service.sync("a");
 expect(v.shop?.packs.find(p=>p.id==="avatar-draw")?.tiers).toEqual({standard:50,premium:20});
 const direct=v.shop!.catalog.find(p=>p.tier==="premium")!;
 const r=await service.sync("a",undefined,0,buy(direct.id,120));
 const draw=await service.sync("a",undefined,0,buy("avatar-draw",200,r.version,"random-avatar"));
 expect(draw.receipt!.rewards[0]).not.toBe(direct.id);
 expect(draw.balance).toBe(5680);
 const old=v.shop!.catalog.find(p=>p.tier==="MR")!;
 const recent:string[][]=[];
 for(let i=0;i<9;i++){
   const page=await service.sync("a");
   const goods=page.shop!.catalog.filter(p=>p.tier&&page.shop!.offers.includes(p.id));
   expect(goods.map(p=>p.tier)).toEqual(["MR","MR","MR","MR","SEC","SEC","standard","standard","premium","rushLow","rushLow","rushLow","rushLow","rushHigh","rushHigh"]);
   expect(new Set(goods.slice(0,6).map(p=>p.set)).size).toBeGreaterThanOrEqual(2);
   expect(goods.some(p=>recent.flat().includes(p.id))).toBe(false);
   expect(page.shop!.catalog.some(p=>p.id===direct.id)).toBe(true);
   if(i===1){
     await expect(service.sync("a",undefined,0,buy(old.id,200,page.version,"old-offer"))).rejects.toThrow(ShopConflict);
     const applied=await service.sync("a",undefined,0,{action:"equip",id:direct.id,slot:"avatar",version:page.version});
     expect(costume(applied.shop)?.avatar).toBe(direct.id);
   }
   recent.push(goods.map(p=>p.id));if(recent.length>3)recent.shift();
   at+=7*86400000;
 }
});
it("does not rewrite prior shelves and boosts a new set during its launch month",()=>{
 const at=Date.parse("2027-02-01T00:00:00+08:00");
 const prior=at-7*86400000;
 const pool:Offer[]=Array.from({length:60},(_,i)=>({id:"old-"+i,tier:"premium",set:"old"}));
 const dates={old:"2026-12-28",fresh:"2027-02-01"};
 const before=season(pool,dates)(prior);
 let boosted=0;
 for(let i=0;i<60;i++){
   const updated=season([...pool,{id:"new-"+i,tier:"premium",set:"fresh"}],dates);
   expect(updated(prior)).toEqual(before);
   if(updated(at).includes("new-"+i))boosted++;
 }
 expect(boosted).toBeGreaterThan(0);
});
