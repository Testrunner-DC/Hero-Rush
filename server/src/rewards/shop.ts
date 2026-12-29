import {isStarterRush,type CardDatabase} from "@hero-rush/game-core";
import {equippedAvatarId} from "@hero-rush/protocol";
import {identity} from "./identity.js";
import type {Wallet,Entry} from "./store.js";
import {draftPrices} from "./preview.js";

import portraits from "./portraits.json" with {type:"json"};
import posters from "./posters.json" with {type:"json"};
import {randomInt} from "node:crypto";
import {season,launched,weekIndex,type Offer} from "./rotation.js";
const draws=[
 {id:"art-pack",kind:"art",count:3,price:draftPrices.pack},
 {id:"rush-pack",kind:"art",count:3,price:draftPrices.rushPack},
 {id:"avatar-draw",kind:"avatar",count:1,price:draftPrices.randomAvatar},
 {id:"back-draw",kind:"pair",count:1,price:draftPrices.randomBack},
] as const;
type Kind="art"|"avatar"|"pair";
export type Product=Offer & {id:string;kind:Kind;price:number;numbers:string[];names?:{en:string;zh:string;th:string}};
type Loadout=Record<string,string>;
export type Inventory={draws?:Record<string,string>;owned:Record<string,string>;equipped:Loadout;decks:Record<string,Loadout>};
export type Purchase={action:"buy";id:string;requestId:string;version:number;price:number};
export type Equip={action:"equip";slot:string;id:string;version:number;deck?:string};
export type Intent=Purchase|Equip;
export class ShopConflict extends Error{}
function assert(ok:unknown):asserts ok{if(!ok)throw new ShopConflict();}
export function parseIntent(body:Record<string,unknown>):Intent{
 const {action,id,slot,deck,requestId,version,price}=body;
 assert(typeof id==="string"&&id.length<=64&&typeof version==="number"&&Number.isSafeInteger(version));
 if(action==="buy"){
   assert(Object.keys(body).length===5&&typeof requestId==="string"&&/^[a-z0-9-]{8,64}$/i.test(requestId)&&typeof price==="number");
   return {action,id,version,price,requestId};
 }
 assert(action==="equip"&&typeof slot==="string"&&slot.length<=80&&
   (deck===undefined||typeof deck==="string"&&deck.length>0&&deck.length<=120));
 assert(Object.keys(body).every(k=>["id","action","version","slot","deck"].includes(k)));
 return {action,id,slot,version,deck};
}
export class Shop{
 readonly catalog:Product[]=[];
 private readonly pairs:Product[];
 private readonly rotate;
 constructor(db:CardDatabase,available:readonly string[]){
   const byId=new Map(db.cards.map(c=>[c.id,c]));
   for(const [print] of portraits){
     const c=byId.get(String(print));
     if(!c)throw Error("Unknown avatar source "+print);
     const tier=c.rarity>=10?"premium":"standard";
     this.catalog.push({id:"portrait-"+print,kind:"avatar",price:draftPrices[tier],numbers:[],tier,set:c.package_short});
   }
   this.pairs=posters.map((names,i)=>({id:"poster-"+String(i+1).padStart(2,"0"),kind:"pair",price:draftPrices.backPair,numbers:[],names}));
   this.catalog.push(...this.pairs);
   for(const id of new Set(available)){
     const face=byId.get(id);
     if(!face||face.card_type!==1||face.rarity<10)continue;
     const tier=face.rarity_code==="MR"?"MR":face.rarity_code==="SEC"?"SEC":"exclusive";
     const numbers=[...new Set(db.cards.filter(c=>identity(c)===identity(face)&&c.card_type===face.card_type).map(c=>c.card_no))];
     this.catalog.push({id,kind:"art",price:tier==="SEC"?draftPrices.SEC:draftPrices.MR,numbers,tier,set:face.package_short});
   }
   for(const card of db.cards){
     if(card.card_type!==2||isStarterRush(card))continue;
     const tier=card.rarity>=10?"rushHigh":"rushLow";
     this.catalog.push({id:card.id,kind:"art",price:draftPrices[tier],tier,set:card.package_short,numbers:[card.card_no]});
   }
   this.rotate=season(this.catalog);
 }
 private offers(now:number){
   return [...this.rotate(now),this.pairs[weekIndex(now)%this.pairs.length].id];
 }
 private pool(w:Wallet,draw:typeof draws[number],now:number){
   return this.catalog.filter(p=>p.kind===draw.kind&&!w.inventory?.owned[p.id]
     &&(draw.id==="rush-pack")===(p.tier==="rushLow"||p.tier==="rushHigh")
     &&(draw.kind==="pair"||launched(p,now)));
 }
 view(w:Wallet,now:number){
   const s=w.inventory;
   const offers=this.offers(now);
   const catalog=offers.map(id=>this.catalog.find(p=>p.id===id)!).concat(this.catalog.filter(p=>s?.owned[p.id]&&!offers.includes(p.id)));
   const packs=draws.map(d=>{
     const pool=this.pool(w,d,now);
     const tiers:Record<string,number>={};
     for(const p of pool)if(p.tier)tiers[p.tier]=(tiers[p.tier]??0)+1;
     return {...d,left:pool.length,tiers};
   });
   return {offers,packs,catalog,owned:Object.keys(s?.owned??{}),equipped:s?.equipped??{},decks:s?.decks??{}};
 }
 change(w:Wallet,intent:Intent,at:number,lines:Entry[]){
   const s:Inventory=w.inventory??={owned:{},equipped:{},decks:{}};
   const {id,version}=intent;
   const product=this.catalog.find(p=>p.id===id);
   if(intent.action==="buy"){
     const draw=draws.find(d=>d.id===id);
     const price=draw?.price??product?.price;
     assert(price&&intent.price===price);
     const prior=Object.keys(s.owned).filter(k=>s.owned[k]===intent.requestId);
     if(prior.length){
       assert((s.draws?.["order:"+intent.requestId]??prior[0])===id);
       return false;
     }
     assert(w.version===version&&w.balance>=price);
     const rewards:string[]=[];
     if(draw){
       const pool=this.pool(w,draw,at);
       assert(pool.length>=draw.count);
       while(rewards.length<draw.count)rewards.push(pool.splice(randomInt(pool.length),1)[0].id);
       (s.draws??={})["order:"+intent.requestId]=id;
     }else{
       assert(product&&!s.owned[id]&&this.offers(at).includes(id));
       rewards.push(id);
     }
     for(const key of rewards)s.owned[key]=intent.requestId;
     w.balance-=price;
     lines.push({id,slot:"purchase",at,start:at,delta:-price,balance:w.balance,order:intent.requestId,...(draw&&{rewards})});
   }else{
     const {slot,deck}=intent;
     assert(w.version===version);
     const kind=slot==="avatar"?"avatar":["main","rush","pair"].includes(slot)?"pair":"art";
     assert(kind!=="art");
     assert(!deck||kind!=="avatar");
     const target=deck?(s.decks["deck:"+deck]??={}):s.equipped;
     assert(!deck||Object.keys(s.decks).length<=200);
     if(id&&!(id==="default"&&(deck||slot==="avatar"))){
       assert(product&&s.owned[id]&&product.kind===kind);

     }
     for(const key of slot==="pair"?["main","rush"]:[slot]){
       if(id)target[key]=id;else delete target[key];
     }
     if(deck&&!Object.keys(target).length)delete s.decks["deck:"+deck];
   }
   return true;
 }
}

export type Wardrobe=ReturnType<Shop["view"]>;
export function costume(s:Wardrobe|undefined,deck?:string,deckArt:readonly string[]=[],artOnly=false,accountId?:string){
 const settings={...s?.equipped,...(deck?s?.decks["deck:"+deck]:{})};
 const owned=(id:string,kind:Kind)=>s?.owned.includes(id)&&s.catalog.find(p=>p.id===id&&p.kind===kind);
 const look:{avatar?:string;main?:string;rush?:string;art?:Record<number,{id:string;numbers:string[]}>}={};
 if(!artOnly)for(const k of ["avatar","main","rush"] as const)if(owned(settings[k],k==="avatar"?"avatar":"pair"))look[k]=settings[k];
 if(!artOnly&&accountId)look.avatar=equippedAvatarId(accountId,look.avatar);
 deckArt.forEach((id,index)=>{
   const p=owned(id,"art");
   if(p)(look.art??={})[index]={id:p.id,numbers:p.numbers};
 });
 return Object.keys(look).length?look:undefined;
}
