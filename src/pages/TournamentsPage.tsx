import {useMemo} from "react";
import {Link, useLocation, useSearchParams} from "react-router-dom";
import type {Card, CardDatabase, Deck} from "@hero-rush/game-core/card";
import {useAuth} from "../hooks/useAuth";
import {useLocale, type Translate} from "../i18n/locale";
import {usePrintAccess} from "../hooks/usePrintAccess";
import {localBattleDecksV2} from "../battle-v2/decksV2";
import {useTournaments} from "../hooks/useTournaments";
import type {Competition} from "../transport/http/tournaments";
import {Mark} from "../components/RewardKit";
import {LobbyCover, ModeMark} from "../components/battle-v2/LobbyArt";
import {TournamentDetail, watchable} from "../components/TournamentDetail";
import "../design/workspace.css";
import "../components/battle-v2/lobby.css";
import "./tournaments.css";

type Props={db:CardDatabase;cardMap:Map<string,Card>;savedDecks:Deck[]};

export default function TournamentsPage(props:Props){
  const {session}=useAuth();
  return session?<Center {...props} key={session.user.id} token={session.access_token}/>:null;
}

function eventStatus(d:Competition,t:Translate){
  if(d.phase==="open")return d.players.length>=64?t("Full","已满员","เต็ม"):t("Open","报名中","เปิดรับสมัคร");
  return d.phase==="closed"?t("Finished","已结束","จบแล้ว"):t("In progress","进行中","กำลังแข่ง");
}

function Center({db,cardMap,savedDecks,token}:Props&{token:string}){
  const {t}=useLocale();
  const access=usePrintAccess();
  const decks=useMemo(()=>localBattleDecksV2(db,cardMap,savedDecks,access),[db,cardMap,savedDecks,access]);
  const [params,go]=useSearchParams();
  const {key}=useLocation();
  const {state,busy,error,run}=useTournaments(token,true,params.has("target")?key:undefined);
  const tabs={all:t("All events","全部赛事","ทั้งหมด"),mine:t("My events","我的赛事","ของฉัน"),watch:t("Watch","赛事观战","ชมการแข่งขัน")};
  const tab=params.get("tab")==="mine"?"mine":params.get("tab")==="watch"?"watch":"all";
  const id=params.get("event");
  const current=state?.events.find(d=>d.id===id);
  const list=state?.events.filter(d=>tab==="mine"?d.players.some(p=>p.id===state.me):tab==="watch"?d.tables.some(table=>watchable(d,table,state.me)):true);
  const refresh=t("Refresh","刷新","รีเฟรช");
  const heading=t("Event hub","赛事中心","ศูนย์การแข่งขัน");
  const back=t("Back to list","返回列表","กลับไปที่รายการ");
  return <div className="hra-lobby hra-events h-full overflow-y-auto scrollbar-thin">
    <div className="hra-lobby-layout">
      <LobbyCover tournament/>
      <nav className="hra-lobby-modes" aria-label={heading}>
        {(["all","mine","watch"] as const).map(k=><button key={k} aria-pressed={tab===k} onClick={()=>go(k==="all"?{}:{tab:k})}>
          {k==="all"?<Mark name="week"/>:<ModeMark mode={k==="watch"?"watch":"friend"}/>}
          {tabs[k]}
        </button>)}
      </nav>
      <div className="hra-lobby-desk">
        <div className="hra-lobby-heading">
          {id?<button className="ev-back" onClick={()=>go({tab})}>← {back}</button>:<h2>{tabs[tab]}</h2>}
          <button className="ev-refresh" title={refresh} aria-label={refresh} disabled={busy} onClick={()=>run("list")}><Mark name="swap"/>{refresh}</button>
        </div>
        {error&&<p role="alert" className="ev-error">{t("Please refresh and try again.","请刷新后重试。","โปรดรีเฟรชแล้วลองอีกครั้ง")} {error}</p>}
        {!state&&!error&&<p className="ev-quiet" role="status">{t("Loading…","加载中…","กำลังโหลด…")}</p>}
        {state&&(id?current?
          <TournamentDetail key={id} event={current} me={state.me} decks={decks} db={db} cardMap={cardMap}
            token={token} watchMode={tab==="watch"} busy={busy} run={run}/>:
          <p className="ev-quiet" role="status">{t("Event unavailable","该赛事已不可用","ไม่พบการแข่งขัน")}</p>
        :list?.length?<ul className="ev-list">{list.map(d=>{
          const mine=d.players.find(p=>p.id===state.me);
          const available=d.tables.filter(table=>watchable(d,table,state.me)).length;
          return <li key={d.id}>
            <Link className="ev-row" data-phase={d.phase} to={{search:"?"+new URLSearchParams({tab,event:d.id})}}>
              <div className="ev-ribbon">{eventStatus(d,t)}</div>
              <div>
                <h3>{d.title}</h3>
                <p>{d.format==="swiss"?t("Swiss","瑞士轮","สวิส"):t("Knockout","单败淘汰","แพ้คัดออก")}
                  {d.round>0&&" · "+t("Round "+d.round,"第 "+d.round+" 轮","รอบ "+d.round)}
                  {mine&&" · "+(mine.drop?t("Withdrawn","已退赛","ถอนตัว"):mine.ready?t("Checked in","已签到","เช็กอินแล้ว"):t("Registered","已报名","ลงทะเบียนแล้ว"))}
                </p>
              </div>
              <span className="ev-pop">{tab==="watch"?available+" "+t("tables","桌可观战","โต๊ะ"):d.players.length+" / 64 "+t("players","人","คน")}</span>
              <b>{tab==="watch"?tabs.watch:t("Details","查看详情","รายละเอียด")} <Mark name="play"/></b>
            </Link>
          </li>;
        })}</ul>:<Empty tab={tab} all={()=>go({})}/>)}
      </div>
    </div>
  </div>;
}

