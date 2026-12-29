import { useEffect, useState } from "react";
import { battleV2HttpOrigin } from "../transport/http/battleV2Http";
import { useLocale } from "../i18n/locale";

export default function MaintenanceNotice() {
  const {t}=useLocale();
  const [notice,setNotice] = useState("");
  useEffect(()=>{
    let active=true;
    async function check(){
      try {
        const res=await fetch(battleV2HttpOrigin()+"/api/access",{cache:"no-store",redirect:"error",signal:AbortSignal.timeout(5000)});
        if (!res.ok) return;
        const data=await res.json();
        if (active && typeof data.notice==="string") setNotice(data.notice);
      } catch { /* Offline card browsing remains available. */ }
    }
    void check();
    const timer=window.setInterval(check,30000);
    return ()=>{active=false;window.clearInterval(timer);};
  },[]);
  return notice ? <div role="status" className="shrink-0 break-words bg-amber-100 px-4 py-1 text-center text-xs text-amber-950">
    {t("New matches paused","新对局维护中","ระงับการเริ่มเกมใหม่")} · {notice}
  </div> : null;
}
