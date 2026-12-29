import {battleV2HttpOrigin} from "./battleV2Http";
export const rewardTrial=import.meta.env.VITE_REWARDS_SHADOW==="true";
export interface Task{
 id:string;title:string;lane:"day"|"campaign"|"tactics"|"explore";slot:string;
 current:number;goal:number;points:number;done:boolean;
}
export interface Product{tier?:"MR"|"SEC"|"standard"|"premium"|"exclusive"|"rushLow"|"rushHigh";set?:string;id:string;kind:"art"|"avatar"|"pair";price:number;numbers:string[];names?:{en:string;zh:string;th:string}}
export interface Pack{id:string;kind:Product["kind"];count:number;price:number;left:number;tiers:Record<string,number>}
export interface Wardrobe{
 offers?:string[];packs?:Pack[];
 catalog:Product[];owned:string[];equipped:Record<string,string>;decks:Record<string,Record<string,string>>;
}
export type ShopIntent={action:"buy";id:string;price:number;requestId:string;version:number}|
 {action:"equip";id:string;slot:string;version:number;deck?:string};
export interface Rewards{
 loginAward?:LoginAward;
 dailyLoginPoints:number;
 matchProgress?:{id:string;title:string;before:number;current:number;goal:number;points:number}[];
 receipt?:{id:string;order:string;rewards:string[]};shop?:Wardrobe;debt?:number;
 completed:{id:string;title:string;points:number;match:string}[];
 mode:"shadow";now:number;version:number;balance:number;earned:number;nextDay:number;nextWeek:number;
 daySwap:boolean;weekSwap:boolean;tasks:Task[];more:boolean;
 entries:{at:number;id:string;title:string;delta:number;balance:number;order?:string;rewards?:string[];match?:string;slot:string}[];
}
type Command=ShopIntent|{action:"open";offset:number;match?:string}|{action:"swap";slot:string;requestId:string;version:number};
export interface LoginAward{points:number;day:number}
type ReceiptListener=(award:LoginAward)=>void;
const receipts=new Map<string,ReceiptListener>();
export function onLoginAward(token:string,notify:ReceiptListener){
 receipts.set(token,notify);
 return ()=>{receipts.delete(token);};
}
async function post(token:string,body:Command|{action:"enroll"}){
 const response=await fetch(battleV2HttpOrigin()+"/api/rewards",{method:"POST",redirect:"error",
   headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify(body),
   signal:AbortSignal.timeout(15000)});
 if(!response.ok)throw Error(String(response.status));
 const data=await response.json();
 if(data.loginAward&&(data.ok===true||data.mode==="shadow"))receipts.get(token)?.(data.loginAward);
 return data;
}
export async function rewardsRequest(token:string,body:Command):Promise<Rewards>{
 const view=await post(token,body);
 if(view.mode!=="shadow")throw Error("Unsupported rewards");
 return view;
}
export async function enroll(token:string){await post(token,{action:"enroll"});}
