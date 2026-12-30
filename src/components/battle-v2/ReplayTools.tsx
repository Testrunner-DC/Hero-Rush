import {useLocale} from "../../i18n/locale";
import "./battleReport.css";
import {MissionResult} from "./MissionResult";
import {rewardTrial} from "../../transport/http/rewards";
import {useEffect,useRef,useState} from "react";
import {Link,useNavigate} from "react-router-dom";
import {loadReplay,type ReplayDocumentV2} from "../../transport/http/replayApi";
import {battleReport,writeReplay} from "../../features/battle/presentation/replayFile";
import {replayPath} from "../../features/battle/presentation/replayLink";
import type {SandboxLaunchStateV2} from "../../battle-v2/sandboxLaunchV2";

export function ReplayStats({doc,links=false,facing}:{doc:ReplayDocumentV2;links?:boolean;facing?:0|1}){
  const {t}=useLocale();
  const {sides,turns,changes}=battleReport(doc);
  const first=facing??doc.fact.viewerSeat??0;
  const left=sides[first],right=sides[1-first];
  const metrics=[
    ["summons",t("Summons","号召","เรียกตัวละคร")],
    ["attacks",t("Attacks","攻击","โจมตี")],
    ["hits",t("Breaches","破绽成功","โจมตีช่องโหว่สำเร็จ")],
    ["rush",doc.frames?t("Rush cards","冲击卡","การ์ดรัช"):t("Breach points","破绽得分","คะแนนช่องโหว่")],
  ] as const;
  const navigate=useNavigate();
  const practice=()=>{
    if(!doc.practiceDeck)return;
    const setup={...doc.practiceDeck,deckName:t("Starting deck","本局开局卡组","เด็คเริ่มต้น")};
    const state:SandboxLaunchStateV2={source:"battle-lobby",seed:crypto.randomUUID(),opponent:"standard",
      players:[{...setup,name:t("You","我方","คุณ")},{...setup,name:t("Mirror practice","镜像练习","ฝึกแบบมิเรอร์")}]};
    navigate("/battle/sandbox",{state});
  };
  const title=t("Match stats","对局战报","สถิติการต่อสู้");
  return <section className="hra-battle-report" aria-label={title}>
    <div className="hr-comparison">
      <h3><bdi title={left.name}>{left.name}</bdi><span>{title}</span><bdi title={right.name}>{right.name}</bdi></h3>
      {metrics.map(([key,label])=>{
        const total=left[key]+right[key];
        const length=(n:number)=>({width:(total?100*n/total:0)+"%"});
        return <div className="hr-metric" key={key}>
          <b>{left[key]}</b><i><span style={length(left[key])}/></i>
          <span>{label}</span>
          <i><span style={length(right[key])}/></i><b>{right[key]}</b>
        </div>;
      })}
    </div>
    {!!changes.length&&doc.frames&&<RushChart frames={doc.frames} changes={changes} first={first}/>}
    {(links&&turns.length>0||doc.practiceDeck)&&<div className="hr-rewatch">
      {links&&turns.length>0&&<TurnStrip turns={turns} match={doc.fact.matchId}/>}
      {doc.practiceDeck&&<button type="button" onClick={practice} title={t("Practice with your starting deck","用我的开局卡组镜像练习","ฝึกด้วยเด็คเริ่มต้นของคุณ")}>
        <svg aria-hidden="true" width="17" height="17" viewBox="0 0 20 20" stroke="currentColor" fill="none" strokeWidth="1.8"><path d="M2 5h3c4 0 6 10 10 10h3m-4-4 4 4-4 4M2 15h3q1 0 3-2m4-6q2-2 3-2h3m-4-4 4 4-4 4"/></svg>
        {t("Mirror practice","镜像练习","ฝึกแบบมิเรอร์")}
      </button>}
    </div>}
  </section>;
}