function Empty({tab,all}:{tab:"all"|"mine"|"watch";all:()=>void}){
  const {t}=useLocale();
  return <>
    <section className="ev-empty" role="status">
      <svg aria-hidden viewBox="0 0 180 102" width="180" height="102">
        <path fill="#526599" opacity=".18" d="M0 73l55-19L8 28l62 12-2-37 37 36 61-24-39 39 53 12-65 12-39 15-17-25Z"/>
        <g stroke="#121931" strokeWidth="4" strokeLinejoin="round">
          <path fill="#ffbf21" d="M66 25H43Q47 59 77 59l-1-8Q58 50 54 34h16zm48 0h23q-4 34-34 34l1-8q18-1 22-17h-16z"/>
          <path fill="#ffdc34" d="M60 16h60q-2 40-24 48v9l10 5H74l10-5v-9Q62 56 60 16Z"/>
          <path fill="#20294b" d="M71 78h38l5 10H66Z"/>
        </g>
        <path fill="#ffab12" d="M112 19h5q-2 34-23 44l-1-9q16-10 19-35"/>
        <path fill="#fff7c6" d="M65 20h9l4 23-7-6z"/>
        <path fill="#171f3c" d="m90 26 4 9 10 1-8 7 3 10-9-6-9 6 3-10-8-7 10-1z"/>
        <path fill="#ee3745" d="m33 16 3 7 8 2-8 2-3 7-2-7-8-2 8-2zm110 39 4 9 10 3-10 3-4 10-3-10-10-3 10-3z"/>
      </svg>
      <h3>{tab==="mine"?t("No registrations yet","还没有报名赛事","ยังไม่ได้ลงทะเบียน"):tab==="watch"?t("No tables to watch","暂无可观战的对局","ยังไม่มีโต๊ะให้ชม"):t("No events yet","暂无赛事","ยังไม่มีการแข่งขัน")}</h3>
      {tab==="all"?<p>{t("New events will appear here when registration opens.","赛事开放报名后会显示在这里。","เมื่อเปิดรับสมัคร รายการจะแสดงที่นี่")}</p>:
        <button className="ev-back" onClick={all}>{t("View all events","查看全部赛事","ดูการแข่งขันทั้งหมด")} →</button>}
    </section>
    {tab==="all"&&<ol className="ev-steps">
      <li><b>01</b>{t("Register and lock a deck","报名并锁定卡组","สมัครและล็อกเด็ค")}</li>
      <li><b>02</b>{t("Check in before play","赛前签到","เช็กอินก่อนแข่ง")}</li>
      <li><b>03</b>{t("Enter your table","进入本轮比赛","เข้าโต๊ะแข่งขัน")}</li>
    </ol>}
  </>;
}
