import "./RewardDialog.css";
import {useEffect,useRef,type ReactNode} from "react";
import {useLocale,type Translate} from "../i18n/locale";

const paths={
 tasks:"M9 4H5v17h14V4h-4 M9 2h6v5H9z M8 13l3 3 5-6",
 store:"M4 10v11h16V10 M3 10l2-7h14l2 7q-2 5-6 1-3 4-6 0-4 4-6-1 M9 21v-6h6v6",
 closet:"M8 3l-6 4 3 5 2-1v10h10V11l2 1 3-5-6-4a4 4 0 0 1-8 0z",
 history:"M3 11a9 9 0 1 1 2 7M3 5v6h6M12 7v6l4 2",
 day:"M13 2L4 14h7l-1 8 10-13h-8z",
 week:"M7 3h10v5q0 8-5 8T7 8z M7 5H3q0 7 5 7 M17 5h4q0 7-5 7 M12 16v5M8 21h8",
 clock:"M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 6v6l4 2",
 swap:"M20 4v5h-5M4 20v-5h5M4 9a8.5 8.5 0 0 1 16-1M20 15a8.5 8.5 0 0 1-16 1",
 play:"M3 4l8 8-8 8M12 4l8 8-8 8",
 close:"M5 5l14 14M19 5 5 19",
 check:"M3 12l6 6L21 6",
 zoom:"M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0M15 15l6 6M7 10h6M10 7v6",
 search:"M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0M15 15l6 6",
 info:"M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 11v6M12 7v.5"
};
export function Mark({name}:{name:keyof typeof paths}){
 return <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinejoin="round" strokeLinecap="round" aria-hidden><path d={paths[name]}/></svg>;
}
export function Coin(){
 return <svg aria-hidden className="rq-coin" viewBox="0 0 32 32">
   <path fill="#cf7908" stroke="#77400a" d="M7 3h18l6 13-7 14H8L1 16Z"/>
   <path fill="#ffdc34" stroke="#fff1a2" d="M8 2h16l7 12-7 13H8L1 14Z"/>
   <path fill="#ab5700" d="M17 5 8 16h6l-1 8 11-12h-7Z"/>
 </svg>;
}
export function RewardDialog({title,close,children}:{title:string;close:()=>void;children:ReactNode}){
 const ref=useRef<HTMLDialogElement>(null);
 const {t}=useLocale();
 useEffect(()=>{
   const d=ref.current!;
   d.showModal();
   return ()=>d.close();
 },[]);
 return <dialog ref={ref} className="rq-dialog" aria-label={title} onCancel={close}
   onClick={e=>{if(e.target===e.currentTarget)close();}}>
    <section>
      <header><h2>{title}</h2><button className="rq-icon" aria-label={t("Close","关闭","ปิด")} onClick={close}><Mark name="close"/></button></header>
      {children}
    </section>
 </dialog>;
}
export function outfitNames(t:Translate):Record<string,string>{
 return {"rush-pack":t("Rush pack","随机冲击包","ซองการ์ดรัช"),"art-pack":t("Art pack","随机异画包","ซองภาพพิเศษ"),"avatar-draw":t("Random avatar","随机头像","สุ่มอวตาร"),"back-draw":t("Random card backs","随机卡背","สุ่มหลังการ์ด"),nova:t("Nova","新星","โนวา"),prism:t("Prism","棱镜","ปริซึม"),bolt:t("Bolt","闪电","สายฟ้า"),
 orbit:t("Orbit","轨道","วงโคจร")};
}