function TurnStrip({turns,match}:{turns:ReturnType<typeof battleReport>["turns"];match:string}){
  const {t}=useLocale();
  const turnName=(n:number)=>t("Turn "+n,"回合 "+n,"เทิร์น "+n);
  const strip=useRef<HTMLDivElement>(null);
  const [paging,page]=useState({needed:false,start:true,end:false});
  useEffect(()=>{
    const el=strip.current!;
    const measure=()=>{
      const available=el.parentElement!.clientWidth-el.parentElement!.firstElementChild!.clientWidth;
      const total=Array.from(el.children).reduce((w,item)=>w+item.clientWidth+8,0);
      const needed=total>available-12;
      if(!needed)el.scrollLeft=0;
      page({needed,start:el.scrollLeft<=1,end:el.scrollLeft+el.clientWidth>=el.scrollWidth-1});
    };
    const observer=new ResizeObserver(measure);
    observer.observe(el);
    observer.observe(el.parentElement!);
    el.addEventListener("scroll",measure);
    return ()=>{observer.disconnect();el.removeEventListener("scroll",measure);};
  },[turns.length]);
  const skip=(sign:number)=>{
    const el=strip.current!;
    el.scrollBy({left:sign*Math.max(40,el.clientWidth-40)});
  };
  return <nav aria-label={t("Replay turns","回合回看","ดูเทิร์นย้อนหลัง")}>
    <span>{t("Replay","回看","ดูย้อนหลัง")}</span>
    {paging.needed&&<button type="button" disabled={paging.start} aria-label={t("Earlier turns","前面回合","เทิร์นก่อนหน้า")} onClick={()=>skip(-1)}>‹</button>}
    <div ref={strip}>{turns.map(point=><Link key={point.turn} title={turnName(point.turn)} aria-label={turnName(point.turn)}
      to={replayPath({...point,match})}>{point.turn}</Link>)}</div>
    {paging.needed&&<button type="button" disabled={paging.end} aria-label={t("Later turns","后续回合","เทิร์นถัดไป")} onClick={()=>skip(1)}>›</button>}
  </nav>;
}

function RushChart({frames,changes,first}:{frames:NonNullable<ReplayDocumentV2["frames"]>;changes:ReturnType<typeof battleReport>["changes"];first:0|1}){
  const {t}=useLocale();
  const [hover,select]=useState<number>();
  const points=[frames[0],...changes.map(c=>frames[c.step])];
  const index=hover??points.length-1;
  const frame=points[index];
  const x=(i:number)=>i*300/(points.length-1);
  const y=(i:number,seat:number)=>74-7.5*Math.min(9,points[i].sides[seat].rush);
  const title=t("Rush progression","冲击卡走势","การ์ดรัชที่ได้รับ");
  return <div className="hr-rush">
    <h3>{title}<span>{t("Turn ","回合 ","เทิร์น ")}{frame.turn}</span>
      <strong><b>{frame.sides[first].rush}</b> : <b>{frame.sides[1-first].rush}</b></strong>
    </h3>
    <div className="hr-plot" tabIndex={0} role="slider" aria-label={title} aria-valuemin={0} aria-valuemax={points.length-1}
      aria-valuenow={index} aria-valuetext={frame.sides[first].rush+" : "+frame.sides[1-first].rush}
      onKeyDown={e=>{
        if(e.key==="ArrowLeft"||e.key==="ArrowRight"){
          e.preventDefault();
          select(Math.max(0,Math.min(points.length-1,index+(e.key==="ArrowLeft"?-1:1))));
        }
      }} onBlur={()=>select(undefined)} onPointerLeave={()=>select(undefined)}
      onPointerMove={e=>{
        const rect=e.currentTarget.getBoundingClientRect();
        select(Math.round(Math.max(0,Math.min(1,(e.clientX-rect.left)/rect.width))*(points.length-1)));
      }}>
      <svg aria-hidden="true" viewBox="0 0 300 80" preserveAspectRatio="none">
        {[0,3,6,9].map(v=><path key={v} d={"M0 "+(74-v*7.5)+"H300"} stroke="#ffffff24" strokeDasharray="3 4"/>)}
        <path d={"M"+x(index)+" 0V80"} stroke="#ffffff65"/>
        {[first,1-first].map((seat,k)=><g key={seat} fill="currentColor" style={{color:k?"var(--away)":"var(--home)"}}>
          <polyline fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke"
            points={points.map((_,i)=>x(i)+","+y(i,seat)).join(" ")}/>
          <circle cx={x(index)} cy={y(index,seat)} r="4.2" stroke="#10152b" strokeWidth="1.5"/>
        </g>)}
      </svg>
    </div>
  </div>;
}

export function ResultReport({token,id,mode,facing}:{facing:0|1;token:string;id:string;mode?:"casual"|"ranked"}){
  const {t}=useLocale();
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
    {match?<ReplayStats doc={match} facing={facing} links/>:failed
      ?<button className="text-xs" onClick={()=>again(n=>n+1)}>{t("Report unavailable · Retry","战报尚未就绪 · 重试","ลองโหลดสถิติอีกครั้ง")}</button>:<p className="text-xs">{t("Loading report…","正在读取战报…","กำลังโหลดสถิติ…")}</p>}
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
