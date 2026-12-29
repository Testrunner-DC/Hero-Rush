import type {Card,CardDatabase} from "@hero-rush/game-core/card";
import {cardPrintIndex} from "./cardVariants";
import type {Wardrobe} from "../transport/http/rewards";
import {defaultAvatarId} from "@hero-rush/protocol/default-avatar";
export function avatar(id?:string,accountId?:string,uploaded?:string|null){
 if(id==="default")uploaded=undefined;
 if(id&&/^portrait-[A-Z]{2}\d{2}-\d{3}-[A-Z]+(?:-v\d+)?$/.test(id))return "/assets/outfits/"+id+".jpg";
 if(id&&["nova","orbit","prism","bolt"].includes(id))return "/assets/outfits/"+id+".svg";
 if(id&&/^default-avatar-(0[1-9]|[12]\d|30)$/.test(id))return "/assets/outfits/default/"+id+".webp";
 return uploaded||(accountId?"/assets/outfits/default/"+defaultAvatarId(accountId)+".webp":undefined);
}
export const defaultBack=(slot:"main"|"rush")=>"/assets/battle/card-back-"+slot+".png";
export function back(id:string|undefined,slot:"main"|"rush"){
 if(id&&/^poster-(0[1-9]|[1-5]\d|60)$/.test(id))return "/assets/outfits/backs/"+id+"-"+slot+".webp?v=poster-2";
}
type PrintEntry={card_no:string;count:number;printId?:string};
export function availableArt(shop:Wardrobe|undefined,no:string){
 return shop?.catalog.filter(p=>p.kind==="art"&&p.numbers.includes(no)&&shop.owned.includes(p.id))??[];
}
// Match the exact main-deck order before shuffle. A dash means the rule print.
export function deckArtIds(shop:Wardrobe|undefined,entries:readonly PrintEntry[]){
 const ids:string[]=[];
 if(!shop)return ids;
 for(const e of entries){
   if(!e||!Number.isSafeInteger(e.count)||e.count<=0||e.count>50-ids.length)return [];
   const p=availableArt(shop,e.card_no).find(a=>a.id===e.printId);
   for(let i=0;i<e.count;i++)ids.push(p?.id??"-");
 }
 return ids.some(id=>id!=="-")?ids:[];
}
export function artKey(no:string,id?:string){return id?no+":"+id:no;}
export function entryFace(cards:ReadonlyMap<string,Card>,e:PrintEntry){
 return cards.get(artKey(e.card_no,e.printId))??cards.get(e.card_no);
}
export function alternateFace(db:CardDatabase,base:Card,id:string){
 const art=cardPrintIndex(db).get(id);
 return art?{...base,id:art.id,image_url:art.image_url,rarity_code:art.rarity_code,rarity:art.rarity}:base;
}
export function dressedMap(db:CardDatabase,base:Map<string,Card>,shop:Wardrobe|undefined,entries:readonly PrintEntry[]){
 let cards=base;
 for(const entry of entries){
   if(!entry?.printId||!availableArt(shop,entry.card_no).some(p=>p.id===entry.printId))continue;
   const original=base.get(entry.card_no);
   if(!original)continue;
   if(cards===base)cards=new Map(base);
   cards.set(artKey(entry.card_no,entry.printId),alternateFace(db,original,entry.printId));
 }
 return cards;
}
