import {createHash} from "node:crypto";
import {periodOf} from "./preview.js";

export type Tier="MR"|"SEC"|"standard"|"premium"|"exclusive"|"rushLow"|"rushHigh";
export type Offer={id:string;tier?:Tier;set?:string};
const week=7*86400000;
const base=periodOf(Date.parse("2026-12-28T00:00:00+08:00")).weekStart;
export function weekIndex(now:number){
 return Math.max(0,Math.floor((periodOf(now).weekStart-base)/week));
}
// Record the first eligible Monday alongside each catalog extension. Never use
// the process start date, which would renew the boost after every restart.
export const launches:Readonly<Record<string,string>>={
 BP01:"2026-12-28",SP01:"2026-12-28",SD01:"2026-12-28",SD02:"2026-12-28",
 SD03:"2026-12-28",SD04:"2026-12-28",BP02:"2026-12-28",SD05:"2026-12-28",SD06:"2026-12-28",
 PB01:"2026-12-28",PB02:"2026-12-28",CB01:"2026-12-28",EB01:"2026-12-28",TB01:"2026-12-28",LP01:"2026-12-28"
};
export function season(items:Offer[],dates=launches){
 const rows=items.filter(p=>p.tier).map(p=>{
   const date=dates[p.set!];
   if(!date)throw Error("Register the product launch week: "+p.set);
   const start=periodOf(Date.parse(date+"T00:00:00+08:00")).weekStart;
   if(!Number.isFinite(start))throw Error("Invalid product launch week");
   return {...p,start};
 }).sort((a,b)=>a.id.localeCompare(b.id,"en"));
 const cache=new Map<number,string[]>();
 const last=new Map<string,number>();
 let cursor=base;
 function build(at:number){
   const result:string[]=[];
   const used=new Set<string>(),prints=new Set<string>();
   for(const [tier,limit] of [["MR",4],["SEC",2],["standard",2],["premium",1],["rushLow",4],["rushHigh",2]] as const){
     const pool=rows.filter(p=>p.tier===tier&&p.start<=at);
     for(let n=0;n<limit&&pool.length;n++){
       const score=(p:typeof pool[number])=>{
         const age=(at-(last.get(p.id)??-Infinity))/week;
         const weight=at-p.start<4*week?3:1;
         const u=(createHash("sha256").update(at+":"+n+":"+p.id).digest().readUInt32BE()+1)/4294967297;
         const print=p.id.replace(/-(MR|SEC)$/,"");
         // Prefer unseen prints, then distinct products. If exhausted, use the oldest repeat.
         return Math.max(0,4-age)*1000+(prints.has(print)?100:0)+(used.has(p.set!)?30:0)-Math.log(u)/weight;
       };
       const pick=pool.map((p,i)=>({i,s:score(p)})).sort((a,b)=>a.s-b.s)[0];
       const [p]=pool.splice(pick.i,1);
       result.push(p.id);
       used.add(p.set!);prints.add(p.id.replace(/-(MR|SEC)$/,""));last.set(p.id,at);
     }
     if(tier==="SEC"||tier==="premium"){used.clear();prints.clear();}
   }
   cache.set(at,result);
 }
 return (now:number)=>{
   const at=Math.max(base,periodOf(now).weekStart);
   while(cursor<=at){build(cursor);cursor+=week;}
   return cache.get(at)!;
 };
}
export function launched(p:Offer,now:number){
 return !!p.set&&periodOf(Date.parse(launches[p.set]+"T00:00:00+08:00")).weekStart<=Math.max(base,now);
}
