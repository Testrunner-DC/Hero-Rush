import {useState} from "react";
import {useLocale} from "../i18n/locale";
import {missionName} from "../i18n/missions";
import type {Rewards,Task} from "../transport/http/rewards";
import CardImage from "./CardImage";
import {Coin,Mark,RewardDialog} from "./RewardKit";

function countdown(ms:number){
 const n=Math.max(0,Math.ceil(ms/1000));
 return [Math.floor(n/3600),Math.floor(n/60)%60,n%60].map(x=>String(x).padStart(2,"0")).join(":");
}
const illustrations={day:"SD02-001-SEC",campaign:"BP01-119-MR",tactics:"SD01-001-MR",explore:"SD04-001-MR"};
type Swap={version:number;slot:string};
export default function QuestBoard({view,now,disabled,swap}:{view:Rewards;now:number;disabled:boolean;swap:(s:Swap)=>void}){
 const {t}=useLocale();
 const [pending,ask]=useState<{item:Task;version:number}>();
 const lane={day:t("Daily","日常","รายวัน"),campaign:t("Matches","对局","การแข่งขัน"),tactics:t("Tactics","战术","กลยุทธ์"),explore:t("Explore","探索","สำรวจ")};
 function group(daily:boolean){
   const items=view.tasks.filter(i=>(i.lane==="day")===daily);
   const can=daily?view.daySwap:view.weekSwap;
   const time=(daily?view.nextDay:view.nextWeek)-now;
   const day=Math.floor(time/86400000);
   return <section className="rq-group" data-lane={daily?"day":"week"}>
    <header>
     <h2><Mark name={daily?"day":"week"}/>{daily?t("Dailies","日常任务","ภารกิจรายวัน"):t("Weeklies","每周任务","ภารกิจรายสัปดาห์")}</h2>
     {daily&&view.dailyLoginPoints>0&&<span>{t("Daily login","每日登录","เข้าสู่ระบบประจำวัน")} <b>+{view.dailyLoginPoints}</b></span>}
     <span>{t("Swaps today","今日可换","เปลี่ยนได้วันนี้")} <b>{Number(can)} / 1</b></span>
     <time><Mark name="clock"/>{daily?t("Next daily","下次补充","ภารกิจถัดไป"):t("Resets in","距离重置","รีเซ็ตใน")}
      <b>{day>0?day+t("d ","天 "," วัน "):""}{countdown(time%86400000)}</b></time>
    </header>
    <div className="rq-grid">
    {items.map(item=>{
      const title=missionName(t,item);
      const [name,goal]=title.split(" · ");
      return <article data-quest={item.id} key={item.slot} data-done={item.done}>
        <div className="rq-art" aria-hidden><CardImage cardId={illustrations[item.lane]} intent="board" alt=""/></div>
        <div className="rq-info">
         <div className="rq-line">
          <small>{lane[item.lane]}</small>
          <span className="rq-value"><Coin/>+{item.points}</span>
         </div>
         <h3>{goal?name:title}</h3>
         {goal&&<p>{goal}</p>}
         <div className="rq-progress">
          <progress aria-label={title} value={item.current} max={item.goal}/>
          <b>{item.current} / {item.goal}</b>
          {item.done?<strong><Mark name="check"/>{t("Complete","已完成","สำเร็จ")}</strong>:
           can&&<button disabled={disabled} onClick={()=>ask({item,version:view.version})}><Mark name="swap"/>{t("Swap","更换","เปลี่ยน")}</button>}
         </div>
        </div>
      </article>;
    })}
    </div>
    {daily&&<p className="rq-slot">{t("One new daily per day. Keep up to 3.","每日补充 1 条，未完成的日常最多保留 3 条。","เพิ่มวันละ 1 ภารกิจ เก็บได้สูงสุด 3 ภารกิจ")}</p>}
   </section>;
 }
 return <>
  {group(true)}
  {group(false)}
  <details className="rq-rules"><summary><Mark name="info"/>{t("Mission rules","任务规则","กฎภารกิจ")}</summary>
   <p>{t("Casual and ranked matches only. Up to two eligible games per opponent daily. Weekly reset Monday at 00:00 UTC+8. Same name and effect count as one card.",
     "仅统计有效的休闲和排位对局，每天与同一对手最多计两局。北京时间每周一 00:00 刷新周常。卡名与效果相同的视为同一张卡。",
     "นับเฉพาะเกมทั่วไปและจัดอันดับที่เข้าเกณฑ์ คู่แข่งคนเดิมไม่เกินวันละ 2 เกม รีเซ็ตวันจันทร์ 00:00 UTC+8 ชื่อและเอฟเฟกต์เหมือนกันนับเป็นการ์ดเดียว")}</p>
  </details>
  {pending&&<RewardDialog title={t("Replace mission?","更换任务？","เปลี่ยนภารกิจไหม?")} close={()=>ask(undefined)}>
    <div className="rq-copy">
     <h3>{missionName(t,pending.item)}</h3>
     <div className="rq-line"><b>{pending.item.current} / {pending.item.goal}</b><span className="rq-value"><Coin/>+{pending.item.points}</span></div>
     <p>{t("This uses today’s swap. Progress resets but the reward stays the same.","将用掉今天的更换次数，当前进度会清空，奖励不变。","ใช้สิทธิ์เปลี่ยนวันนี้ ความคืบหน้าจะถูกรีเซ็ต แต่รางวัลเท่าเดิม")}</p>
    </div>
    <footer><button onClick={()=>ask(undefined)}>{t("Cancel","取消","ยกเลิก")}</button>
    <button className="rq-primary" disabled={disabled} onClick={()=>{swap({slot:pending.item.slot,version:pending.version});ask(undefined);}}>{t("Replace","确认更换","ยืนยันการเปลี่ยน")}</button></footer>
  </RewardDialog>}
 </>;
}
