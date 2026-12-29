import {useEffect,useRef,useState,useSyncExternalStore} from "react";
import {useLocation} from "react-router-dom";
import {Coin} from "../components/RewardKit";
import {onlineEntry,subscribe} from "../hooks/onlinePresence";
import {useLocale} from "../i18n/locale";
import {enroll,onLoginAward,type LoginAward} from "../transport/http/rewards";

// Only the tab that received the credit keeps an unread notice across reloads.
function unread(key:string):LoginAward|undefined{
  try{
    const value=JSON.parse(sessionStorage.getItem(key)??"null");
    if(Number.isSafeInteger(value?.points)&&value.points>0&&Number.isSafeInteger(value.day)
      &&value.day+86400000>Date.now())return value;
  }catch{ /* Storage can be disabled. */ }
}

export default function LoginAwardNotice({owner,token}:{owner:string;token:string}){
  const key="hra:login-notice:"+owner;
  const [award,setAward]=useState(()=>unread(key));
  const {pathname}=useLocation();
  const status=useSyncExternalStore(subscribe,()=>onlineEntry()?.state.status);
  const playing=status==="inGame"||status==="reconnecting"||pathname.startsWith("/battle/sandbox");
  useEffect(()=>{
    const unsubscribe=onLoginAward(token,receipt=>{
      try{sessionStorage.setItem(key,JSON.stringify(receipt));}catch{ /* In-memory only. */ }
      setAward(receipt);
    });
    const visit=()=>{
      if(!document.hidden)void enroll(token).catch(()=>{ /* Retry on return or when opening missions. */ });
    };
    visit();
    document.addEventListener("visibilitychange",visit);
    return ()=>{
      unsubscribe();
      document.removeEventListener("visibilitychange",visit);
    };
  },[key,token]);
  if(!award||playing)return null;
  return <Confirmation points={award.points} dismiss={()=>{
    try{sessionStorage.removeItem(key);}catch{ /* In-memory only. */ }
    setAward(undefined);
  }}/>;
}

function Confirmation({points,dismiss}:{points:number;dismiss:()=>void}){
  const {t}=useLocale();
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    const dialog=ref.current!;
    dialog.showModal();
    return ()=>dialog.close();
  },[]);
  return <dialog ref={ref} className="rq-dialog hra-login-award" aria-labelledby="hra-login-title"
    aria-describedby="hra-login-points" onCancel={dismiss}
    onClick={event=>{if(event.target===event.currentTarget)dismiss();}}>
    <section>
      <h2 id="hra-login-title">{t("Daily login reward","每日登录奖励","รางวัลเข้าสู่ระบบประจำวัน")}</h2>
      <p id="hra-login-points"><Coin/><strong>+{points}</strong>{t("points credited","积分已到账","คะแนนเข้าบัญชีแล้ว")}</p>
      <button type="button" onClick={dismiss}>{t("Confirm","确认","ยืนยัน")}</button>
    </section>
  </dialog>;
}
