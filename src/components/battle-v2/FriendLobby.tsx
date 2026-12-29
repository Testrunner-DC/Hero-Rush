import {avatar} from "../../utils/outfit";
import { useLocale } from "../../i18n/locale";
import DeckPicker from "./DeckPicker";
import type {Card} from "@hero-rush/game-core";
import type { RoomStateV2, RoomActionV2 } from "@hero-rush/protocol";
import type { BattleDeckOptionV2 } from "../../battle-v2/decksV2";
import Social from "../Social";
import RoomInvite from "./RoomInvite";

type Props = {cardMap:Map<string,Card>;room:RoomStateV2; decks:BattleDeckOptionV2[]; busy:boolean; send:(action:RoomActionV2)=>void; leave:()=>void};
export default function FriendLobby({cardMap, room, decks, busy, send, leave}:Props) {
  const { t }=useLocale();
  const {settings,members,seat,ownDeck}=room;
  const me=members[seat]!;
  const locked=seat!==0 || busy;
  const selected=decks.find(d=>d.mainDeck.every((id,i)=>ownDeck.deck?.[i]===id)
    && d.rushDeck.every((id,i)=>ownDeck.rushDeck?.[i]===id) && d.mainDeck.length===50 && d.rushDeck.length===9);
  return <section className="hra-lobby-wait">
    {!members[1]&&<Social room={room.roomCode}/>}
    {!members[1] ? <RoomInvite key={room.roomCode} code={room.roomCode}/> :
      <div className="flex justify-center gap-2 text-sm">
        {t("Room","房间码","รหัสห้อง")} <strong className="select-all tracking-widest">{room.roomCode}</strong>
        {settings.spectators && t(" · Watch by code"," · 凭码观战"," · ชมด้วยรหัส")}
      </div>}
    <div className="grid grid-cols-2 gap-2" aria-live="polite">
      {members.map((member,i)=><div key={i} className="min-w-0 border-y border-current/20 py-2">
        <div className="truncate font-black">{avatar(member?.avatar)&&<img className="mr-2 inline-block size-9 rounded-full" alt="" src={avatar(member?.avatar)}/>}{member?.name ?? t("Waiting for friend","等待好友加入","รอเพื่อน")}</div>
        <small>{i===0?t("Host","房主","เจ้าของห้อง"):t("Guest","成员","สมาชิก")}{i===seat && t(" (You)","（你）"," (คุณ)")}
          {member && (" · "+(!member.connected?t("Offline","离线","ออฟไลน์"):member.ready?t("Ready","已准备","พร้อม"):t("Not ready","未准备","ยังไม่พร้อม")))}</small>
      </div>)}
    </div>
    <div className="grid gap-2 text-left text-sm sm:grid-cols-2">
      <DeckPicker cardMap={cardMap} decks={decks} disabled={busy} selected={selected}
        label={t("Your deck","本局卡组","เด็คของคุณ")}
        onPick={deck=>send({kind:"deck",deckSelection:{wardrobeKey:deck.name,deckArt:deck.deckArt,deck:deck.mainDeck,rushDeck:deck.rushDeck}})}/>
      <label>{t("Turn order","先后手","ลำดับการเล่น")}
        <select className="hra-lobby-field" disabled={locked} value={settings.opening}
          onChange={e=>send({kind:"settings",settings:{...settings,opening:e.target.value==="choice"?"choice":"random"}})}>
          <option value="choice">{t("Flip coin","翻币决定","โยนเหรียญ")}</option>
          <option value="random">{t("Random","随机决定","สุ่ม")}</option>
        </select>
      </label>
    </div>
    <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
      {room.watchingEnabled && <label className="flex min-h-10 items-center gap-2">
        <input type="checkbox" disabled={locked} checked={settings.spectators}
          onChange={e=>send({kind:"settings",settings:{...settings,spectators:e.target.checked}})}/>
        {t("Allow spectators by code","允许凭码观战","อนุญาตให้ชมด้วยรหัส")}
      </label>}
      {!seat && members[1] && <button className="min-h-10 underline" disabled={busy} onClick={()=>send({kind:"kick"})}>
        {t("Remove & change code","移出成员并换码","นำออกและเปลี่ยนรหัส")}</button>}
    </div>
    {members[1] && <button className="hra-lobby-go" disabled={busy || !members.every(m=>m?.connected)}
      onClick={()=>send({kind:"ready",ready:!me.ready})}>{me.ready?t("Cancel ready","取消准备","ยกเลิกพร้อม"):t("Ready","准备","พร้อม")}</button>}
    <button className="hra-lobby-cancel" disabled={busy} onClick={leave}>
      {seat?t("Leave room","离开房间","ออกจากห้อง"):t("Close room","解散房间","ปิดห้อง")}</button>
  </section>;
}
