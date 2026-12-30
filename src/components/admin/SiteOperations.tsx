import {useEffect,useState} from "react";
import type {BroadcastRules,SitePolicy} from "@hero-rush/protocol";
import {accessRequest} from "../../transport/http/adminApi";

const hour=3600000;
const beijing=(time:number)=>new Date(time+8*hour).toISOString().slice(0,16);
const stamp=(value:string)=>Date.parse(value+"+08:00");
const format=(time:number)=>beijing(time).replace("T"," ");

export default function SiteOperations({broadcast,refresh}:{broadcast:boolean;refresh:()=>Promise<void>}){
  const [policy,set]=useState<SitePolicy>();
  const [busy,working]=useState(false);
  const [status,note]=useState("");
  useEffect(()=>{
    let live=true;
    accessRequest<SitePolicy>("maintenance").then(row=>{if(live)set(row);},()=>{if(live)note("读取失败，请刷新后重试。");});
    return ()=>{live=false;};
  },[]);
  async function save(body:object,question:string){
    if(!policy||busy||!window.confirm(question))return;
    working(true);
    try{
      const updated=await accessRequest<SitePolicy>("maintenance",{...body,revision:policy.revision});
      set(updated);note("设置已生效 · 版本 "+updated.revision);
      await refresh();
    }catch{note("请刷新核对最新状态、时间和参数，确认后再试。");}
    finally{working(false);}
  }
  return <>
    {status&&<p className="adm-note" role="status">{status}</p>}
    {policy?<fieldset key={policy.revision} disabled={busy} className="min-w-0">
      {broadcast?<Rules initial={policy.broadcast} save={save}/>:<Maintenance policy={policy} save={save}/>}
    </fieldset>:!status&&"读取中…"}
  </>;
}

type Save=(body:object,question:string)=>Promise<void>;
function Maintenance({policy:p,save}:{policy:SitePolicy;save:Save}){
  const plan=p.schedule;
  const [start,from]=useState(plan?beijing(plan.start):"");
  const [end,to]=useState(plan?beijing(plan.end):"");
  const [hours,lead]=useState(plan?.hours??2);
  const [estimate,setHours]=useState(2);
  const [reason,edit]=useState("");
  const [message,announce]=useState(plan?.message??"");
  const [cancel,why]=useState("");
  const [now,tick]=useState(Date.now);
  useEffect(()=>{const id=setInterval(()=>tick(Date.now()),10000);return ()=>clearInterval(id);},[]);
  const locked=plan&&now>=plan.start-hour&&now<plan.end;
  const valid=stamp(start)>now&&stamp(end)>stamp(start)&&stamp(end)-stamp(start)<=168*hour;
  return <>
    <p className="adm-note">{p.notice||locked?"已暂停新对局":"新对局开放"} · 北京时间 UTC+8。暂停时清空等待队列，保留已开局的操作和重连。</p>
    <section className="adm-box">
      <h2>即时维护 · {p.notice?"已开启":"未开启"}</h2>
      {p.notice&&<p>{p.notice} {p.estimate&&" · 预计至 "+format(p.estimate)}</p>}
      <small>即时维护优先，预计时间仅供提示，须手动解除。解除后仍按预约执行。</small>
      <form className="adm-actions" onSubmit={e=>{e.preventDefault();void save({action:"immediate",enabled:!p.notice,reason,hours:estimate},
        p.notice?"解除即时维护并恢复预约策略？":"现在暂停新开局并清空排队？");}}>
        {!p.notice&&<label>预计小时<input type="number" min={1} max={168} value={estimate} onChange={e=>setHours(+e.target.value)}/></label>}
        <label className="grow">{p.notice?"解除原因 · 仅内部":"维护公告 · 玩家可见"}<input required maxLength={160} value={reason} onChange={e=>edit(e.target.value)}/></label>
        <button disabled={!reason.trim()}>{p.notice?"解除即时维护":"立即维护"}</button>
      </form>
    </section>
    <section className="adm-box">
      <h2>预约维护 · {plan?(now>=plan.end?"已结束":now>=plan.start?"维护中":locked?"已停止开局":"已预约"):"未预约"}</h2>
      {plan&&<p>{format(plan.start)} 至 {format(plan.end)} · {plan.message}</p>}
      <small>开始前 1 小时停止新开局，结束时自动恢复。单次最长 7 天。</small>
      <form onSubmit={e=>{e.preventDefault();void save({action:"schedule",enabled:true,start:stamp(start),end:stamp(end),reason:message,hours},
        "确认"+(plan?"替换":"发布")+"预约？"+(stamp(start)-hour<=now?"将立即暂停新对局。":""));}}>
        <div className="adm-actions">
          <label>开始<input type="datetime-local" required value={start} onChange={e=>from(e.target.value)}/></label>
          <label>结束<input type="datetime-local" required value={end} onChange={e=>to(e.target.value)}/></label>
          <label>提前公告（小时）<input type="number" min={1} max={168} value={hours} onChange={e=>lead(+e.target.value)}/></label>
        </div>
        {start&&<p className="adm-note">停止开局：{format(stamp(start)-hour)}{!valid&&" · 请选择未来的开始时间和有效的结束时间"}</p>}
        <div className="adm-actions">
          <label className="grow">预约公告 · 玩家可见<input required maxLength={160} value={message} onChange={e=>announce(e.target.value)}/></label>
          <button disabled={!valid||!message.trim()}>{plan?"替换预约":"发布预约"}</button>
        </div>
      </form>
      {plan&&<div className="adm-actions"><label>取消原因 · 仅内部<input maxLength={160} value={cancel} onChange={e=>why(e.target.value)}/></label>
        <button disabled={!cancel.trim()} onClick={()=>void save({action:"schedule",enabled:false,reason:cancel},"确认清除本次预约？")}>清除预约</button></div>}
    </section>
  </>;
}

