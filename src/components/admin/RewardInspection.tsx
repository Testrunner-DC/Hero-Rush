import {useState} from "react";
import type {RewardInspection} from "@hero-rush/protocol";
import {useLocale} from "../../i18n/locale";
import {inspectRewards} from "../../transport/http/adminApi";
import {useAuth} from "../../hooks/useAuth";

export default function Rewards(){
  const {session}=useAuth(),{t}=useLocale();
  const [data,set]=useState<RewardInspection|null>(),[error,fail]=useState(""),[busy,wait]=useState(false);
  return <section className="adm-box">
    <form className="adm-actions" onSubmit={async e=>{
      e.preventDefault();const user=String(new FormData(e.currentTarget).get("user")).trim();
      fail("");set(undefined);wait(true);
      try{set(await inspectRewards(user));}catch{fail(t("Query failed","核查失败","ตรวจสอบไม่สำเร็จ"));}finally{wait(false);}
    }}>
      <input name="user" required maxLength={100} defaultValue={session?.user.id} placeholder="User ID" aria-label="User ID" disabled={busy}/>
      <button disabled={busy}>{t("Inspect · read only","只读核查","ตรวจสอบเท่านั้น")}</button>
    </form>
    {error||data===null&&t("No wallet","尚无奖励记录","ไม่มีข้อมูล")}
    {data&&<>
      <h2>{t("Balance / Earned","余额 / 累计发放","ยอดคงเหลือ / ได้รับ")}　{data.balance} / {data.earned}</h2>
      {data.inconsistent&&<p className="adm-note">{t("Check balance history","流水余额不连续，请复核","ตรวจสอบยอดคงเหลือ")}</p>}
      <h2>{t("Tasks · progress / credited","任务 · 进度 / 发放","ภารกิจ · ความคืบหน้า / รางวัล")}</h2>
      {data.tasks.map(r=><p key={r.slot}>{r.slot}　{r.id}　{r.current} / {r.credited}</p>)}
      <h2>{t("Last 30 entries · change / balance","近 30 笔发放与兑换 · 变动 / 余额","30 รายการล่าสุด · เปลี่ยนแปลง / ยอดคงเหลือ")}</h2>
      {data.history.map((r,i)=><p key={i}>{new Date(r.at).toLocaleString()}　{r.slot}　{r.id}　{r.delta} / {r.balance}</p>)}
    </>}
  </section>;
}
