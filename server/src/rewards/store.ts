import type {SupabaseClient} from "@supabase/supabase-js";

export interface SavedTask {
  slot:string; id:string; start:number; end:number|null; replacedAt?:number;
  command?:string; credited:number; current:number; match?:string;
}
export interface Wallet {
  lastLoginDay?:number;
  inventory?:import("./shop.js").Inventory;
  schema:1; catalog:string; version:number; enrolled:number; through:number;
  balance:number; earned:number; items:SavedTask[];
}
export interface Entry {
  slot:string; id:string; start:number; at:number; delta:number; balance:number;
  match?:string; order?:string; rewards?:string[];
}
export interface RewardStore {
  load(user:string):Promise<Wallet|null>;
  save(user:string,next:Wallet,changes:Entry[]):Promise<boolean>;
  history(user:string,offset:number):Promise<Entry[]>;
}
export function memoryWallets():RewardStore{
  const accounts=new Map<string,Wallet>(),ledger=new Map<string,Entry[]>();
  return {
    load:async user=>structuredClone(accounts.get(user)??null),
    save:async(user,next,changes)=>{
      if(next.version!==(accounts.get(user)?.version??0)+1)return false;
      accounts.set(user,structuredClone(next));
      ledger.set(user,[...structuredClone(changes).reverse(),...(ledger.get(user)??[])]);
      return true;
    },
    history:async(user,offset)=>structuredClone((ledger.get(user)??[]).slice(offset,offset+31))
  };
}

export function databaseWallets(client:SupabaseClient):RewardStore{
  return {
    load:async user=>{
      const {data,error}=await client.from("reward_shadow_v2").select("wallet").eq("actor",user).maybeSingle();
      if(error)throw error;
      return data?.wallet??null;
    },
    save:async(user,next,changes)=>{
      const {data,error}=await client.rpc("settle_reward_shadow_v2",{p_actor:user,p_wallet:next,p_entries:changes});
      if(error)throw error;
      return data===true;
    },
    history:async(user,offset)=>{
      const {data,error}=await client.from("reward_ledger_v2").select("entry").eq("actor",user)
        .order("revision",{ascending:false}).order("position",{ascending:false}).range(offset,offset+30);
      if(error||!data)throw error??Error("Missing reward ledger");
      return data.map(r=>r.entry);
    }
  };
}
