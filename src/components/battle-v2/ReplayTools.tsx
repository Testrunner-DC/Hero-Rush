import {MissionResult} from "./MissionResult";
import {rewardTrial} from "../../transport/http/rewards";
import {useEffect,useState} from "react";
import {Link,useNavigate} from "react-router-dom";
import {loadReplay,type ReplayDocumentV2} from "../../transport/http/replayApi";
import {battleReport,writeReplay} from "../../features/battle/presentation/replayFile";
import {replayPath} from "../../features/battle/presentation/replayLink";
import type {SandboxLaunchStateV2} from "../../battle-v2/sandboxLaunchV2";

export function ReplayStats({doc,links=false}:{doc:ReplayDocumentV2;links?:boolean}){
  const {sides,turns,changes}=battleReport(doc);
  const navigate=useNavigate();
  const practice=()=>{
    if(!doc.practiceDeck)return;
    const setup={...doc.practiceDeck,deckName:"本局开局卡组"};
    const state:SandboxLaunchStateV2={source:"battle-lobby",seed:crypto.randomUUID(),opponent:"standard",
      players:[{...setup,name:"我方"},{...setup,name:"镜像练习"}]};
    navigate("/battle/sandbox",{state});
  };
  return <section className="my-2 max-h-48 overflow-auto rounded-lg bg-stone-50 p-2 text-xs">
    <table className="w-full text-center"><thead><tr><th>战报</th><th>号召</th><th>攻击</th><th>破绽成功</th><th>{doc.frames?"冲击卡":"破绽得分"}</th></tr></thead>
      <tbody>{sides.map((s,i)=><tr key={i}><th className="max-w-24 truncate">{s.name}</th>
        <td>{s.summons}</td><td>{s.attacks}</td><td>{s.hits}</td><td>{s.rush}</td></tr>)}</tbody>
    </table>
    {changes.length>0 && <p className="mt-1 break-words">冲击卡变化：{changes.map(c=>c.score).join(" → ")}</p>}
    <div className="mt-1 flex flex-wrap gap-2 font-semibold text-red-700">
      {links && turns.map(point=><Link key={point.turn} to={replayPath({...point,match:doc.fact.matchId})}>回合 {point.turn}</Link>)}
      {doc.practiceDeck && <button onClick={practice}>用我的开局卡组镜像练习</button>}
    </div>
  </section>;
}

export function ResultReport({token,id,mode}:{token:string;id:string;mode?:"casual"|"ranked"}){
  const [data,set]=useState<ReplayDocumentV2>();
  const [failed,fail]=useState(false);
  const [retry,again]=useState(0);
  useEffect(()=>{
    let active=true;
    fail(false);
    loadReplay(id,token).then(doc=>{if(active && doc.fact.matchId===id)set(doc);},
      ()=>{if(active)fail(true);});
    return ()=>{active=false;};
  },[id,token,retry]);
  const match=data?.fact.matchId===id?data:undefined;
  return <>
    {rewardTrial&&(mode||match&&match.fact.mode!=="private")&&<MissionResult token={token} id={id}/>}
    {match?<ReplayStats doc={match} links/>:failed
      ?<button className="text-xs" onClick={()=>again(n=>n+1)}>战报尚未就绪 · 重试</button>:<p className="text-xs">正在读取战报…</p>}
  </>;
}
export function ReplayTools({doc,at,end,seek,initial}:{doc:ReplayDocumentV2;at:number;end:number;seek:(p:number)=>void;initial?:number[]}){
  const key="hra:marks:"+doc.fact.engineVersion+":"+doc.fact.matchId;
  const [marks,update]=useState<number[]>(()=>{
    if(initial)return initial;
    try{
      const saved=JSON.parse(localStorage.getItem(key)??"[]");
      if(Array.isArray(saved))return saved.filter(n=>Number.isInteger(n)&&n>=0&&n<=end).slice(0,100);
    }catch{/* storage disabled */}
    return [];
  });
  const [message,say]=useState("");
  const toggle=()=>{
    if(marks.length>=100 && !marks.includes(at))return say("每局最多 100 个书签");
    const next=marks.includes(at)?marks.filter(m=>m!==at):[...marks,at].sort((a,b)=>a-b);
    update(next); say("");
    if(!initial)try{localStorage.setItem(key,JSON.stringify(next));}catch{say("浏览器不允许保存，请导出录像");}
  };
  function download(){
    try{
      const link=document.createElement("a");
      link.href=URL.createObjectURL(new Blob([writeReplay(doc,at,marks)],{type:"application/json"}));
      link.download="HRA-"+doc.fact.matchId+".json";link.click();
      setTimeout(()=>URL.revokeObjectURL(link.href),1000);
    }catch{say("不支持的录像版本或数据过大，无法导出");}
  }
  return <div className="my-2 flex flex-wrap gap-2 text-xs text-red-700">
    <button onClick={toggle}>{marks.includes(at)?"移除书签":"标记当前步骤"}</button>
    {marks.map(p=><button key={p} onClick={()=>seek(p)}>★ {p}</button>)}
    <button onClick={download}>导出公开录像</button>
    {message && <span role="status">{message}</span>}
  </div>;
}
