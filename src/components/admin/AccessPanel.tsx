import { useState } from "react";
import { accessRequest, type AdminOverview } from "../../transport/http/adminApi";

type Account = {id:string; nickname:string; username:string; restricted:boolean;premium:boolean};
type Audit = {actor:string; action:string; reason:string; target:string; created_at:string};
const input = "rounded border border-stone-300 bg-white px-3 py-2 text-sm";
const button = "rounded bg-red-700 px-3 py-2 text-white disabled:opacity-40";
const roles = {owner:"主管理员",support:"客服",referee:"裁判",effects:"卡效审核",operations:"运维"};

export default function AccessPanel({overview,refresh}:{overview:AdminOverview;refresh:()=>Promise<void>}) {
  const [account,setAccount] = useState<Account|null>(null);
  const [username,search] = useState("");
  const [note,reason] = useState("");
  const [notice,setNotice] = useState("");
  const [audit,setAudit] = useState<Audit[]>([]);
  const [busy,setBusy] = useState(false);
  const [result,status] = useState("");
  const run = async (fn:()=>Promise<void>)=>{
    if (busy) return;
    setBusy(true); status("");
    try { await fn(); } catch (e) { status(e instanceof Error?e.message:"请求失败"); }
    finally { setBusy(false); }
  };
  const ops = overview.role==="operations" || overview.role==="owner";
  return <section className="space-y-3 rounded-xl border bg-[var(--msa-surface)] p-4 text-xs">
    <b>{roles[overview.role]} · {overview.persistent?"数据库已配置":"本机临时模式，账号管理不可用"}</b>
    {(overview.role==="support"||overview.role==="owner") && <div className="space-y-2">
      <form className="flex flex-wrap gap-2" onSubmit={e=>{
        e.preventDefault();
        void run(async()=>{
          setAccount(null);
          const found = await accessRequest<Account|null>("accounts",{action:"lookup",username:username.trim()});
          setAccount(found);
          if (!found) status("未找到该用户名");
        });
      }}>
        <input className={input} aria-label="用户名" placeholder="完整用户名" value={username} disabled={busy} required
          onChange={e=>{search(e.target.value);setAccount(null);reason("");}}/>
        <button className={button} disabled={busy||!overview.persistent}>查询账号</button>
      </form>
      {account && <div className="flex flex-wrap items-center gap-2">
        <span>{account.username} · {account.nickname} · {account.restricted?"受限":"正常"}</span>
        <input className={input} value={note} maxLength={160} onChange={e=>reason(e.target.value)} placeholder="操作原因（必填）"/>
        <button className={button} disabled={busy||!note.trim()} onClick={()=>void run(async()=>{
          if (!window.confirm((account.restricted?"解除限制：":"限制登录及联机：")+account.username+"？")) return;
          setAccount(await accessRequest<Account>("accounts",{action:"restrict",id:account.id,username:account.username,enabled:!account.restricted,reason:note}));
          reason(""); status("账号状态已更新");
        })}>{account.restricted?"解除限制":"限制账号"}</button>
        {overview.role==="owner" && <button className={button} disabled={busy||!note.trim()} onClick={()=>void run(async()=>{
          if(!confirm(account.username+(account.premium?" · 撤销异画？":" · 授予异画？")))return;
          setAccount(await accessRequest<Account>("accounts",{action:"print",id:account.id,username:account.username,enabled:!account.premium,reason:note}));
          reason("");status("异画权限已更新，已开局的卡组保持不变");
        })}>{account.premium?"撤销异画":"授予异画"}</button>}
      </div>}
    </div>}
    {ops && <>
      <p>新对局：{overview.notice?"暂停 · "+overview.notice:"开放"}。维护会取消排队，已开始的对局仍可继续和重连。</p>
      <div className="flex flex-wrap gap-2">
        <input className={input+" flex-1"} value={notice} onChange={e=>setNotice(e.target.value)} maxLength={160}
          placeholder={overview.notice?"解除原因（内部记录）":"维护公告（玩家可见）"}/>
        <button className={button} disabled={busy||!notice.trim()} onClick={()=>void run(async()=>{
          if (!window.confirm(overview.notice?"确认重新开放匹配？":"确认暂停新开局并取消排队？")) return;
          await accessRequest("maintenance",{enabled:!overview.notice,reason:notice});
          setNotice(""); await refresh(); status("维护状态已更新");
        })}>{overview.notice?"解除维护":"开启维护"}</button>
        <button disabled={busy} onClick={()=>void run(async()=>setAudit(await accessRequest<Audit[]>("audit")))}>查看最近 30 条操作</button>
      </div>
      {audit.length>0 && <ol className="max-h-52 overflow-auto">{audit.map((row,i)=><li key={i} className="break-all border-t py-1">
        {new Date(row.created_at).toLocaleString()} · {row.actor} · {row.action} · {row.target} · {row.reason}</li>)}</ol>}
    </>}
    {result && <p role="status">{result}</p>}
  </section>;
}
