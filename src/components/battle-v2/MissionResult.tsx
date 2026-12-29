import {useEffect,useState} from "react";
import {Link} from "react-router-dom";
import {missionName} from "../../i18n/missions";
import {useLocale} from "../../i18n/locale";
import {rewardsRequest,type Rewards} from "../../transport/http/rewards";

export function MissionResult({token,id}:{token:string;id:string}){
  const {t}=useLocale();
  const [progress,setProgress]=useState<Rewards["matchProgress"]>();
  const [pending,setPending]=useState(true);
  const [retry,tryAgain]=useState(0);
  useEffect(()=>{
    let active=true;
    let timer:ReturnType<typeof setTimeout>;
    setPending(true);
    const load=async(attempt:number)=>{
      try{
        const view=await rewardsRequest(token,{action:"open",offset:0,match:id});
        if(!active)return;
        if(view.matchProgress){setProgress(view.matchProgress);setPending(false);return;}
        if(attempt<2){timer=setTimeout(()=>void load(attempt+1),500*(attempt+1));return;}
      }catch{ /* A retry is offered once the request ends. */ }
      if(active)setPending(false);
    };
    void load(0);
    return ()=>{active=false;clearTimeout(timer);};
  },[id,token,retry]);
  return <section className="hra-mission-result" aria-live="polite">
    <div><h2>{t("Mission progress","任务进度","ความคืบหน้าภารกิจ")}</h2>
      <Link to="/rewards">{t("View missions","查看任务","ดูภารกิจ")}</Link></div>
    {progress?.length?<ul>{progress.map((row,index)=><li key={row.id+index}>
      <span>{missionName(t,row)}</span><b>{row.before} → {row.current} / {row.goal}</b>
      {!!row.points&&<strong>+{row.points} {t("pts","积分","คะแนน")}</strong>}
    </li>)}</ul>:progress?<p>{t("No mission progress in this match.","本局没有推进任务。","เกมนี้ไม่มีความคืบหน้าภารกิจ")}</p>:
      pending?<p>{t("Checking mission progress…","正在核对任务进度…","กำลังตรวจสอบภารกิจ…")}</p>:
      <button onClick={()=>tryAgain(n=>n+1)}>{t("Progress pending · Retry","任务进度待核对 · 重试","รอตรวจสอบ · ลองใหม่")}</button>}
  </section>;
}
