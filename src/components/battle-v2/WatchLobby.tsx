import {avatar} from "../../utils/outfit";
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import type { OnlineSessionStateV2 } from "../../battle-v2/onlineBattleV2Session";
import { useLocale } from "../../i18n/locale";
import { useSignInDialog } from "../../hooks/useSignInDialog";

export default function WatchLobby({ signedIn, list, page }: {
  signedIn:boolean; list?:(offset:number)=>void; page:OnlineSessionStateV2["tables"];
}) {
  const {t}=useLocale();
  const navigate=useNavigate();
  const openSignIn = useSignInDialog();
  const [code,setCode]=useState("");
  const [offset,setOffset]=useState(0);
  useEffect(()=>{
    if (!signedIn || !list) return;
    list(offset);
    const timer=setInterval(()=>{if (!document.hidden) list(offset);},15000);
    return ()=>clearInterval(timer);
  },[signedIn,list,offset]);
  if (!signedIn) return <button type="button" aria-haspopup="dialog" className="hra-lobby-go mt-4 block text-center" onClick={openSignIn}>
    {t("Sign in to watch","登录后观战","เข้าสู่ระบบเพื่อรับชม")}</button>;
  if (page && !page.enabled) return <p className="hra-lobby-hint">{t("Spectating disabled","当前未开放观战","ยังไม่เปิดให้รับชม")}</p>;
  return <section className="hra-watch-lobby mt-4">
    <form className="hra-lobby-join" onSubmit={e=>{e.preventDefault();if (/^[A-F0-9]{6}$/.test(code)) navigate("/observe/"+code);}}>
      <input className="hra-lobby-code" maxLength={6} aria-label={t("Room code","房间码","รหัสห้อง")}
        value={code} onChange={e=>setCode(e.target.value.trim().toUpperCase())} placeholder={t("Room code","房间码","รหัสห้อง")}/>
      <button className="hra-lobby-go" disabled={!/^[A-F0-9]{6}$/.test(code)}>{t("Watch","凭码观战","เข้าชม")}</button>
    </form>
    <div className="flex min-h-12 items-center justify-between font-bold">
      <h3>{t("Live tables","公开对局","เกมสาธารณะ")}</h3>
      <button className="min-h-11 text-sm underline" disabled={!list} onClick={()=>list?.(offset)}>{t("Refresh","刷新","รีเฟรช")}</button>
    </div>
    {!page ? <p>…</p> : page.tables.length===0 && <p className="hra-lobby-hint">{t("No live tables","暂无公开对局","ยังไม่มีเกม")}</p>}
    <div className="hra-watch-tables">
      {page?.tables.map(row=><Link key={row.matchId} to={"/observe/"+row.matchId} className="hra-watch-table">
        <span className="hra-watch-pair">
          <bdi>{avatar(row.avatars?.[0]??undefined)&&<img src={avatar(row.avatars?.[0]??undefined)} className="inline-block size-7 rounded-full mr-1" alt=""/>}{row.names[0]}</bdi><strong>VS</strong><bdi>{avatar(row.avatars?.[1]??undefined)&&<img src={avatar(row.avatars?.[1]??undefined)} className="inline-block size-7 rounded-full mr-1" alt=""/>}{row.names[1]}</bdi>
        </span>
        <span className="flex flex-wrap items-center justify-between gap-x-2 px-4 py-2 text-sm">
          <span>{row.mode==="ranked"?t("Ranked","排位","จัดอันดับ"):t("Casual","休闲","ทั่วไป")} · {t("Viewers","观战","ผู้ชม")} {row.viewers}</span>
          <strong>{t("Watch","进入观战","เข้าชม")} →</strong>
        </span>
      </Link>)}
    </div>
    {offset>0 && <button className="min-h-11 px-2" onClick={()=>setOffset(offset-32)}>{t("Previous","上一页","ก่อนหน้า")}</button>}
    {page?.more && <button className="min-h-11 px-2" onClick={()=>setOffset(offset+32)}>{t("Next","下一页","ถัดไป")}</button>}
  </section>;
}
