import {useEffect,useState} from "react";
import {Link,useLocation} from "react-router-dom";
import type {Card, CardDatabase} from "@hero-rush/game-core/card";
import type {Competition} from "../transport/http/tournaments";
import type {useTournaments} from "../hooks/useTournaments";
import type {BattleDeckOptionV2} from "../battle-v2/decksV2";
import {useOnlineBattleV2} from "../hooks/useOnlineBattleV2";
import {useLocale} from "../i18n/locale";
import {useCardText} from "../i18n/cardText";
import {cardPrintIndex} from "../utils/cardVariants";
import {replayPath} from "../features/battle/presentation/replayLink";
import DeckPicker from "./battle-v2/DeckPicker";
import TournamentStream from "./TournamentStream";

type Table=Competition["tables"][number];
type Locked=NonNullable<Competition["players"][number]["locked"]>;
type Props={
  event:Competition;me:string;token:string;watchMode:boolean;decks:BattleDeckOptionV2[];
  db:CardDatabase;cardMap:Map<string,Card>;busy:boolean;run:ReturnType<typeof useTournaments>["run"];
};

export function watchable(event:Competition,table:Table,me:string){
  return event.broadcast && event.phase==="playing" && table.round===event.round && table.live
    && !table.winner && !table.players.includes(me);
}


function DeckList({db,locked}:{db:CardDatabase;locked:Locked}){
  const text=useCardText();
  const cards=cardPrintIndex(db);
  const counts=new Map<string,number>();
  for(const id of [...locked.deck,...locked.rushDeck])counts.set(id,(counts.get(id)??0)+1);
  return <ul className="ev-cards">{Array.from(counts,([id,count])=>{
    const card=cards.get(id);
    return <li key={id}><span>{card?text(card).name+" · ":""}{id}</span><b>×{count}</b></li>;
  })}</ul>;
}

