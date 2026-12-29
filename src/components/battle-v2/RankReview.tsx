import {useState} from "react";
import {rankAppeal,type ReviewRow} from "../../transport/http/rankedApi";
import {accessRequest} from "../../transport/http/adminApi";

const actions={read:"查询",appeal:"申诉",hold:"暂扣",void:"作废",restore:"恢复计分",confirm:"维持判定"};
const states={valid:"正常计分",hold:"暂扣中",void:"已作废"};
export default function RankReview({match,token}:{match?:string;token?:string}){
  const staff=!match;
  const [id,choose]=useState(match??"");
  const [reason,write]=useState("");
  const [history,show]=useState<ReviewRow[]>();
  const [recent,list]=useState<ReviewRow[]>([]);
  const [busy,lock]=useState(false);
  const [error,notify]=useState("");
  const latest=history?.[0];
  async function act(action:keyof typeof actions|"list",key=id){
    lock(true);notify("");
    try{
      const data={matchId:key,action,reason,version:latest?.version??0};
      if(action==="list"){list(await accessRequest<ReviewRow[]>("ranked"));return;}
      const rows=staff?await accessRequest<ReviewRow[]>("ranked",data):await rankAppeal(token!,data);
      choose(key);show(rows);write("");
    }catch{notify("请求未完成，请核对对局号和状态；同一玩家每局只可申诉一次。");}
    finally{lock(false);}
  }
  return <details className="my-3 rounded-xl border bg-white p-3 text-xs">
    <summary className="cursor-pointer font-semibold text-red-700">{staff?"排位复核":"排位申诉"}</summary>
    <fieldset className="mt-2 grid gap-2 disabled:opacity-60" disabled={busy}>
      {staff && <>
        <button onClick={()=>act("list")}>刷新最近处理与申诉</button>
        <ol className="max-h-36 overflow-auto">{recent.map(r=><li key={r.match_id+r.version}>
          <button onClick={()=>act("read",r.match_id)}>{actions[r.action]} · {r.match_id}</button>
        </li>)}</ol>
        <input className="rounded border p-2" placeholder="排位对局号" value={id} onChange={e=>{choose(e.target.value.trim());show(undefined);write("");}}/>
      </>}
      <button disabled={!id} onClick={()=>act("read")}>查询处理状态</button>
      {history && <>
        <strong>{states[latest?.state??"valid"]}</strong>
        <ol className="max-h-32 overflow-auto">{history.map(row=><li className="break-all" key={row.version}>
          {new Date(row.created_at).toLocaleString()} · {actions[row.action]} → {states[row.state]} {staff && row.actor+" · "+row.reason}
        </li>)}</ol>
        <input className="rounded border p-2" placeholder={staff?"裁判处理原因":"填写申诉原因"} maxLength={300} value={reason} onChange={e=>write(e.target.value)}/>
        <div className="flex flex-wrap gap-2">
          {(staff?["hold","void","restore","confirm"] as const:["appeal"] as const).map(action=>
            <button key={action} className="rounded bg-red-700 px-3 py-2 text-white disabled:opacity-40"
              disabled={!reason.trim() || (action==="confirm" && latest?.action!=="appeal") || (action==="appeal" && latest?.action==="appeal")}
              onClick={()=>{if(confirm(actions[action]+" · "+id+"？"))void act(action);}}>{actions[action]}</button>)}
        </div>
      </>}
      {error && <p role="alert">{error}</p>}
    </fieldset>
  </details>;
}
