import {reviseSeason,seasonPlanSchema} from "../matchmaking/seasonPlan.js";
import type {SeasonOverview} from "@hero-rush/protocol";
import type { SitePolicy } from "@hero-rush/protocol";
import { initialPolicy, accessAt, revise } from "./sitePolicy.js";
import { createHash, randomBytes } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

type Account = { id:string; username:string; nickname:string; restricted:boolean };
type Audit = { actor:string; action:string; target:string; reason:string; created_at?:string };
export interface AccountPort {
  premium(id:string,enabled?:boolean):Promise<boolean>;
  lookup(username:string):Promise<Account|null>;
  restrict(id:string, restricted:boolean):Promise<void>;
  recheck(id:string, password:string):Promise<boolean>;
  save(id:string, digest:string, expires:string):Promise<void>;
  take(digest:string):Promise<string|null>;
  reset(id:string, password:string):Promise<string>;
  audit(row:Audit):Promise<void>;
  history():Promise<Audit[]>;
  maintenance(value?:SitePolicy):Promise<SitePolicy>;
}

function checked<T extends {data:unknown;error:unknown}>(result:T):T["data"] {
  if (result.error) throw Error("ACCOUNT_STORE_FAILED");
  return result.data;
}
export class SupabaseAccounts implements AccountPort {
  private readonly db:SupabaseClient;
  constructor(private readonly url:string, key:string, private readonly anon:string) {
    this.db = createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
  }
  private async user(id:string) {
    const { user } = checked(await this.db.auth.admin.getUserById(id));
    if (!user?.email || !user.email.endsWith("@users.hero-rush.local")) throw Error("INVALID_ACCOUNT");
    return user;
  }
  async lookup(username:string) {
    const email = username.toLowerCase()+"@users.hero-rush.local";
    const row = checked(await this.db.from("users").select("id,nickname").eq("email",email).maybeSingle());
    if (!row) return null;
    const user = await this.user(row.id);
    if (user.email !== email) return null;
    return {id:row.id, nickname:row.nickname, username:email.split("@")[0],premium:await this.premium(row.id),
      restricted: Date.parse(user.banned_until ?? "") > Date.now()};
  }
  async premium(id:string,enabled?:boolean){
    if(enabled!==undefined)checked(await this.db.from("print_access").upsert({user_id:id,enabled}));
    return checked(await this.db.rpc("print_allowed",{p_id:id}))===true;
  }
  async restrict(id:string, restricted:boolean) {
    await this.user(id);
    checked(await this.db.auth.admin.updateUserById(id,{ ban_duration: restricted ? "876000h" : "none" }));
  }
  async recheck(id:string, password:string) {
    const user = await this.user(id);
    const isolated = createClient(this.url,this.anon,{auth:{persistSession:false,autoRefreshToken:false}});
    const {data,error} = await isolated.auth.signInWithPassword({email:user.email!,password});
    if (error || data.user?.id !== id) return false;
    await isolated.auth.signOut({scope:"local"});
    return true;
  }
  async save(id:string,digest:string,expires:string) {
    checked(await this.db.from("account_recovery_v2").upsert({user_id:id,digest,expires_at:expires}));
  }
  async take(digest:string) {
    return checked(await this.db.rpc("take_recovery_v2",{p_digest:digest})) as string|null;
  }
  async reset(id:string,password:string) {
    const user = await this.user(id);
    if (Date.parse(user.banned_until ?? "") > Date.now()) throw Error("ACCOUNT_DISABLED");
    checked(await this.db.auth.admin.updateUserById(id,{password}));
    return user.email!.split("@")[0];
  }
  async audit(row:Audit) { checked(await this.db.from("access_audit_v2").insert(row)); }
  async history() {
    return checked(await this.db.from("access_audit_v2").select("actor,action,target,reason,created_at")
      .order("id",{ascending:false}).limit(30)) ?? [];
  }
  async maintenance(value?:SitePolicy):Promise<SitePolicy> {
    const table = this.db.from("match_maintenance_v2");
    const fields="notice,revision,config";
    const query = !value ? table.select(fields).eq("singleton",true)
      : table.update({notice:value.notice,revision:value.revision,config:{
        estimate:value.estimate,schedule:value.schedule,broadcast:value.broadcast,seasons:value.seasons,
      }}).eq("singleton",true).eq("revision",value.revision-1).select(fields);
    const row=checked(await query.single())!;
    const policy={...initialPolicy(),...row.config,notice:row.notice,revision:row.revision};
    return {...policy,seasons:seasonPlanSchema.parse(policy.seasons)};
  }
}
export function configuredAccounts() {
  const url = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const anon = process.env.SUPABASE_ANON_KEY ?? process.env.VITE_SUPABASE_ANON_KEY;
  return url && key ? new SupabaseAccounts(url,key,anon ?? "") : undefined;
}

