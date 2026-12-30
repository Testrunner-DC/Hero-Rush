import {createContext,useContext,useEffect,useRef,useState,type ReactNode} from "react";
import {useLocale} from "../i18n/locale";

type Translate=ReturnType<typeof useLocale>["t"];
function changes(t:Translate){
  return [
    {id:"2026-12-30.2",title:t("Mobile battles and site information","窄屏对战与站点说明","การเล่นบนมือถือและข้อมูลเว็บไซต์"),items:[
      [t("Battle","对战","การต่อสู้"),t("On phones, the phase bar runs between the fields. Expand your hand to inspect or play full cards.","窄屏对战在战场中线显示阶段，底栏固定显示两叠卡组。展开手牌可查看完整卡面或打出卡牌。","บนมือถือ แถบช่วงการเล่นอยู่กลางสนาม แถบล่างแสดงทั้งสองกอง ขยายมือเพื่อดูการ์ดเต็มใบหรือเล่นการ์ด")],
      [t("Site","站点","เว็บไซต์"),t("Find the update log, Terms of Service and Privacy Policy at the bottom of the home page.","首页底部新增更新日志、服务条款与隐私政策入口。","ดูบันทึกการอัปเดต ข้อกำหนดการใช้บริการ และนโยบายความเป็นส่วนตัวได้ที่ด้านล่างของหน้าหลัก")],
    ]},
    {id:"2026-12-30.1",title:t("Lobby & events","大厅与赛事","ล็อบบี้และการแข่งขัน"),items:[
      [t("Ranked","排位","จัดอันดับ"),t("Follow win streaks, streak breakers and Master promotions in the lobby.","大厅新增排位广播，可回看最近五条连胜、终结连胜和晋升大师的消息。","ดูข่าวชนะต่อเนื่อง หยุดสถิติ และเลื่อนเป็นมาสเตอร์ 5 รายการล่าสุดที่ล็อบบี้")],
      [t("Events","赛事","การแข่งขัน"),t("Table results are recorded automatically. No confirmation needed.","对局结束后自动记录胜负，无需返回赛事页确认成绩。","บันทึกผลอัตโนมัติเมื่อจบเกม ไม่ต้องยืนยันอีกครั้ง")],
      [t("Maintenance","维护","บำรุงรักษา"),t("New games close one hour before scheduled maintenance. You can finish or rejoin games in progress.","预约维护前一小时暂停新开局。已经开始的对局仍可继续或重连。","หยุดเปิดเกมใหม่หนึ่งชั่วโมงก่อนบำรุงรักษา เกมเดิมเล่นต่อหรือเชื่อมต่อใหม่ได้")],
      [t("Account","账号","บัญชี"),t("New usernames use 3–16 characters and start with a letter. Existing logins are unchanged.","新账号名为 3–16 位，以英文字母开头。原有账号登录方式不变。","ชื่อบัญชีใหม่ใช้ 3–16 ตัว เริ่มด้วยตัวอักษรอังกฤษ บัญชีเดิมเข้าได้ตามปกติ")],
    ]},
    {id:"2026-12-29.1",title:t("Daily rewards & battle","登录奖励与对战","รางวัลและการต่อสู้"),items:[
      [t("Rewards","积分","คะแนน"),t("Sign in each day for 40 points.","每日登录可领取 40 积分，登录时会显示到账提示。","เข้าสู่ระบบทุกวันรับ 40 คะแนน")],
      [t("Battle","对战","การต่อสู้"),t("See both players’ Rush scores and match statistics after the battle.","结算时可查看双方冲击卡数量与本局战报。","ดูคะแนนรัชของทั้งสองฝ่ายและสถิติเมื่อจบเกม")],
    ]},
  ];
}

const ChangeLog = createContext<{title:string;unread:boolean;open:()=>void} | null>(null);
export function useChangeLog(){
  const log=useContext(ChangeLog);
  if(!log)throw new Error("Missing ChangeLogProvider");
  return log;
}

export function ChangeLogProvider({owner,children}:{owner:string;children:ReactNode}){
  const {t}=useLocale();
  const rows=changes(t);
  const title=t("Update log","更新日志","บันทึกการอัปเดต");
  const key="hra:changes:"+owner;
  const dialog=useRef<HTMLDialogElement>(null);
  const [visible,setVisible]=useState(false);
  const latest=rows[0].id;
  const [read,mark]=useState<{key:string;version:string|null}>();
  const unread=read?.key!==key || read.version!==latest;
  useEffect(()=>{
    try{mark({key,version:localStorage.getItem(key)});}catch{mark({key,version:null});}
    const sync=(e:StorageEvent)=>{if(e.key===key || e.key===null)mark({key,version:e.newValue});};
    window.addEventListener("storage",sync);
    return ()=>window.removeEventListener("storage",sync);
  },[key]);
  const open=()=>{
    setVisible(true);
    dialog.current?.showModal();
    mark({key,version:latest});
    try{localStorage.setItem(key,latest);}catch{/* session only */}
  };
  return <ChangeLog.Provider value={{title,unread,open}}>
    {children}
    <dialog ref={dialog} aria-label={title} className="hra-news-dialog" onClose={()=>setVisible(false)} onClick={e=>{if(e.target===e.currentTarget)dialog.current?.close();}}>
      <header><strong>{title}</strong><button aria-label={t("Close","关闭","ปิด")} onClick={()=>dialog.current?.close()}>×</button></header>
      {visible&&rows.map(row=><article key={row.id}><time>{row.id.slice(0,10)}</time><h3>{row.title}</h3>
        {row.items.map(([label,detail])=><p key={label}><b>{label}</b>{detail}</p>)}
      </article>)}
    </dialog>
  </ChangeLog.Provider>;
}
