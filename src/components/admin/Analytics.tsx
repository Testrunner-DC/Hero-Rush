import {useState} from "react";
import {accessRequest} from "../../transport/http/adminApi";
type Group={
  key:string;games:number;participants:number;returning:number;complete:number;tracked:number;dropped:number;
  first:number;second:number;turns:number;known:number;waitSeats:number;waitMs:number;
  matrix:{name:string;games:number;wins:number;draws:number}[];
  cards:{name:string;no:string;carried:number;placed:number;activated:number;observed:number;total:number}[];
};
type Sample={sample:number;truncated:boolean;excluded:number;groups:Group[]};
const pct=(n:number,d:number)=>d? (100*n/d).toFixed(1)+"% ("+n+"/"+d+")":"无样本";
export default function Analytics(){
  const [sample,show]=useState<Sample>();
  const [busy,set]=useState(false);
  const [error,fail]=useState(false);
  async function read(){
    set(true);fail(false);
    try{show(await accessRequest<Sample>("analytics"));}catch{fail(true);}finally{set(false);}
  }
  return <section className="rounded-xl border bg-white p-4 text-xs">
    <button className="font-bold text-red-700" disabled={busy} onClick={read}>{busy?"读取中…":"对战运营与环境 · 读取最近 500 局"}</button>
    {error && <span role="alert"> 统计读取失败</span>}
    {sample && <>
      <p className="my-2">终局 {sample.sample} · 排除复核 {sample.excluded} · 不含沙盒。完成指规则胜负或认输；回流按跨 UTC 日重复参赛账号统计，游客仅按连接身份计算。</p>
      {sample.groups.map(g=><Breakdown key={g.key} group={g}/>)}
    </>}
  </section>;
}
function Breakdown({group:g}:{group:Group}){
  const [name,choose]=useState("全部");
  const [query,search]=useState("");
  const [page,move]=useState(0);
  const rows=g.cards.filter(c=>c.name===name && c.no.includes(query.toUpperCase()));
  return <details className="my-2 space-y-2">
    <summary className="cursor-pointer font-semibold">{g.key} · {g.games} 局 · {g.participants} 人</summary>
    <p>完成 {pct(g.complete,g.games)} · 回流 {pct(g.returning,g.participants)} · 发生掉线 {pct(g.dropped,g.tracked)}（缺 {g.games-g.tracked} 局）</p>
    <p>平均匹配 {g.waitSeats?Math.round(g.waitMs/g.waitSeats)+" ms":"无样本"} · {g.waitSeats}/{2*g.games} 席 · 终局平均 {(g.turns/g.games).toFixed(1)} 回合</p>
    <p>先攻胜 {pct(g.first,g.first+g.second)} · 后攻胜 {pct(g.second,g.first+g.second)} · 牌表缺失 {2*g.games-g.known} 席</p>
    <details><summary>体系对阵 · 胜率（不含平局）</summary>
      {g.matrix.map(m=><p key={m.name}>{m.name} · {pct(m.wins,m.games-m.draws)} · 平 {m.draws}</p>)}
    </details>
    <select value={name} onChange={e=>{choose(e.target.value);move(0);}}>
      {[...new Set(g.cards.map(c=>c.name))].map(n=><option key={n}>{n}</option>)}
    </select>
    <input placeholder="卡号" value={query} onChange={e=>{search(e.target.value);move(0);}}/>
    <p>携带按可识别主卡组席位；出场、发动按有记录的携带席位，每席去重。</p>
    <table className="w-full text-left"><thead><tr><th>卡号</th><th>携带</th><th>出场</th><th>发动</th><th>缺记录</th></tr></thead>
      <tbody>{rows.slice(page*30,page*30+30).map(c=><tr key={c.no}><td>{c.no}</td>
        <td>{pct(c.carried,c.total)}</td><td>{pct(c.placed,c.observed)}</td><td>{pct(c.activated,c.observed)}</td><td>{c.carried-c.observed}</td>
      </tr>)}</tbody></table>
    <button disabled={!page} onClick={()=>move(page-1)}>上一页</button> · {page+1} · <button disabled={(page+1)*30>=rows.length} onClick={()=>move(page+1)}>下一页</button>
  </details>;
}
