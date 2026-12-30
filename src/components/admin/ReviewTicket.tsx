import {useMemo,useRef,useState} from "react";
import {feedbackContext} from "@hero-rush/protocol";
import {useSearchParams} from "react-router-dom";
import {useLocale} from "../../i18n/locale";
import {createReviewTicket} from "../../transport/http/adminApi";
import type {ReplayDocumentV2} from "../../transport/http/replayApi";

export default function ReviewTicket({doc,saved}:{doc:ReplayDocumentV2;saved:()=>void}){
  const {t}=useLocale(),[params]=useSearchParams();
  const {points}=useMemo(()=>feedbackContext(doc.fact,doc.events),[doc]);
  const pending=useRef({key:"",id:""});
  const [busy,set]=useState(false),[id,show]=useState(""),[failure,fail]=useState(false);
  if(id)return <p role="status">{t("Ticket created","已创建工单","สร้างรายงานแล้ว")}　{id}</p>;
  return <details><summary>{t("New review ticket","新建复核工单","สร้างรายงาน")}</summary>
    <form className="adm-actions" onSubmit={async e=>{
      e.preventDefault();
      const fields=new FormData(e.currentTarget),get=(k:string)=>String(fields.get(k)??"").trim();
      const {step,event}=points[+get("point")];
      const data={step,event,cardNo:get("card"),expected:get("expected"),actual:get("actual")};
      const key=JSON.stringify(data);
      if(pending.current.key!==key)pending.current={key,id:crypto.randomUUID()};
      set(true);fail(false);
      try{
        const result=await createReviewTicket(doc.fact.matchId,{...data,requestId:pending.current.id});
        show(result.id);saved();
      }catch{fail(true);}finally{set(false);}
    }}>
      <label>{t("Replay point","回放节点","ตำแหน่ง")}<select name="point">{points.map((p,i)=><option key={i} value={i}>T{p.turn} · {p.step}.{p.event} {p.type}</option>)}</select></label>
      <label>{t("Card","卡号","การ์ด")}<input name="card" defaultValue={params.get("card")??""}/></label>
      <label>{t("Expected","预期结果","ผลที่คาด")}<input required name="expected" maxLength={800}/></label>
      <label>{t("Observed","实际结果","ผลจริง")}<input required name="actual" maxLength={800}/></label>
      <button disabled={busy}>{t("Create ticket","提交工单","ส่งรายงาน")}</button>
      {failure&&<p role="alert">{t("Check the card and replay point.","请核对卡号与回放节点。","ตรวจสอบการ์ดและตำแหน่ง")}</p>}
    </form>
  </details>;
}