export function TournamentDetail({event:d,me,token,watchMode,decks,db,cardMap,busy,run}:Props){
  const {t}=useLocale();
  const {search,key}=useLocation();
  const target=new URLSearchParams(search).get("target");
  const found=target==="standings"||target==="registration"||d.tables.some(x=>target==="table-"+x.no);
  useEffect(()=>{
    if(!found||!target)return;
    const el=document.getElementById("ev-"+target);
    el?.focus({preventScroll:true});
    el?.scrollIntoView({block:"center"});
  },[target,key,found]);
  const [choice,pick]=useState("");
  const [appeal,setAppeal]=useState("");
  const [watch,select]=useState<number>();
  const player=d.players.find(p=>p.id===me);
  const deck=decks.find(x=>x.id===choice&&!x.problem)??decks.find(x=>!x.problem);
  const ownTable=d.tables.find(x=>x.round===d.round&&x.players.includes(me)&&!x.winner);
  const name=(id:string)=>d.players.find(p=>p.id===id)?.name??"—";
  const checked=d.players.filter(p=>p.ready&&!p.drop).length;
  const swiss=d.format==="swiss";
  const tables=watchMode?d.tables.filter(table=>watchable(d,table,me)):[...d.tables].sort((a,b)=>b.round-a.round||Number(b.players.includes(me))-Number(a.players.includes(me)));
  const active=watch??(watchMode?tables[0]?.no:undefined);
  const round=(n:number)=>t("Round "+n,"第 "+n+" 轮","รอบ "+n);
  const check=t("Check in","签到","เช็กอิน");
  const withdrawn=t("Withdrawn","已退赛","ถอนตัว");
  return <article className="ev-detail">
    <header>
      <h2>{d.title}</h2>
      <p>{swiss?t("Swiss · "+d.limit+" rounds","瑞士轮 · 共 "+d.limit+" 轮","สวิส · "+d.limit+" รอบ"):t("Single elimination","单败淘汰","แพ้คัดออก")}
        {" · "}{d.phase==="open"?t("Registration","报名签到","รับสมัคร"):d.phase==="closed"?t("Finished","已结束","จบแล้ว"):round(d.round)}
        {" · "}{t("Registered","报名","สมัคร")} {d.players.length}/64 · {t("Checked in","已签到","เช็กอินแล้ว")} {checked}
        {d.broadcast&&t(" · 30 s delay"," · 延迟观战 30 秒"," · ชมช้า 30 วินาที")}
      </p>
    </header>
    <div className="ev-columns">
      <section>
        {d.phase==="open"&&!player&&(d.players.length>=64?<p>{t("Full","已满员","เต็ม")}</p>:<div className="ev-join">
          {deck?<DeckPicker label={t("Registration deck","参赛卡组","เด็คที่ใช้แข่ง")} decks={decks} selected={deck} disabled={busy} cardMap={cardMap} onPick={x=>pick(x.id)}/>:
            <Link className="ev-button" to="/plaza">{t("Prepare a valid deck","前往卡组准备合法构筑","จัดเด็คที่ถูกต้อง")}</Link>}
          <div><h3>{t("Register","报名参赛","สมัครแข่งขัน")}</h3>
            <p>{t("Your 50 characters and 9 Rush cards will be locked. Check in before the first round.","报名后锁定 50 张角色卡和 9 张冲击卡。请在首轮开始前签到。","เมื่อลงทะเบียนจะล็อกตัวละคร 50 ใบและการ์ดรัช 9 ใบ โปรดเช็กอินก่อนเริ่มรอบแรก")}</p>
            <button className="ev-button" disabled={busy||!deck} onClick={()=>deck&&run("join",d,{deck:deck.mainDeck,rushDeck:deck.rushDeck})}>
              {t("Register & lock deck","报名并锁定卡组","สมัครและล็อกเด็ค")}
            </button>
          </div>
        </div>)}
        {player&&<div className="ev-participant" id="ev-registration" tabIndex={-1}>
          <strong>{player.drop?withdrawn:player.ready?t("Checked in","已签到","เช็กอินแล้ว"):t("Registered","已报名","ลงทะเบียนแล้ว")}</strong>
          {!player.drop&&d.phase==="open"&&!player.ready&&<button className="ev-button" disabled={busy} onClick={()=>run("check",d)}>{check}</button>}
          {!player.drop&&d.phase!=="closed"&&!ownTable?.linked&&!ownTable?.appeal&&<button className="ev-withdraw" disabled={busy} onClick={()=>{
            if(confirm(t("Withdraw? You cannot rejoin this event.","确认退赛？退出后不能重新报名本场赛事。","ถอนตัวหรือไม่ คุณจะสมัครรายการนี้อีกไม่ได้")))void run("drop",d);
          }}>{t("Withdraw","退赛","ถอนตัว")}</button>}
        </div>}
        {d.players.filter(p=>p.locked).map(p=><details className="ev-locked" key={p.id}>
          <summary>{p.name} · {t("Locked deck","锁定卡组","เด็คที่ล็อก")}</summary>
          <DeckList db={db} locked={p.locked!}/>
        </details>)}
        {d.phase==="open"&&<section className="ev-players"><h3>{t("Players","参赛选手","ผู้เข้าแข่งขัน")}</h3>
          {!d.players.length&&<p>{t("No players yet","暂无选手报名","ยังไม่มีผู้สมัคร")}</p>}
          {d.players.map(p=><div key={p.id}><bdi>{p.name}</bdi><span>{p.drop?withdrawn:p.ready?t("Checked in","已签到","เช็กอินแล้ว"):t("Pending","待签到","ยังไม่เช็กอิน")}</span></div>)}
        </section>}
        {tables.map(table=>{
          const own=table.players.includes(me);
          const current=d.phase==="playing"&&table.round===d.round&&table.players.length===2;
          const stream=watchable(d,table,me);
          const names=table.players.map(name);
          return <section key={table.no} id={"ev-table-"+table.no} tabIndex={-1} className={current&&own?"ev-match ev-mine":"ev-match"}>
            <h3>{round(table.round)} · {t("Table ","桌号 ","โต๊ะ ")}{table.no}
              {table.paused&&t(" · Paused"," · 暂停中"," · หยุดชั่วคราว")}</h3>
            <div className="hra-lobby-pair"><bdi>{names[0]}</bdi><b>VS</b><bdi>{names[1]??t("Bye","轮空","ผ่านรอบ")}</bdi></div>
            {table.winner?<p>{t("Winner","胜方","ผู้ชนะ")} · {name(table.winner)}</p>:
              current&&own&&!table.linked&&!table.appeal?null:<p>{table.live?t("In play","比赛中","กำลังแข่ง"):table.needsRuling||table.appeal?t("Awaiting a ruling","等待裁判判定","รอคำตัดสินจากกรรมการ"):table.linked?t("Recording result","正在记录成绩","กำลังบันทึกผล"):t("Waiting for players","等待选手入场","รอผู้เล่น")}</p>}
            {table.appeal&&<p>{t("Appeal","申诉","อุทธรณ์")} · {table.appeal}</p>}
            {table.note&&<p>{t("Ruling","裁决","คำตัดสิน")} · {table.note}</p>}
            {current&&own&&!table.winner&&(!table.linked&&!table.appeal&&!table.paused||table.live)&&
              <TableEntry key={table.no} db={db} me={me} eventId={d.id} table={table}/>}
            {current&&own&&!table.appeal&&<form className="ev-appeal" onSubmit={e=>{
              e.preventDefault();
              if(appeal.trim())void run("appeal",d,{no:table.no,reason:appeal.trim()}).then(ok=>{if(ok)setAppeal("");});
            }}>
              <input maxLength={200} aria-label={t("Reason","申诉理由","เหตุผล")} placeholder={t("Appeal reason","申诉理由","เหตุผลในการอุทธรณ์")} value={appeal} onChange={e=>setAppeal(e.target.value)}/>
              <button disabled={busy||!appeal.trim()}>{t("Appeal","申诉","อุทธรณ์")}</button>
            </form>}
            {own&&table.match&&table.winner&&<Link className="ev-back" to={replayPath({match:table.match,step:0,event:0})}>{t("Replay","查看录像","ดูย้อนหลัง")} →</Link>}
            {stream&&<button className="ev-button" onClick={()=>select(active===table.no?0:table.no)}>
              {active===table.no?t("Close stream","收起观战","ปิดการชม"):t("Watch · 30 s delay","延迟观战 · 30 秒","ชมช้า 30 วินาที")}</button>}
            {stream&&active===table.no&&<TournamentStream token={token} id={d.id} no={table.no} names={names}/>}
          </section>;
        })}
        {watchMode&&!tables.length&&<p>{t("No live tables","暂无可观战的对局","ยังไม่มีโต๊ะให้ชม")}</p>}
      </section>
      <aside id="ev-standings" tabIndex={-1}>
        <h3>{t("Standings","赛事排名","อันดับ")}</h3>
        {!d.standings.length?<p>{t("Rankings appear after check-in.","选手签到后显示排名。","แสดงอันดับเมื่อเช็กอิน")}</p>:
        <table><thead><tr><th>#</th><th>{t("Player","选手","ผู้เล่น")}</th><th>{t("Wins","胜场","ชนะ")}</th><th>{t("Opp. wins","对手胜场","คู่แข่งชนะ")}</th></tr></thead>
          <tbody>{d.standings.map((p,i)=><tr key={p.id} data-me={p.id===me}><td>{i+1}</td><td>{name(p.id)}{p.drop&&" · "+withdrawn}</td><td>{p.score}</td><td>{p.tie}</td></tr>)}</tbody>
        </table>}
        {d.awards.map((award,i)=><p key={award.id} className="ev-award">
          {[t("Champion","冠军","ชนะเลิศ"),t("Runner-up","亚军","รองชนะเลิศ"),t("Third","季军","อันดับสาม")][i]??award.title} · {name(award.player)}
        </p>)}
      </aside>
    </div>
  </article>;
}