function Rules({initial,save}:{initial:BroadcastRules;save:Save}){
  const [rules,set]=useState(initial);
  const [reason,edit]=useState("");
  const number=(key:"streakMin"|"breakerMin"|"duration"|"delay"|"interval",title:string,min:number,max:number)=>
    <label>{title}<input type="number" required min={min} max={max} value={rules[key]} onChange={e=>set({...rules,[key]:+e.target.value})}/></label>;
  return <form className="adm-box" onSubmit={e=>{e.preventDefault();void save({action:"broadcast",enabled:rules.enabled,broadcast:rules,reason},"确认更新大厅排位广播？");}}>
    <h2>大厅快讯</h2>
    <small>仅统计本赛季有效排位赛果，按胜者结算后段位筛选。修改后重新计算最近五条。</small>
    <div className="adm-actions">{(["enabled","promotion","streak","breaker"] as const).map((k,i)=>
      <button key={k} type="button" aria-pressed={rules[k]} style={{background:rules[k]?"#203b88":"#555f72"}} onClick={()=>set({...rules,[k]:!rules[k]})}>
        {["排位广播","晋升大师","连胜","终结连胜"][i]} · {rules[k]?"开":"关"}</button>)}</div>
    <div className="adm-actions">
      <label>最低段位<select value={rules.tier} onChange={e=>set({...rules,tier:+e.target.value})}>
        {["不限","白银","黄金","钻石","大师"].map((label,i)=><option key={label} value={i}>{label}</option>)}</select></label>
      {number("streakMin","连胜场次",2,100)}{number("breakerMin","终结连胜场次",2,100)}
    </div>
    <h2>播放节奏（秒）</h2>
    <div className="adm-actions">{number("delay","首次延迟",0,120)}{number("duration","展示时长",5,120)}{number("interval","条目间隔",3,600)}</div>
    <div className="adm-actions"><label className="grow">调整原因 · 仅内部<input maxLength={160} value={reason} onChange={e=>edit(e.target.value)}/></label>
      <button disabled={!reason.trim()}>保存广播设置</button></div>
  </form>;
}
