import {useCallback,useEffect,useRef,useState} from "react";
import {Link,useSearchParams} from "react-router-dom";
import {useCardCatalog} from "../features/cards/CardCatalogProvider";
import {lookChanged} from "../hooks/usePrintAccess";
import OutfitShop from "../components/OutfitShop";
import type {ShopIntent} from "../transport/http/rewards";
import {useAuth} from "../hooks/useAuth";
import {useLocale} from "../i18n/locale";
import {missionName} from "../i18n/missions";
import {rewardsRequest,type Rewards} from "../transport/http/rewards";

import CardImage from "../components/CardImage";
import {useCardText} from "../i18n/cardText";
import {Coin,Mark,outfitNames} from "../components/RewardKit";
import QuestBoard from "../components/QuestBoard";
import "../design/workspace.css";
import "./RewardsPage.css";


export default function RewardsPage(){
  const {session}=useAuth();
  return session?<Journal key={session.user.id} token={session.access_token}/>:null;
}
function Journal({token}:{token:string}){
  const {t,locale}=useLocale();
  const [view,set]=useState<Rewards>();
  const [offset,page]=useState(0);
  const [params,navigate]=useSearchParams();
  const requested=params.get("tab");
  const tab=requested==="history"||requested==="closet"||requested==="store"?requested:"tasks";
  const text=useCardText();
  const [notice,say]=useState("");
  useEffect(()=>{
    if(!notice)return;
    const timer=setTimeout(()=>say(""),3000);
    return ()=>clearTimeout(timer);
  },[notice]);
  const {db}=useCardCatalog();
  const history=tab==="history";
  const deck=tab==="closet"?params.get("deck")??undefined:undefined;
  const [busy,wait]=useState(false);
  const [error,fail]=useState("");
  const [now,tick]=useState(0);
  const serial=useRef(0);
  const fetching=useRef(false);
  const refresh=useCallback(async(index:number,swap?:{slot:string;version:number},command?:ShopIntent)=>{
    if(fetching.current)return;
    const n=++serial.current;
    fetching.current=true;
    wait(true);fail("");
    try{
      const v=await rewardsRequest(token,command??(swap?{...swap,action:"swap",requestId:crypto.randomUUID()}:{action:"open",offset:index}));
      if(command)window.dispatchEvent(new Event(lookChanged));
      if(serial.current===n&&(command||swap))say(swap?"swap":command?.action==="buy"?"buy":"equip");
      if(serial.current===n){set(v);page(index);tick(v.now);}
    }catch(e){
      if(serial.current===n)fail(e instanceof Error?e.message:"offline");
    }finally{
      if(serial.current===n){wait(false);fetching.current=false;}
    }
  },[token]);
  useEffect(()=>{
    void refresh(0);
    return ()=>{serial.current++;fetching.current=false;};
  },[refresh]);
  useEffect(()=>{
    const focus=()=>void refresh(offset);
    window.addEventListener("focus",focus);
    const start=Date.now();
    const timer=window.setInterval(()=>{
      if(!view||error)return;
      const time=view.now+Date.now()-start;
      tick(time);
      if(time>=view.nextDay&&!document.hidden)void refresh(0);
    },1000);
    return ()=>{window.removeEventListener("focus",focus);clearInterval(timer);};
  },[view,offset,error,refresh]);
  const tabs={tasks:t("Missions","任务日志","ภารกิจ"),store:t("Shop","兑换商店","ร้านค้า"),closet:t("Collection","我的外观","ของสะสม"),history:t("Point history","积分明细","ประวัติคะแนน")};
  const nameFor=(id:string)=>{
    const card=db?.cards.find(c=>c.id===id.replace(/^portrait-/,""));
    const names=view?.shop?.catalog.find(product=>product.id===id)?.names;
    return card?text(card).name:names?t(names.en,names.zh,names.th):outfitNames(t)[id]??id;
  };
  const busyOrFailed=busy||!!error;
  const walletTitle=t("Available","可用积分","คะแนนคงเหลือ");
  const loading=t("Loading…","加载中…","กำลังโหลด…");
  const update=t("Refresh","刷新","รีเฟรช");
  return <div className="rq-page" data-missions>
    <div className="rq-shell">
     <header className="rq-banner">
      <div className="rq-cover" aria-hidden><CardImage cardId="SD01-001-SEC" intent="detail" alt=""/></div>
      <div className="rq-title">
       <h1>{tabs[tab]}</h1>
       <Link to="/battle">{t("Play","去对战","เล่น")}<Mark name="play"/></Link>
      </div>
      <div className="rq-wallet">
       <div><span>{walletTitle}</span><strong><Coin/>{view?view.balance.toLocaleString(locale):"—"}</strong></div>
       <div><span>{t("Total earned","累计获得","ได้รับรวม")}</span><b>{view?.earned.toLocaleString(locale)??"—"}</b></div>
      </div>
     </header>
     <div className="rq-tabs">
      <nav aria-label={t("Rewards","任务与奖励","รางวัล")}>
      {(Object.keys(tabs) as (keyof typeof tabs)[]).filter(k=>view?.shop||k==="tasks"||k==="history").map(k=>
        <button key={k} aria-pressed={tab===k} onClick={()=>{
          navigate(k==="tasks"?{}:{tab:k});
          if(k==="history")void refresh(0);
        }}><Mark name={k}/>{tabs[k]}</button>)}
      </nav>
      <button className="rq-icon" aria-label={update} title={update} disabled={busy} onClick={()=>void refresh(offset)}><Mark name="swap"/></button>
     </div>
     {error&&<div className="rq-error" role="alert">{error==="409"?t("This selection is out of date. Refresh and try again.","信息已变化，请刷新后重新选择。","ข้อมูลเปลี่ยนไป โปรดรีเฟรช"):
        t("Could not verify the latest balance.","暂时无法核对余额和进度。","ตรวจสอบคะแนนไม่ได้")}
        <button disabled={busy} onClick={()=>void refresh(offset)}>{update}</button></div>}
     {!!view?.debt&&<p className="rq-error">{t("Outstanding reversal","待抵扣积分","ยอดค้างหัก")} {view.debt}</p>}
     {deck&&<Link className="rq-return" to="/builder">← {t("Back to builder","返回组卡器","กลับไปจัดเด็ค")}</Link>}
     {!view?(!error&&<div className="rq-empty" role="status">{loading}</div>):tab==="store"||tab==="closet"?
       !view.shop?<div className="rq-empty">{t("Shop unavailable","商店暂未开放","ร้านค้ายังไม่เปิด")}</div>:
       !db?<div className="rq-empty">{loading}</div>:
       <OutfitShop now={now} key={tab+deck} view={view} db={db} send={command=>void refresh(0,undefined,command)}
         disabled={busyOrFailed} ownedOnly={tab==="closet"} deck={deck} initial={params.get("kind")??undefined}/>
      :history?<section className="rq-ledger">
        {!view.entries.length&&<p className="rq-empty">{t("No transactions yet.","暂无积分变动。","ยังไม่มีรายการ")}</p>}
        {view.entries.map((entry,i)=>{
          const purchase=entry.slot==="purchase",demo=entry.slot==="demo";
          const ref=entry.order??entry.match;
          return <article key={i}>
           <Mark name={purchase?"store":demo?"history":entry.slot==="login"?"day":"tasks"}/>
           <div><b>{purchase?t("Redeemed · ","兑换 · ","แลก · ")+nameFor(entry.id):demo?t("Preview credit","预览体验额度","เครดิตทดลอง"):missionName(t,entry)}</b>
            <p>{new Date(entry.at).toLocaleString(locale)}</p>
            {entry.rewards&&<p>{entry.rewards.map(id=>nameFor(id)+" · "+id.replace(/^portrait-/,"")).join(" / ")}</p>}
            {ref&&<details><summary>{purchase?t("Order ID","订单号","รหัสคำสั่งซื้อ"):t("Match ID","对局编号","รหัสเกม")}</summary>{ref}</details>}</div>
           <div><strong data-positive={entry.delta>0}>{entry.delta>0?"+":purchase?"":t("Reversed ","撤销 ","หักคืน ")}{entry.delta}</strong>
            <p>{t("Balance","余额","คงเหลือ")} {entry.balance.toLocaleString(locale)}</p></div>
          </article>;
        })}
        {(offset>0||view.more)&&<footer>
          <button disabled={busy||!offset} onClick={()=>void refresh(offset-30)}>{t("Previous","上一页","ก่อนหน้า")}</button>
          <b>{offset/30+1}</b>
          <button disabled={busy||!view.more} onClick={()=>void refresh(offset+30)}>{t("Next","下一页","ถัดไป")}</button>
        </footer>}
      </section>:<QuestBoard view={view} now={now} disabled={busyOrFailed} swap={s=>void refresh(0,s)}/>}
     <p className="rq-trial">{view?.shop?t("Preview · Resets on restart. No transfer to live accounts.","体验服 · 重启预览后重置，不转入正式服","ทดลองเท่านั้น · รีเซ็ตเมื่อเริ่มใหม่"):t("Trial only · Not redeemable","试算期间 · 不可兑换","ช่วงทดลอง · ยังแลกรางวัลไม่ได้")}</p>
    </div>
    {notice&&<div className="rq-toast" role="status"><Mark name="check"/>{notice==="swap"?t("Mission replaced","任务已更换","เปลี่ยนภารกิจแล้ว"):
      notice==="buy"?t("Redeemed · Added to collection","兑换成功，已加入我的外观","แลกสำเร็จ เพิ่มในของสะสมแล้ว"):t("Saved for the next game","已保存，下局生效","บันทึกแล้ว มีผลเกมถัดไป")}</div>}
  </div>;
}
