import {Link} from "react-router-dom";
import type {StudyGroup,StudyReport} from "@hero-rush/protocol";
import {useLocale} from "../../i18n/locale";
import {ci,gap,pct,queryFor,tally,terms} from "./studyView";

type Props={data:StudyReport;q:URLSearchParams;name:(no:string)=>string;owner:boolean};
const list="/admin/operations/cards";
export function Groups({rows,title,labels,drill}:{rows:StudyGroup[];title:string;labels:(k:string)=>string;drill?:(k:string)=>string}){
  const {t}=useLocale();
  return <section className="adm-box"><h2>{title}</h2><div className="adm-scroll"><table><thead><tr>
    <th>{t("Group","分组","กลุ่ม")}</th><th>{t("Games","唯一对局","แมตช์")}</th><th>{t("Win rate · W / seats","胜率 · 胜 / 席","อัตราชนะ · ชนะ / ที่นั่ง")}</th><th>95% CI</th>
  </tr></thead><tbody>{rows.map(r=><tr key={r.key}><td>{drill?<Link to={drill(r.key)}>{labels(r.key)} ↗</Link>:labels(r.key)}</td>
    <td>{r.games}</td><td>{tally(r)}</td><td>{ci(r)}</td></tr>)}</tbody></table></div></section>;
}
export function StudyDetail({data,q,name,owner}:Props){
  const {t,locale}=useLocale(),d=data.detail!,r=d.line,dict=terms(t);
  const label=(s:string)=>data.archetypes[s]?.[locale]??dict[s]??s;
  const key=(s:string)=>s.split("/").map(k=>/^base\d+$/.test(k)?dict.faceDown+" × "+k.slice(4):label(k)).join(" · ");
  const tabs={performance:t("Performance","表现","ผลงาน"),usage:t("Usage","使用","การใช้"),build:t("Decks","构筑","เด็ค"),
    pairs:t("Matchups","对阵","คู่ต่อสู้"),history:t("History","历史","ประวัติ"),evidence:t("Evidence","证据","หลักฐาน")};
  const tab=Object.keys(tabs).find(k=>k===q.get("tab"))??"performance";
  const change=(updates:Record<string,string>)=>"?"+queryFor(q,updates);
  const back=queryFor(q,{tab:"",metric:"",evidencePage:"",hand:""});
  const metric=q.get("metric")??"",page=+data.appliedScope.evidencePage;
  const usage=d.usage.filter(m=>m.key.startsWith("effect/"));
  const codes=[...new Set(usage.map(m=>m.key.split("/").slice(0,-1).join("/")))];
  return <>
    <div className="adm-actions"><Link to={list+"?"+back}>← {t("Cards","清单","รายการ")}</Link><b>{r.no}　{name(r.no)}</b></div>
    <div className="adm-actions">{Object.entries(tabs).map(([id,title])=><Link key={id} aria-current={tab===id?"page":undefined} to={change({tab:id})}>{title}</Link>)}</div>
    {tab==="performance"&&<>
      <div className="adm-metrics">{[r.carried,r.seen,r.unseen].map((o,i)=><article key={i}>
        {[t("Carried","携带","มีในเด็ค"),dict.seen,dict.unseen][i]} · {o.wins}/{o.n}<strong>{pct(o.rate)}</strong>95% CI　{ci(o)}</article>)}
        <article>{t("Hand win gap","上手胜率差","ส่วนต่าง")}<strong>{gap(r)}</strong>{dict.unknown} {r.unknown} · {dict.idle} {r.idle}</article></div>
      <p>{t("Distinct players","独立玩家","ผู้เล่น")} {r.participants}　{t("In-hand records","上手覆盖","ความครอบคลุม")} {pct((r.seen.n+r.unseen.n)/r.carried.n)}</p>
      <p>{t("Long games increase draw chances. This comparison does not establish causality.","长局更容易上手。重复参赛、镜像和对阵分布都会影响差值。","เกมที่ยาวเพิ่มโอกาสจั่ว ผลนี้ไม่ยืนยันเหตุและผล")}</p>
    </>}
    {tab==="usage"&&<section className="adm-box">
      <p>{dict.placed} {r.placed}/{r.observed} · {dict.presented} {r.presented}/{r.observed} · {t("Full records","完整采集","ข้อมูลครบ")} {r.tracked}/{r.carried.n}</p>
      {codes.map(code=>{
        const n=(k:string)=>usage.find(u=>u.key===code+"/"+k)?.count??0,total=n("complete")+n("partial")+n("failed");
        return <p key={code}>{code.slice(7)} · {dict.complete} {n("complete")}/{total}　{pct(n("complete")/total)}</p>;
      })}
      <div className="adm-scroll"><table><thead><tr><th>{t("Event","行为 / 效果","เหตุการณ์")}</th><th>{t("Seats / tracked","发生席 / 可观察席","ที่นั่ง / ทั้งหมด")}</th><th>{t("Count","次数","จำนวน")}</th><th>{t("Mean first turn","平均首次回合","เทิร์นแรกเฉลี่ย")}</th></tr></thead>
        <tbody>{d.usage.map(m=><tr key={m.key}><td><Link to={change({tab:"evidence",metric:m.key,evidencePage:"",hand:""})}>{key(m.key)} ↗</Link></td><td>{m.seats}/{r.tracked}</td><td>{m.count}</td><td>{(m.firstTurn/m.seats).toFixed(1)}</td></tr>)}</tbody></table></div>
    </section>}
    {tab==="build"&&<>
      <Groups title={t("Copies","携带张数","จำนวนใบ")} rows={d.copies} labels={label}/>
      <Groups title={t("Archetypes","构筑体系","กลยุทธ์")} rows={d.decks} labels={label}/>
      <Groups title={t("Common partners · top 30","同体系搭配 · 前 30","ใช้คู่กัน · 30 อันดับ")} rows={d.partners} labels={k=>{const [deck,no]=k.split("/");return label(deck)+" · "+name(no);}}/>
    </>}
    {tab==="pairs"&&<Groups title={tabs.pairs} rows={d.pairs} labels={key}/>}
    {tab==="history"&&<>
      <div className="adm-actions"><Link to={change({period:"day"})}>{t("Day","按日","วัน")}</Link><Link to={change({period:"week"})}>{t("Week","按周","สัปดาห์")}</Link></div>
      <Groups title="UTC" rows={d.history} labels={label}/>
    </>}
    {tab==="evidence"&&<section className="adm-box">
      <div className="adm-actions">{metric&&<Link to={change({metric:"",evidencePage:""})}>{key(metric)} ×</Link>}
        {["all","seen","unseen","idle","unknown"].map(k=><Link key={k} aria-current={data.appliedScope.hand===k?"page":undefined} to={change({hand:k,evidencePage:""})}>{k==="all"?t("All","全部","ทั้งหมด"):label(k)}</Link>)}
      </div>
      {!owner&&<p>{t("Aggregate only. Send the card and filters to a referee.","仅提供匿名汇总。请将卡号和筛选条件交给裁判核查。","แสดงเฉพาะสถิติรวม ส่งตัวกรองให้ผู้ตัดสิน")}</p>}
      <p>{d.evidenceTotal} · {page}/{Math.max(1,Math.ceil(d.evidenceTotal/30))}</p>
      {d.evidence.map((e,i)=><div key={i} className="adm-evidence"><span>{label(e.status)} · {label(e.reason)} × {e.n}</span>
        {owner&&e.matchId&&<Link to={"/admin/matches/archive?matchId="+encodeURIComponent(e.matchId)+"&card="+encodeURIComponent(r.no)}>{e.matchId} · P{e.seat!+1} {e.point&&"T"+e.point[0]+" / r"+e.point[1]} ↗</Link>}</div>)}
      <div className="adm-actions">{page>1&&<Link to={change({evidencePage:String(page-1)})}>←</Link>}{page*30<d.evidenceTotal&&<Link to={change({evidencePage:String(page+1)})}>→</Link>}</div>
    </section>}
  </>;
}
