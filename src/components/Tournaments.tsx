import {useEffect,useRef,useState} from "react";
import type {Competition} from "../transport/http/tournaments";
import {useTournaments} from "../hooks/useTournaments";
import Stream from "./TournamentStream";

const btn="rounded border border-current/20 bg-white px-2 py-1.5 text-stone-800 hover:border-red-500 disabled:opacity-50";
export default function Tournaments(){
 const [open,set]=useState(false);
 return <>
  <button className={btn+" text-xs"} onClick={()=>set(true)}>赛事管理与裁判席</button>
  {open&&<Panel close={()=>set(false)}/>}
 </>;
}
function Panel({close}:{close:()=>void}){
 const {state,busy,error,run:send}=useTournaments();
 const [reason,write]=useState("");
 const [watch,select]=useState("");
 const dialog=useRef<HTMLDialogElement>(null);
 const [title,name]=useState("");
 const [format,change]=useState("swiss");
 const [limit,rounds]=useState(3);
 const [broadcast,allow]=useState(false);
 async function run(action:string,d?:Competition,extra?:object){
   if(await send(action,d,extra))write("");
 }
 useEffect(()=>{dialog.current?.showModal();},[]);
 return <dialog ref={dialog} onCancel={close} className="m-auto max-h-[90vh] w-[min(94vw,960px)] overflow-auto rounded-xl bg-stone-50 p-4 text-left text-sm text-stone-800 shadow-xl backdrop:bg-black/45">
  <header className="sticky top-0 z-10 flex items-center gap-3 bg-stone-50 py-2">
   <b className="mr-auto">赛事管理与裁判席</b>
   <button disabled={busy} className={btn} onClick={()=>run("list")}>刷新</button>
   <button className={btn} onClick={close}>关闭</button>
  </header>
  {error&&<p role="alert" className="text-red-700">{error}</p>}
  <fieldset disabled={busy} className="grid min-w-0 gap-4">
   <form className="flex flex-wrap items-center gap-2" onSubmit={e=>{e.preventDefault();void run("create",undefined,{title,format,limit,broadcast});}}>
    <input className={btn} placeholder="赛事名称" required maxLength={60} value={title} onChange={e=>name(e.target.value)}/>
    <select className={btn} value={format} onChange={e=>change(e.target.value)}><option value="swiss">瑞士轮</option><option value="knockout">单败淘汰</option></select>
    {format==="swiss"&&<label>轮数 <input type="number" min={1} max={8} className={btn} value={limit} onChange={e=>rounds(Number(e.target.value))}/></label>}
    <label><input type="checkbox" checked={broadcast} onChange={e=>allow(e.target.checked)}/> 延迟公开观战</label>
    <button className={btn}>创建</button>
   </form>
   {state?.events.length===0&&<p>暂无赛事</p>}
   {state?.events.map(d=>{
    const label=(id:string)=>d.players.find(p=>p.id===id)?.name??"—";
    const action=(key:string,text:string,extra:object={})=><button className={btn} onClick={()=>run(key,d,extra)}>{text}</button>;
    return <section key={d.id} className="grid gap-2 rounded-lg border bg-white p-3">
     <h2 className="text-base font-bold">{d.title} · {d.format==="swiss"?"瑞士轮":"单败淘汰"} · {d.phase==="open"?"报名签到":d.phase==="closed"?"已归档":"第 "+d.round+" 轮"}</h2>
     <p>报名 {d.players.length}/64 · 已签到 {d.players.filter(p=>p.ready&&!p.drop).length} 人 · {d.broadcast?"公开延迟 30 秒":"不公开观战"}</p>
     <div className="flex flex-wrap gap-2">
      {d.phase!=="closed"&&action("next",d.round?"下一轮":"开始比赛")}
      {d.phase==="playing"&&action("close","结赛并登记荣誉")}
     </div>
     <p>排名 · 胜场 / 对手胜场</p>
     <ol className="grid gap-1 sm:grid-cols-2">{d.standings.map((s,i)=><li key={s.id}>{i+1}. {label(s.id)} · {s.score} / {s.tie} {s.drop?"已退赛":""}</li>)}</ol>
     {d.players.filter(p=>p.locked).map(p=><details key={p.id}>
      <summary>{d.awards.find(w=>w.player===p.id)?.title} {p.name} · 锁定卡组</summary>
      <p className="break-words">{p.locked!.deck.join(" ")}</p>冲击卡组：{p.locked!.rushDeck.join(" ")}
     </details>)}
     {d.phase==="playing"&&<>
      <input className={btn} maxLength={200} placeholder="裁决理由、计时说明或解说内容" value={reason} onChange={e=>write(e.target.value)}/>
     </>}
     {d.tables.map(t=>{
      const own=t.players.includes(state.me);
      const current=d.phase==="playing"&&t.players.length===2&&t.round===d.round;
      const key=d.id+"-"+t.no;
      const act=(cmd:string,text:string,winner?:string)=>action(cmd,text,{no:t.no,reason,winner});
      return <div className="grid gap-2 border-t py-2" key={key}>
       <b>第 {t.round} 轮 · 桌 {t.no} · {t.players.map(label).join(" vs ")} {t.players.length===1?"轮空":t.winner?"胜方："+label(t.winner):t.paused?"暂停中":t.live?"比赛中":t.needsRuling||t.appeal?"等待裁判判定":t.linked?"正在记录成绩":"等待入场"}</b>
       {t.appeal&&<p>申诉：{t.appeal}</p>}{t.note&&<p>裁决：{t.note}</p>}
       <div className="flex flex-wrap gap-2">
        {current&&<>
         {t.live&&!t.winner&&act(t.paused?"resume":"pause",t.paused?"恢复计时":"暂停本桌")}
         {t.appeal&&act("rule","驳回申诉")}
         {t.players.map(id=><span key={id}>{act("rule","判 "+label(id)+" 胜",id)}</span>)}
         {d.broadcast&&act("cast","更新解说")}
        </>}
        {current&&d.broadcast&&!own&&t.live&&<button className={btn} onClick={()=>select(watch===key?"":key)}>{watch===key?"收起":"延迟观战"}</button>}
       </div>
       {watch===key&&current&&<Stream key={key} id={d.id} no={t.no} names={t.players.map(label)}/>}
      </div>;
     })}
     {d.awards.map(w=><p key={w.id}>{w.title} · {label(w.player)} · 凭证 {w.id}</p>)}
     <details><summary>裁判与操作记录</summary>{d.log?.map((l,i)=><p key={i}>{new Date(l.at).toLocaleString()} · {l.by} · {l.action} {l.no} {l.note}</p>)}</details>
    </section>;
   })}
  </fieldset>
 </dialog>;
}
