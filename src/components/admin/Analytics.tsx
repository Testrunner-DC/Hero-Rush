import {attributeLabel} from "../../i18n/deck";
import {useEffect,useMemo,useRef,useState} from "react";
import {Link,useSearchParams} from "react-router-dom";
import type {StudyReport} from "@hero-rush/protocol";
import {reprintNumbers} from "@hero-rush/game-core/client";
import {useCardCatalog} from "../../features/cards/CardCatalogProvider";
import {useLocale} from "../../i18n/locale";
import {useCardText} from "../../i18n/cardText";
import {loadStudy} from "../../transport/http/adminApi";
import {downloadStudy,gap,pct,queryFor,tally,terms} from "./studyView";
import {Groups,StudyDetail} from "./StudyDetail";

const base="/admin/operations/cards";
const aliases:Record<string,string>=reprintNumbers;
export default function Analytics({global,card,owner,preview}:{global:boolean;card?:string;owner:boolean;preview:boolean}){
  const {locale,t}=useLocale(),dict=terms(t),[q,set]=useSearchParams();
  const {db,cardMap,error}=useCardCatalog(),text=useCardText();
  const name=(no:string)=>cardMap.get(no)?text(cardMap.get(no)!).name:no;
  const search=q.get("q")?.trim().toLowerCase();
  const numbers=useMemo(()=>!search||global||card?"":[...new Set(db?.cards.filter(c=>c.card_type===1&&
    [c.id,c.card_no,aliases[c.card_no],text(c).name].some(s=>s?.toLowerCase().includes(search)))
    .map(c=>aliases[c.card_no]??c.card_no))].join(",")||"none",[global,card,search,db,text]);
  const target=global?"global":card?"cards/"+card:"cards";
  const query=queryFor(q,{q:"",tab:"",evidence:card&&q.get("tab")==="evidence"?"1":"0",numbers,export:"",snapshot:"",min:q.get("min")||(preview?"1":"10")});
  const [response,save]=useState<{key:string;data:StudyReport}>(),[failure,fail]=useState(""),[retry,bump]=useState(0);
  const [exporting,mark]=useState(false),[warning,warn]=useState("");
  const active=useRef<AbortController|null>(null);
  const key=target+"?"+query;
  const data=response?.key===key?response.data:undefined;
  useEffect(()=>{
    const read=new AbortController();
    active.current=read;
    fail("");warn("");mark(false);
    void loadStudy(target,query,read.signal).then(data=>{if(!read.signal.aborted)save({key,data});})
      .catch(()=>{if(!read.signal.aborted)fail(t("Check your filters or retry.","请检查筛选条件或重试。","ตรวจสอบตัวกรองแล้วลองใหม่"));});
    return ()=>{read.abort();};
  },[target,query,retry,key,t]);
  if(failure||(!global&&error))return <p role="alert">{failure||error} <button onClick={()=>bump(v=>v+1)}>{t("Retry","重试","ลองใหม่")}</button> · <Link to={global?"/admin/operations/global":base}>{t("Reset","重置","รีเซ็ต")}</Link></p>;
  if(!data||(!global&&!db))return <p role="status">…</p>;
  const s=data.appliedScope,page=+s.page;
  const label=(k:string)=>data.archetypes[k]?.[locale]??dict[k]??k;
  const counts=(items:Record<string,number>)=>Object.entries(items).map(([k,n])=>label(k)+" "+n).join(" · ");
  const go=(v:Record<string,string>)=>"?"+queryFor(q,v);
  const exportCsv=async()=>{
    const controller=active.current!;
    mark(true);warn("");
    try{
      const r=await loadStudy("cards",queryFor(new URLSearchParams(query),{from:s.from,to:s.to,version:s.version,export:"csv",snapshot:data.snapshot}),controller.signal);
      if(!controller.signal.aborted)downloadStudy(r,name,preview?"preview":"server");
    }catch{if(!controller.signal.aborted)warn(t("Refresh and export again","数据已变化或导出失败，请刷新后重试","รีเฟรชและส่งออกอีกครั้ง"));}
    finally{if(!controller.signal.aborted)mark(false);}
  };
  return <>
    <details className="adm-box" open={!card&&window.innerWidth>760}>
      <summary>{t("Filters","筛选范围","ตัวกรอง")} · {label(s.mode)}　{s.from} ≤ UTC &lt; {s.to} · {s.version}</summary>
      <form key={query} className="adm-actions" onSubmit={e=>{
        e.preventDefault();
        const values=Object.fromEntries(new FormData(e.currentTarget)) as Record<string,string>;
        set(queryFor(q,{...values,page:"",evidencePage:"",metric:"",hand:""}));
      }}>
        <label>{t("Mode","模式","โหมด")}<select name="mode" defaultValue={s.mode}><option value="ranked">{t("Ranked","排位","จัดอันดับ")}</option><option value="casual">{t("Casual","休闲","ทั่วไป")}</option><option value="private">{t("Private","好友房","ส่วนตัว")}</option><option value="tournament">{t("Tournament","赛事","การแข่งขัน")}</option></select></label>
        <label>{t("From","起始日","จาก")}<input type="date" name="from" required defaultValue={s.from}/></label>
        <label>{t("Until · exclusive","截止日 · 不含","ก่อนวันที่")}<input type="date" name="to" required defaultValue={s.to}/></label>
        <label>{t("Version","版本","เวอร์ชัน")}<select name="version" defaultValue={s.version}>{[...new Set([...data.versions,s.version])].map(v=><option key={v}>{v}</option>)}</select></label>
        <label>{t("Seat","席位","ที่นั่ง")}<select name="seat" defaultValue={s.seat}><option value="all">—</option><option value="first">{dict.first}</option><option value="second">{dict.second}</option></select></label>
        <label>{t("Deck","体系","เด็ค")}<select name="deck" defaultValue={s.deck}><option value="">—</option>{[...new Set([...Object.keys(data.archetypes),s.deck])].filter(Boolean).map(k=><option key={k} value={k}>{label(k)}</option>)}</select></label>
        <label>{t("Mirror","镜像","เหมือนกัน")}<select name="mirror" defaultValue={s.mirror}><option value="all">{t("Include","包含","รวม")}</option><option value="exclude">{t("Exclude","排除","ไม่รวม")}</option></select></label>
        {!global&&!card&&<>
          <label>{t("Card / print","卡名 / 卡号 / 印次","การ์ด / รหัส")}<input name="q" defaultValue={q.get("q")??""} placeholder="SD03-007"/></label>
          <label>{t("Color","颜色","สี")}<select name="color" defaultValue={s.color}><option value="">—</option>{Object.entries(db!.attributes).map(([k,v])=><option key={k} value={k}>{attributeLabel(v.name,locale)}</option>)}</select></label>
          <label>Lv<input type="number" min={1} max={6} name="level" defaultValue={s.level}/></label>
          <label>{t("Minimum","样本下限","ขั้นต่ำ")}<input type="number" required min={1} max={99999} name="min" defaultValue={s.min}/></label>
          <label>{t("Sort","排序","เรียง")}<select name="sort" defaultValue={s.sort}><option value="carried">{t("Carried","携带","ในเด็ค")}</option><option value="no">ID</option><option value="seen">{dict.seen}</option><option value="unseen">{dict.unseen}</option><option value="wins">{t("Win rate","胜率","อัตราชนะ")}</option></select></label>
        </>}
        <button type="submit">{t("Apply","查询","ค้นหา")}</button><Link to={global?"/admin/operations/global":base}>{t("Reset","重置","รีเซ็ต")}</Link>
      </form>
    </details>
    <p className="adm-note">{data.truncated&&<b>{t("Truncated · latest 5,000","已截断 · 最近 5,000 局","ตัวอย่าง 5,000 เกมล่าสุด")}　</b>}
      {data.games} {t("games","局","เกม")} · {data.seats} {t("seats","席","ที่นั่ง")} · {t("Rates require","胜率门槛","ขั้นต่ำ")} ≥ {data.threshold} · {data.asOf.slice(0,19).replace("T"," ")} UTC
      {counts(data.excluded)&&<span>　{t("Excluded","排除","ไม่รวม")}　{counts(data.excluded)}</span>}</p>
    {global?<>
      <div className="adm-metrics">{[[t("Players","独立玩家","ผู้เล่น"),data.participants],[dict.first,tally(data.first)],[dict.second,tally(data.second)],
        [t("Mean turns","平均回合","เทิร์นเฉลี่ย"),data.turns?.toFixed(1)??"—"],[t("Wait · ms","等待 · 毫秒","รอ · ms"),(data.waitMs?.toFixed(0)??"—")+" / "+data.waits],
        [t("Disconnect / tracked","断线 / 可观察局","หลุด / ติดตาม"),data.disconnected+" / "+data.monitored],[t("Tracking","采集覆盖","ความครอบคลุม"),pct(data.tracked/data.seats)]].map(([k,v])=><article key={k}>{k}<strong>{v}</strong></article>)}</div>
      <p>{counts(data.endings)}</p>
      <Groups rows={data.groups} labels={label} title={t("Decks","体系表现","เด็ค")} drill={deck=>base+go({deck,page:""})}/>
      <Groups rows={data.pairs} labels={k=>k.split("/").map(label).join(" · ")} title={t("Matchups","对阵","คู่ต่อสู้")}/>
    </>:card?<StudyDetail data={data} name={name} q={q} owner={owner}/>:<>
      <div className="adm-actions">{data.total} · {page}/{Math.max(1,Math.ceil(data.total/30))}
        {page>1&&<Link to={go({page:String(page-1)})}>←</Link>}{page*30<data.total&&<Link to={go({page:String(page+1)})}>→</Link>}
        <button disabled={exporting||!data.total} onClick={()=>void exportCsv()}>{t("Export CSV","导出 CSV","ส่งออก CSV")}</button>{warning}</div>
      <div className="adm-scroll"><table><thead><tr>{[t("Card","卡牌","การ์ด"),t("Seats","携带席","ที่นั่ง"),t("Share","携带率","สัดส่วน"),t("Win","携带胜率","อัตราชนะ"),dict.seen,dict.unseen,t("Gap","差值","ส่วนต่าง"),t("Coverage","覆盖","ครอบคลุม"),dict.placed,dict.presented].map(h=><th key={h}>{h}</th>)}</tr></thead>
        <tbody>{data.rows.map(r=><tr key={r.no}><td><Link to={base+"/"+r.no+"?"+q}><b>{name(r.no)}</b><small>{r.no} · Lv{cardMap.get(r.no)?.cost} <i style={{background:cardMap.get(r.no)?.attribute_color}}/> {attributeLabel(cardMap.get(r.no)?.attribute_name??"",locale)}</small></Link></td>
          <td>{r.carried.n}</td><td>{pct(r.carried.n/data.seats)}</td><td>{pct(r.carried.rate)}</td>
          <td>{tally(r.seen)}</td><td>{tally(r.unseen)}</td><td>{gap(r)}</td><td>{pct((r.seen.n+r.unseen.n)/r.carried.n)}</td>
          <td>{r.placed}/{r.observed}</td><td>{r.presented}/{r.observed}</td></tr>)}</tbody></table></div>
      {!data.total&&<p>{t("No qualifying records","无符合条件的记录","ไม่มีข้อมูลตามเงื่อนไข")}</p>}
    </>}
  </>;
}
