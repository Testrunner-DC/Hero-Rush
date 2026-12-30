import {useEffect,useRef,useState} from "react";
import type {RankedBulletin,RankedFeed} from "@hero-rush/protocol";
import {loadNews} from "../../transport/http/rankedApi";
import {useLocale} from "../../i18n/locale";

function read(key:string):string[]{
  try{
    const ids=JSON.parse(localStorage.getItem(key)??"[]");
    return Array.isArray(ids)?ids.slice(-40):[];
  }catch{return [];}
}

export default function RankedBroadcast({owner,token}:{owner:string;token:string}){
  const {t}=useLocale();
  const dialog=useRef<HTMLDialogElement>(null);
  const [enabled,enable]=useState(false);
  const [items,set]=useState<RankedBulletin[]>([]);
  const [current,show]=useState<RankedBulletin>();
  const title=t("Ranked news","排位广播","ข่าวจัดอันดับ");
  useEffect(()=>{
    const key="hra:ranked-news:"+owner;
    let feed:RankedFeed|undefined,request:AbortController|undefined;
    let ready=0,until=0,active="";
    let seen=read(key);
    function play(){
      const now=Date.now();
      if(!feed||document.hidden||dialog.current?.open||document.querySelector("dialog[open]"))return;
      if(active&&(until<=now||!feed.items.some(x=>x.id===active))){
        show(undefined);active="";
        ready=now+feed.playback.interval*1000;
      }
      if(active||now<ready||!feed.items.length)return;
      const ids=new Set([...seen,...read(key)]);
      const next=feed.items.find(x=>!ids.has(x.id));
      if(!next)return;
      active=next.id;show(next);
      until=now+feed.playback.duration*1000;
      seen=[...ids,next.id].slice(-40);
      try{localStorage.setItem(key,JSON.stringify(seen));}catch{/* keep session history */}
    }
    async function update(){
      if(document.hidden||request)return;
      request=new AbortController();
      const timer=setTimeout(()=>request?.abort(),8000);
      try{
        const data=await loadNews(token,request.signal);
        if(request.signal.aborted||!Array.isArray(data.items))return;
        if(!feed)ready=Date.now()+data.playback.delay*1000;
        feed=data;set(data.items);enable(data.enabled);
        if(!data.enabled||!data.items.some(x=>x.id===active)){show(undefined);active="";}
        play();
      }catch{/* A missing feed must not interrupt matchmaking. */}
      finally{clearTimeout(timer);request=undefined;}
    }
    void update();
    const poll=setInterval(update,30000),tick=setInterval(play,500);
    document.addEventListener("visibilitychange",update);
    return ()=>{request?.abort();clearInterval(poll);clearInterval(tick);document.removeEventListener("visibilitychange",update);};
  },[owner,token]);
  if(!enabled)return null;
  const line=(item:RankedBulletin)=><><bdi>{item.name}</bdi> {item.kind==="promotion"?t("reached Master","晋升大师","ขึ้นสู่มาสเตอร์"):
    item.kind==="streak"?t("won "+item.count+" straight", "达成 "+item.count+" 连胜","ชนะต่อเนื่อง "+item.count+" เกม"):
      <>{t("ended","终结了","หยุดสถิติ")} <bdi>{item.opponent}</bdi> {t("’s "+item.count+"-win streak","的 "+item.count+" 连胜","ที่ชนะ "+item.count+" เกมติด")}</>}</>;
  return <>
    <button type="button" className="hra-ranked-news" aria-label={title} aria-haspopup="dialog" onClick={()=>dialog.current?.showModal()}>
      <strong>{title}</strong>{current&&<span aria-live="polite">{line(current)}</span>} <i aria-hidden="true">›</i>
    </button>
    <dialog className="hra-news-dialog" aria-label={title} ref={dialog} onClick={e=>{if(e.target===e.currentTarget)dialog.current?.close();}}>
      <header><strong>{title}</strong><button onClick={()=>dialog.current?.close()} aria-label={t("Close","关闭","ปิด")}>×</button></header>
      {!items.length&&<article>{t("No ranked news yet this season.","本赛季暂无排位快讯。","ยังไม่มีข่าวจัดอันดับในฤดูกาลนี้")}</article>}
      {items.map(item=><article key={item.id}><time>{new Date(item.at).toLocaleString()}</time><p>{line(item)}</p></article>)}
    </dialog>
  </>;
}