const hash = (token:string) => createHash("sha256").update(token).digest("hex");
export class AccessControls {
  policy=initialPolicy();
  get notice(){ return accessAt(this.policy).notice; }
  private timer?:ReturnType<typeof setTimeout>;
  dispose(){clearTimeout(this.timer);}
  private arm(){
    this.dispose();
    const plan=this.policy.schedule;
    if(this.policy.notice || !plan || Date.now()>=plan.end)return;
    const wait=plan.start-3600000-Date.now();
    if(wait<=0){this.onChange(); return;}
    this.timer=setTimeout(()=>this.arm(),Math.min(wait,2_000_000_000));
    this.timer.unref();
  }
  private changes:Promise<unknown> = Promise.resolve();
  private trail:Audit[] = [];
  onChange:(userId?:string)=>void = ()=>{};
  onPrint:(id:string,enabled:boolean)=>void=()=>{};
  constructor(readonly port?:AccountPort) {}
  async load() { this.policy = await this.port?.maintenance() ?? initialPolicy(); this.arm(); }
  async record(actor:string,action:string,target:string,reason:string) {
    const item = {actor,action,target,reason};
    if (this.port) await this.port.audit(item);
    else {
      this.trail.unshift({...item,created_at:new Date().toISOString()});
      this.trail.length = Math.min(this.trail.length,30);
    }
  }
  history() { return this.port?.history() ?? this.trail; }
  private serial<T>(fn:()=>Promise<T>) {
    const next = this.changes.then(fn,fn);
    this.changes = next.catch(()=>{});
    return next;
  }
  async issue(id:string, password:unknown) {
    if (!this.port || typeof password !== "string" || !password || !await this.port.recheck(id,password)) throw Error();
    const token = randomBytes(32).toString("base64url");
    const expires = new Date(Date.now()+90*86400000).toISOString();
    await this.record(id,"生成恢复凭证",id,"已核验当前密码");
    await this.port.save(id,hash(token),expires);
    return {token,expires};
  }
  async redeem(token:unknown,password:unknown) {
    if (!this.port || typeof token !== "string" || !/^[\w-]{43}$/.test(token)
      || typeof password !== "string" || password.length<10 || password.length>128 || !password.trim()) throw Error();
    const id = await this.port.take(hash(token));
    if (!id) throw Error();
    await this.record(id,"使用恢复凭证",id,"已消费一次性凭证");
    const username = await this.port.reset(id,password);
    this.onChange(id);
    return {username};
  }
  changeSeason(actor:string,input:Record<string,unknown>,inspect:()=>Promise<SeasonOverview>,catalog:import("@hero-rush/game-core").CardDatabase) {
    return this.serial(async()=>{
      const reason=typeof input.reason==="string"?input.reason.trim():"";
      if(!reason||reason.length>160)throw Error("INVALID_REASON");
      const state=await inspect();
      const {next,label}=reviseSeason(this.policy,input,state,catalog);
      const target="season:"+next.revision;
      await this.record(actor,"申请"+label,target,reason);
      const edges=[state.cutover,state.scheduled?state.nextWindow.startsAt:null,
        next.seasons.versions[state.month]?.endsAt,next.seasons.versions[state.nextMonth]?.startsAt];
      if(edges.some(at=>at && at>state.now && Date.parse(at)-Date.now()<60000))throw Error("CUTOVER");
      this.policy=await this.port?.maintenance(next)??next;
      await this.record(actor,label,target,reason);
    });
  }
  change(actor:string, kind:string, input:Record<string,unknown>) {
    return this.serial(async()=>{
      const reason = typeof input.reason === "string" ? input.reason.trim() : "";
      if (!reason || reason.length>160 || typeof input.enabled !== "boolean") throw Error();
      if (kind === "maintenance") {
        const {next,label}=revise(this.policy,input,reason);
        await this.record(actor,"申请"+label,"site:"+next.revision,reason);
        this.policy=await this.port?.maintenance(next) ?? next;
        if(input.action!=="broadcast"){
          if(this.policy.notice){this.dispose();this.onChange();}
          else this.arm();
        }
        await this.record(actor,label,"site:"+next.revision,reason);
        return this.policy;
      }
      if (!["restriction","print"].includes(kind) || typeof input.username!=="string" || !/^[\w-]{3,24}$/.test(input.username)) throw Error();
      const account = await this.port?.lookup(input.username);
      if(kind==="print"){
        if(!account||account.id!==input.id||!this.port)throw Error();
        await this.record(actor,input.enabled?"申请授予异画":"申请撤销异画",account.id,reason);
        const premium=await this.port.premium(account.id,input.enabled);
        this.onPrint(account.id,premium);
        await this.record(actor,premium?"已授予异画":"已撤销异画",account.id,reason);
        return {...account,premium};
      }
      if (!account || account.id !== input.id || !this.port || account.restricted === input.enabled) throw Error();
      await this.record(actor,input.enabled?"申请限制":"申请解除限制",account.id,reason);
      await this.port.restrict(account.id,input.enabled);
      if (input.enabled) this.onChange(account.id);
      await this.record(actor,input.enabled?"已限制":"已解除限制",account.id,reason);
      return {...account,restricted:input.enabled};
    });
  }
}
