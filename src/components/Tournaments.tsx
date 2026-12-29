import {useEffect,useRef,useState} from "react";
import {eventsRequest,type Competition,type Result} from "../transport/http/tournaments";
import type {BattleDeckOptionV2} from "../battle-v2/decksV2";
import PublicBoard from "./battle-v2/PublicBoardV2";
import {replayPath} from "../features/battle/presentation/replayLink";

const btn="rounded border border-current/20 bg-white px-2 py-1.5 text-stone-800 hover:border-red-500 disabled:opacity-50";
type Props={token?:string;admin?:boolean;deck?:BattleDeckOptionV2|null;match?:string};
export default function Tournaments(props:Props){
 const [open,set]=useState(false);
 if(!props.token&&!props.admin)return null;
 return <>
  <button className={btn+" text-xs"} onClick={()=>set(true)}>{props.match?"赛事桌":props.admin?"赛事管理与裁判席":"赛事中心"}</button>
  {open&&<Panel {...props} close={()=>set(false)}/>}
 </>;
}
function Panel({token,admin,deck,match,close}:Props&{close:()=>void}){
 const [state,set]=useState<Result>();
 const [error,show]=useState("");
 const [busy,lock]=useState(false);
 const [reason,write]=useState("");
 const [watch,select]=useState("");
 const dialog=useRef<HTMLDialogElement>(null);
 const [title,name]=useState("");
 const [format,change]=useState("swiss");
 const [limit,rounds]=useState(3);
 const [broadcast,allow]=useState(false);
 const request=useRef(0);
 async function run(action:string,d?:Competition,extra:object={}){
  const n=++request.current;
  lock(true);show("");
  try{
   const result=await eventsRequest({action,id:d?.id,version:d?.version,...extra},token);
   if(n===request.current){set(result);write("");}
  }catch(e){if(n===request.current)show((e as Error).message);}
  finally{if(n===request.current)lock(false);}
 }
 useEffect(()=>{
  dialog.current?.showModal();void run("list");
  return ()=>{request.current++;};
 },[token]);
 return <dialog ref={dialog} onCancel={close} className="m-auto max-h-[90vh] w-[min(94vw,960px)] overflow-auto rounded-xl bg-stone-50 p-4 text-left text-sm text-stone-800 shadow-xl backdrop:bg-black/45">
  <header className="sticky top-0 z-10 flex items-center gap-3 bg-stone-50 py-2">
   <b className="mr-auto">{admin?"赛事管理与裁判席":"赛事中心"}</b>
   <button disabled={busy} className={btn} onClick={()=>run("list")}>刷新</button>
   <button className={btn} onClick={close}>关闭</button>
  </header>
  {error&&<p role="alert" className="text-red-700">{error}</p>}
  <fieldset disabled={busy} className="grid min-w-0 gap-4">
   {admin&&<form className="flex flex-wrap items-center gap-2" onSubmit={e=>{e.preventDefault();void run("create",undefined,{title,format,limit,broadcast});}}>
    <input className={btn} placeholder="赛事名称" required maxLength={60} value={title} onChange={e=>name(e.target.value)}/>
    <select className={btn} value={format} onChange={e=>change(e.target.value)}><option value="swiss">瑞士轮</option><option value="knockout">单败淘汰</option></select>
    {format==="swiss"&&<label>轮数 <input type="number" min={1} max={8} className={btn} value={limit} onChange={e=>rounds(Number(e.target.value))}/></label>}
    <label><input type="checkbox" checked={broadcast} onChange={e=>allow(e.target.checked)}/> 延迟公开观战</label>
    <button className={btn}>创建</button>
   </form>}
   {state?.events.length===0&&<p>暂无赛事</p>}
   {state?.events.map(d=>{
    const me=d.players.find(p=>p.id===state.me);
    const label=(id:string)=>d.players.find(p=>p.id===id)?.name??"—";
    const action=(key:string,text:string,extra:object={})=><button className={btn} onClick={()=>run(key,d,extra)}>{text}</button>;
    return <section key={d.id} className="grid gap-2 rounded-lg border bg-white p-3">
     <h2 className="text-base font-bold">{d.title} · {d.format==="swiss"?"瑞士轮":"单败淘汰"} · {d.phase==="open"?"报名签到":d.phase==="closed"?"已归档":"第 "+d.round+" 轮"}</h2>
     <p>报名 {d.players.length}/64 · 已签到 {d.players.filter(p=>p.ready&&!p.drop).length} 人 · {d.broadcast?"公开延迟 30 秒":"不公开观战"}</p>
     <div className="flex flex-wrap gap-2">
      {admin&&d.phase!=="closed"&&action("next",d.round?"下一轮":"开始比赛")}
      {admin&&d.phase==="playing"&&action("close","结赛并登记荣誉")}
      {!admin&&!me&&deck&&d.phase==="open"&&action("join","报名并锁定："+deck.name,{deck:deck.mainDeck,rushDeck:deck.rushDeck})}
      {me&&!me.ready&&!me.drop&&d.phase==="open"&&action("check","签到")}
      {me&&!me.drop&&d.phase!=="closed"&&<button className={btn} onClick={()=>{if(confirm("确认退出本次赛事？"))void run("drop",d);}}>退赛</button>}
     </div>
     <p>排名 · 胜场 / 对手胜场</p>
     <ol className="grid gap-1 sm:grid-cols-2">{d.standings.map((s,i)=><li key={s.id}>{i+1}. {label(s.id)} · {s.score} / {s.tie} {s.drop?"已退赛":""}</li>)}</ol>
     {d.players.filter(p=>p.locked).map(p=><details key={p.id}>
      <summary>{d.awards.find(w=>w.player===p.id)?.title} {p.name} · 锁定卡组</summary>
      <p className="break-words">{p.locked!.deck.join(" ")}</p>冲击卡组：{p.locked!.rushDeck.join(" ")}
     </details>)}
     {d.phase==="playing"&&<>
      {me&&<p>双方用锁定卡组开好友房，关闭凭码观战。进入对局后点「赛事桌」绑定，结束后双方返回大厅确认成绩。</p>}
      {(admin||me)&&<input className={btn} maxLength={200} placeholder={admin?"裁决理由、计时说明或解说内容":"申诉理由"} value={reason} onChange={e=>write(e.target.value)}/>}
     </>}
     {d.tables.map(t=>{
      const own=t.players.includes(state.me);
      const current=d.phase==="playing"&&t.players.length===2&&t.round===d.round;
      const key=d.id+"-"+t.no;
      const act=(cmd:string,text:string,winner?:string)=>action(cmd,text,{no:t.no,reason,winner,match});
      return <div className="grid gap-2 border-t py-2" key={key}>
       <b>第 {t.round} 轮 · 桌 {t.no} · {t.players.map(label).join(" vs ")} {t.players.length===1?"轮空":t.winner?"胜方："+label(t.winner):t.paused?"暂停中":t.linked?"已绑定":"待绑定"}</b>
       {t.appeal&&<p>申诉：{t.appeal}</p>}{t.note&&<p>裁决：{t.note}</p>}
       <div className="flex flex-wrap gap-2">
        {current&&own&&match&&!t.linked&&!t.winner&&act("bind","绑定当前对局")}
        {current&&own&&!t.winner&&t.linked&&!t.confirmed.includes(state.me)&&act("confirm","确认权威成绩")}
        {current&&own&&!t.appeal&&act("appeal","申诉")}
        {current&&admin&&<>
         {t.linked&&!t.winner&&act(t.paused?"resume":"pause",t.paused?"恢复计时":"暂停本桌")}
         {t.appeal&&act("rule","驳回申诉")}
         {t.players.map(id=><span key={id}>{act("rule","判 "+label(id)+" 胜",id)}</span>)}
         {d.broadcast&&act("cast","更新解说")}
        </>}
        {t.match&&t.winner&&own&&<a className={btn} href={replayPath({match:t.match,step:0,event:0})}>查看录像</a>}
        {current&&d.broadcast&&!own&&t.linked&&<button className={btn} onClick={()=>select(watch===key?"":key)}>{watch===key?"收起":"延迟观战"}</button>}
       </div>
       {watch===key&&current&&<Stream key={key} token={token} id={d.id} no={t.no} names={t.players.map(label)}/>}
      </div>;
     })}
     {d.awards.map(w=><p key={w.id}>{w.title} · {label(w.player)} · 凭证 {w.id}</p>)}
     {admin&&<details><summary>裁判与操作记录</summary>{d.log?.map((l,i)=><p key={i}>{new Date(l.at).toLocaleString()} · {l.by} · {l.action} {l.no} {l.note}</p>)}</details>}
    </section>;
   })}
  </fieldset>
 </dialog>;
}

function Stream({token,id,no,names}:{token?:string;id:string;no:number;names:string[]}){
 const [frame,set]=useState<Result["frame"]>();
 const [error,fail]=useState("");
 useEffect(()=>{
  let active=true;
  let timer=0;
  async function poll(){
   try{
    const result=await eventsRequest({action:"watch",id,no},token);
    if(active){set(result.frame);fail("");}
   }catch(e){if(active){set(null);fail((e as Error).message);}}
   if(active)timer=window.setTimeout(poll,3000);
  }
  void poll();return ()=>{active=false;clearTimeout(timer);};
 },[id,no,token]);
 return <div className="rounded bg-stone-900 p-3 text-white">{frame?<><p>延迟画面 · {new Date(frame.at).toLocaleTimeString()} · {frame.cast}</p><PublicBoard board={frame.board} names={names}/></>:error||"等待首个延迟画面（30 秒）"}</div>;
}