function TableEntry({db,me,eventId,table}:{db:CardDatabase;me:string;eventId:string;table:Table}){
  const {t}=useLocale();
  const online=useOnlineBattleV2(db,me);
  const {leaveTournament,status,submitting,battle}=online;
  useEffect(()=>()=>leaveTournament?.(eventId),[leaveTournament,eventId]);
  if(status==="replaced"||status==="error")return <button className="ev-button" onClick={()=>window.location.reload()}>{t("Reconnect","重新连接","เชื่อมต่ออีกครั้ง")}</button>;
  if(status==="queuing"&&online.eventId===eventId)return <div className="ev-room">
    <p role="status">{t("Waiting for your opponent. Stay on this page to start automatically.","已入场，等待对手。请留在此页，双方到齐后自动开赛。","รอคู่แข่ง โปรดอยู่หน้านี้ เกมจะเริ่มเมื่อครบทั้งสองคน")}</p>
    <button className="ev-button" onClick={()=>leaveTournament?.(eventId)}>{t("Leave table","取消等待","ออกจากโต๊ะ")}</button>
  </div>;
  if(status==="queuing")return <Link className="ev-back" to="/battle">{t("Leave your current queue first","请先返回对战大厅退出当前匹配或房间","โปรดออกจากคิวหรือห้องเดิมก่อน")} →</Link>;
  return <div className="ev-room">
    <button className="ev-button" disabled={status!=="connected"||submitting} onClick={()=>online.enterTournament?.(eventId,table.no)}>
      {table.live?t("Rejoin match","返回比赛","กลับเข้าเกม"):t("Enter match","进入比赛","เข้าแข่งขัน")}
    </button>
    {battle.lastError&&<p role="alert">{battle.lastError.message}</p>}
  </div>;
}
