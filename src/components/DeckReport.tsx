import { useEffect,useState } from "react";
import { Link } from "react-router-dom";
import { deckReport,recordDeckEvent,type VersionReport } from "../services/deckVersions";
import { publicDeckPath } from "../features/decks/deckLinks";

export default function DeckReport({id,owner,revision,refresh}:{
  id:string; owner?:string; revision:number; refresh:number
}){
  const [report,show]=useState<VersionReport>();
  const [failed,fail]=useState(false);
  const [busy,wait]=useState(false);
  const [version,reload]=useState(0);
  useEffect(()=>{
    let active=true;
    const update=async()=>{
      if(owner) await recordDeckEvent(owner,id,revision,"view");
      const result=await deckReport(id);
      if(active) { show(result);fail(false); }
    };
    update().catch(()=>{if(active)fail(true);});
    return ()=>{active=false;};
  },[owner,id,revision,version,refresh]);
  const change=async(kind:"track"|"like")=>{
    if(!owner || !report || busy) return;
    wait(true);
    try{
      await recordDeckEvent(owner,id,revision,kind,!report.mine.includes(kind));
      reload(n=>n+1);
    }catch{fail(true);}finally{wait(false);}
  };
  if(failed) return <button className="text-xs text-red-700" onClick={()=>reload(n=>n+1)}>版本统计读取失败 · 重试</button>;
  if(!report)return null;
  const rate=(wins:number,n:number)=>(100*wins/n).toFixed(1)+"%";
  return <div className="ml-6 max-h-32 space-y-1 overflow-auto text-xs">
    <div className="flex flex-wrap items-center gap-3">
      <b>v{revision}</b> 浏览 {report.views} · 复制 {report.copies} · 赞 {report.likes}
      {owner && <>
        <button className="text-red-700" disabled={busy} onClick={()=>change("like")}>{report.mine.includes("like")?"取消赞":"点赞"}</button>
        <button className="text-red-700" disabled={busy} onClick={()=>change("track")}>{report.mine.includes("track")?"解除排位关联":"将后续同构筑排位关联至此版本"}</button>
      </>}
    </div>
    <details><summary className="cursor-pointer">已关联排位 {report.samples} 次 · {report.wins===null?"不足 5 次不显示胜率":rate(report.wins,report.samples)} · 查看版本与对局</summary>
      <div className="flex flex-wrap gap-2 py-2">{report.versions.map(v=>
        <Link key={v.id} className="underline" to={publicDeckPath("public",v.id)}>v{v.revision}</Link>)}</div>
      <p>互动按登录账号去重。每人同时关联一个版本；自动冲击卡仅核对主卡组，自选则核对全部 59 张。</p>
      {report.groups.map(g=><p key={g.opponent}>对阵 {g.opponent} · {g.n} 次 · {rate(g.wins,g.n)}</p>)}
    </details>
  </div>;
}
