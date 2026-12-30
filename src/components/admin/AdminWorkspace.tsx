import { ThemeToggle } from "../../design/theme";
import { LanguagePicker } from "../../i18n/LanguagePicker";
import {lazy,Suspense,useEffect,useState} from "react";
import {Link,useLocation,useNavigate} from "react-router-dom";
import type {AdminOverview} from "../../transport/http/adminApi";
import {useLocale} from "../../i18n/locale";
import {navigation} from "./navigation";
import "./workspace.css";

const Seasons=lazy(()=>import("./SeasonSettings"));
const Site=lazy(()=>import("./SiteOperations"));
const Access=lazy(()=>import("./AccessPanel"));
const Service=lazy(()=>import("./ServicePanels"));
const Archive=lazy(()=>import("./MatchArchive"));
const Analytics=lazy(()=>import("./Analytics"));
const Rewards=lazy(()=>import("./RewardInspection"));
const Tournament=lazy(()=>import("../Tournaments"));
const Rank=lazy(()=>import("../battle-v2/RankReview"));

interface Props {overview:AdminOverview;refresh:()=>Promise<void>;logout:()=>Promise<void>;preview:boolean}
const url=(path:string)=>"/admin"+(path?"/"+path:"");
export default function AdminWorkspace({overview,refresh,logout,preview}:Props){
  const {t}=useLocale(),{pathname,search}=useLocation(),navigate=useNavigate();
  const [generation,reset]=useState(0);
  const entries=navigation(overview.role,t);
  const path=pathname.replace(/^\/admin\/?/,"").replace(/\/$/,"");
  const card=path.match(/^operations\/cards\/([a-zA-Z0-9-]+)$/)?.[1];
  const active=entries.find(e=>e.path===(card?"operations/cards":path));
  const {service}=overview;
  const matchId=new URLSearchParams(search).get("matchId")??"";
  const [recent,remember]=useState<string[]>([]);
  useEffect(()=>{if(active?.path)remember(prev=>[active.path,...prev.filter(k=>k!==active.path)].slice(0,4));},[active?.path]);
  const content=()=>{
    if(!active)return <p role="alert">{t("Page unavailable for this role","此角色无权访问或页面不存在","ไม่มีสิทธิ์เข้าถึงหน้านี้")}</p>;
    if(!path)return <>
      <div className="adm-metrics">
        <article><span>{t("V2 service","V2 服务","บริการ V2")}</span><strong>{service.battleV2Enabled?"ON":"OFF"}</strong><span>{t("Rules","规则","กฎ")} {service.rulesetVersion}</span></article>
        {[[t("Live games","进行中","กำลังเล่น"),service.activeMatches],[t("Queue","匹配队列","คิว"),service.queuedPlayers],
          [t("Private rooms","好友房","ห้องส่วนตัว"),service.privateRooms],[t("Observers","观战连接","ผู้ชม"),service.observers]].map(([k,v])=><article key={k}>{k}<strong>{v}</strong></article>)}
      </div>
      <div className="adm-actions">
        {overview.backlog!=null&&entries.some(e=>e.path==="issues")&&<Link to="/admin/issues">{t("Open tickets","待处理工单","รายงานใหม่")}　{overview.backlog}{overview.backlog===50?"+":""}</Link>}
        {overview.health&&entries.some(e=>e.path==="system/health")&&<Link to="/admin/system/health">{t("Pending / quarantined","待投递 / 隔离对局","รอส่ง / แยกไว้")}　{overview.health.pendingOutbox} / {overview.health.quarantinedMatches}</Link>}
      </div>
      {overview.notice&&<p className="adm-note">{overview.notice}</p>}
      <h2>{t("Quick access","常用操作","ทางลัด")}</h2>
      <div className="adm-grid">{entries.slice(1).map(e=><Link key={e.path} to={url(e.path)}><small>{e.group}</small><b>{e.label} ↗</b></Link>)}</div>
      {!!recent.length&&<div className="adm-actions">{t("Recent","最近访问","ล่าสุด")}{recent.map(r=><Link key={r} to={url(r)}>{entries.find(e=>e.path===r)?.label}</Link>)}</div>}
    </>;
    if(path.startsWith("operations/"))return <Analytics card={card} global={path==="operations/global"} owner={overview.role==="owner"} preview={preview}/>;
    if(path==="cards/effects"||path==="system/health")return <Service rules={path==="cards/effects"}/>;
    if(path==="matches/archive"||path==="issues")return <Archive key={matchId} owner={overview.role==="owner"} issues={path==="issues"} matchId={matchId}/>;
    if(path==="tournaments")return <Tournament/>;
    if(path==="players/ranked")return <Rank/>;
    if(path==="seasons")return <Seasons/>;
    if(path==="rewards")return <Rewards/>;
    if(path.startsWith("site/"))return <Site broadcast={path==="site/broadcast"} refresh={refresh}/>;
    return <Access section={path} overview={overview}/>;
  };
  return <div className="adm">
    <nav><Link to="/battle" className="adm-brand">HRA <span>/ OPS</span></Link>
      {[...new Set(entries.map(e=>e.group))].map((g,i)=>{
        const pages=entries.filter(e=>e.group===g);
        return <div key={g}><Link className="adm-group" aria-current={active?.group===g?"page":undefined} to={url(pages[0].path)}>
          <small>{String(i+1).padStart(2,"0")}</small>{g}</Link>
          {pages.length>1&&g===active?.group&&pages.map(p=><Link key={p.path} className="adm-sub" aria-current={p===active?"page":undefined} to={url(p.path)}>{p.label}</Link>)}
        </div>;
      })}
    </nav>
    <div className="adm-main">
      <div className="adm-top"><Link to="/battle">← {t("Lobby","对战大厅","ล็อบบี้")}</Link>
        <select value={active?.path??""} onChange={e=>navigate(url(e.target.value))} aria-label={t("Page","页面","หน้า")}>{entries.map(e=><option key={e.path} value={e.path}>{e.label}</option>)}</select>
        <span>{preview?t("Local samples","本地样例","ตัวอย่างในเครื่อง"):service.engineVersion} · {overview.username} / {overview.role}</span>
        <ThemeToggle/><LanguagePicker/>
        <button onClick={()=>void refresh().then(()=>reset(n=>n+1))}>{t("Refresh","刷新","รีเฟรช")}</button>
        <button onClick={()=>void logout()}>{t("Sign out","退出","ออก")}</button></div>
      <main key={path+":"+generation}><small>{active?.group} / HRA</small><h1>{active?.label??"403"}</h1>
        <Suspense fallback={<p role="status">…</p>}>{content()}</Suspense>
      </main>
    </div>
  </div>;
}
