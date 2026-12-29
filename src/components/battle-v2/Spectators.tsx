import {avatar} from "../../utils/outfit";
import { useRef } from "react";
import { useLocale } from "../../i18n/locale";

export default function Spectators({names, compact, avatars}: {avatars?:readonly (string|null)[];names: readonly string[]; compact:boolean}) {
  const {t}=useLocale();
  const sheet=useRef<HTMLDialogElement>(null);
  const title=t("Spectators","观战席","ผู้ชม");
  return <>
    <button type="button" className="hra-spectators" data-viewers={names.length}
      aria-label={title+" · "+names.length} aria-haspopup="dialog" onClick={()=>sheet.current?.showModal()}>
      <svg width="19" height="19" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M2 12Q12 -3 22 12Q12 27 2 12Z"/><circle cx="12" cy="12" r="3"/>
      </svg>
      <strong>{title} · {names.length}</strong>
      {!compact && names.length>0 && <span>{names.slice(0,3).map((name,i)=><bdi key={i}>{name}</bdi>)}
        {names.length>3 && <b>+{names.length-3}</b>}</span>}
    </button>
    <dialog className="hra-spectators-list" aria-label={title} ref={sheet}
      onClick={e=>{if(e.target===e.currentTarget)sheet.current?.close();}}>
      <div>
        <header className="sticky top-0 flex items-center justify-between">
          <h2>{title} · {names.length}</h2>
          <button className="size-11 text-2xl" aria-label={t("Close","关闭","ปิด")} onClick={()=>sheet.current?.close()}>×</button>
        </header>
        {names.length ? <ol>{names.map((name,i)=><li key={i}>{avatar(avatars?.[i]??undefined)&&<img className="inline-block size-7 rounded-full mr-2" src={avatar(avatars?.[i]??undefined)} alt=""/>}<bdi>{name}</bdi></li>)}</ol>
          : <p>{t("No spectators yet","暂无观众","ยังไม่มีผู้ชม")}</p>}
      </div>
    </dialog>
  </>;
}
