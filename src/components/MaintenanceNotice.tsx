import { createContext,useContext,useEffect,useState, type ReactNode } from "react";
import type {SiteAccess} from "@hero-rush/protocol";
import { battleV2HttpOrigin } from "../transport/http/battleV2Http";
import { useLocale } from "../i18n/locale";

const Paused=createContext(false);
export const usePaused=()=>useContext(Paused);
const local=(time:number)=>new Date(time).toLocaleString(undefined,{month:"numeric",day:"numeric",hour:"2-digit",minute:"2-digit"});
export default function MaintenanceNotice({children,hidden}:{children:ReactNode;hidden:boolean}) {
  const {t}=useLocale();
  const [access,set]=useState<SiteAccess>();
  const [now,tick]=useState(Date.now);
  useEffect(()=>{
    if(hidden)return;
    let live=true,busy=false,offset=0;
    async function check(){
      if(busy||document.hidden)return;
      busy=true;
      try{
        const res=await fetch(battleV2HttpOrigin()+"/api/access",{cache:"no-store",redirect:"error",signal:AbortSignal.timeout(5000)});
        if(!res.ok)return;
        const row:SiteAccess=await res.json();
        if(live&&row.phase){offset=row.now-Date.now();tick(row.now);set(row);}
      }catch{ /* Card browsing is available offline. */ }
      finally{busy=false;}
    }
    void check();
    const poll=setInterval(check,30000);
    const clock=setInterval(()=>{if(!document.hidden)tick(Date.now()+offset);},1000);
    document.addEventListener("visibilitychange",check);
    return ()=>{live=false;clearInterval(poll);clearInterval(clock);document.removeEventListener("visibilitychange",check);};
  },[hidden]);
  const start=access?.start??0,end=access?.end??0,lock=access?.lock??0;
  const plan=!!start&&now<end;
  const paused=access?.phase==="immediate"||(plan&&now>=lock);
  const target=plan?(now<lock?lock:now<start?start:end):undefined;
  const seconds=target?Math.ceil((target-now)/1000):0;
  const countdown=[Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60].map(n=>String(n).padStart(2,"0")).join(":");
  return <Paused.Provider value={paused}>
    {!hidden&&access&&(paused||plan)&&<aside className="hra-maintenance">
      <strong>{paused?t("New matches paused","暂停新对局","ระงับเกมใหม่"):t("Scheduled maintenance","维护预告","แจ้งบำรุงรักษา")}</strong>
      <span>{access.message}</span>
      {plan?<span>{local(start)} – {local(end)} · {!paused?t("Queue closes in","距停止开局","ปิดคิวใน"):
        now<start?t("Starts in","距维护开始","เริ่มใน"):t("Ends in","距恢复","สิ้นสุดใน")} {countdown}</span>:
        access.estimate&&access.estimate>now?<span>{t("Estimated until","预计至","คาดว่าถึง")} {local(access.estimate)}</span>:null}
    </aside>}
    {children}
  </Paused.Provider>;
}
