import {useEffect,useRef,useState,type ReactNode} from "react";
import {useBattleFeedback,useBattleMotion} from "../hooks/useBattleFeedback";
import {playSound,unlockSound} from "../features/battle/presentation/battleSound";
import {useLocale} from "../i18n/locale";
import type {Product} from "../transport/http/rewards";
import "./PackOpening.css";

export const wrapper=(id:string)=>"/assets/outfits/"+(id==="rush-pack"?"rush-pack":id==="art-pack"?"foil":id==="back-draw"?"back-draw":"capsule")+".webp";

type Prize={id:string;tier:Product["tier"];label:string;name:string;face:ReactNode};
const duration={standard:1350,MR:1750,premium:1950,SEC:2300,exclusive:2600};

// Receipt presentation only: sealed → tear → one stop per prize → collection.
export function PackOpening({id,title,items,close,children}:{
 id:string;title:string;items:Prize[];close:()=>void;children:ReactNode;
}){
 const {t}=useLocale();
 const {motion}=useBattleMotion();
 const {sound,volume}=useBattleFeedback();
 const screen=useRef<HTMLDialogElement>(null);
 const start=useRef<number>();
 const [step,advance]=useState(motion?-2:items.length);
 const done=step>=items.length||!motion;
 const item=items[step];
 const tier=item?.tier==="rushHigh"?"SEC":item?.tier==="rushLow"?"standard":item?.tier;
 const time=item?duration[tier??"standard"]:1050;
 const art=(id==="art-pack"||id==="rush-pack");
 const pair=id==="back-draw";
 useEffect(()=>{
   const d=screen.current!;
   d.showModal();
   const overflow=document.body.style.overflow;
   document.body.style.overflow="hidden";
   return ()=>{d.close();document.body.style.overflow=overflow;};
 },[]);
 useEffect(()=>{
   if(done||step===-2)return;
   const timer=setTimeout(()=>advance(step+1),time);
   return ()=>clearTimeout(timer);
 },[step,time,done]);
 useEffect(()=>{
   if(!sound||done||step===-2)return;
   const cue=step===-1?(art?"deal":"move"):tier==="standard"?"choice":tier==="MR"?"move":"summon";
   const timer=setTimeout(()=>void playSound(cue,volume),step===-1?340:100);
   return ()=>clearTimeout(timer);
 },[sound,volume,step,art,tier,done]);
 const next=()=>{if(step===-2&&sound)unlockSound();advance(step+1);};
 const summary=t("See results","查看结果","ดูผล");
 const hint=step===-2?(art?t("Swipe or tap to tear","横向滑动或点击撕开","ปัดหรือแตะเพื่อฉีก"):pair?t("Tap to reveal card backs","点击揭晓卡背","แตะเพื่อเปิดหลังการ์ด"):t("Tap to unlock","点击解锁徽章","แตะเพื่อปลดล็อก")):
   step===-1?t("Opening…","正在开启…","กำลังเปิด…"):step+1===items.length?summary:t("Next","下一张","ถัดไป");
 return <dialog ref={screen} aria-label={title} className="rq-cinema" onCancel={close}
   data-arena-motion={motion?"on":"off"} data-opening={id} data-step={done?"results":step} data-tier={done?undefined:tier}>
   <div className="rq-show">
     <header><img alt="HeroRushArena" src="/hra.svg"/><h2>{done?t("Added to collection","已加入我的外观","เพิ่มในของสะสมแล้ว"):title}</h2>
       {!done&&<button onClick={()=>advance(items.length)}>{t("Skip","跳过","ข้าม")} »</button>}
     </header>
     {!done?<>
       <button type="button" className="rq-scene" aria-label={hint} onClick={step===-1?undefined:next}
         onPointerDown={e=>{if(step===-2&&art&&e.isPrimary){start.current=e.clientX;e.currentTarget.setPointerCapture(e.pointerId);}}}
         onPointerMove={e=>{if(step===-2&&start.current!==undefined&&Math.abs(e.clientX-start.current)>55){start.current=undefined;next();}}}
         onPointerCancel={()=>{start.current=undefined;}} onPointerUp={()=>{start.current=undefined;}}>
         <span className="rq-splash" key={step===-1?-2:step} aria-hidden>
           <i className="rq-wave"/><i className="rq-rays"/>
           {item?<span className="rq-prize">{item.face}</span>:
             <span className="rq-wrapper"><img src={wrapper(id)} alt=""/><img src={wrapper(id)} alt=""/><i/></span>}
         </span>
         <span className="rq-announce" aria-live="polite">
           {item&&<><b>{item.label}</b><span>{item.name}</span></>}
         </span>
       </button>
       <footer><button className="rq-go" disabled={step===-1} onClick={next}>{hint}</button>
         {art&&step>=0&&<span className="rq-pack-index">{step+1} / {items.length}</span>}
       </footer>
     </>:<>
       <div className="rq-reveal" data-receipt={id}>{items.map(prize=><div key={prize.id} data-tier={prize.tier}>
         {prize.face}<b>{prize.label}</b><strong>{prize.name}</strong>
       </div>)}</div>
       <footer><button onClick={close}>{t("Done","完成","เสร็จ")}</button>{children}</footer>
     </>}
   </div>
 </dialog>;
}
