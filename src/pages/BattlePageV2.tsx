import "../design/workspace.css";
import { LobbyCover, ModeMark, WaitingPair } from "../components/battle-v2/LobbyArt";
import "../components/battle-v2/lobby.css";
import { DisconnectNotice, ResultTimes } from "../components/battle-v2/ThinkingTime";
import { battleError, battleLabel } from "../i18n/battle";
import { useLocale } from "../i18n/locale";
import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import type { Card, CardDatabase, Deck } from "@hero-rush/game-core";
import { PRACTICE_LEVELS_V2 } from "@hero-rush/protocol";
import RematchControlsV2 from "../components/battle-v2/RematchControlsV2";
import { ResultReport } from "../components/battle-v2/ReplayTools";
import ResultHeading from "../components/battle-v2/ResultHeading";
import { useMusicScene } from "../features/music/Music";
import { matchMusic } from "../features/music/score";
import { unlockSound } from "../features/battle/presentation/battleSound";
import { useBattleFeedback, useBattleMotion } from "../hooks/useBattleFeedback";
import { useOnlineBattleV2 } from "../hooks/useOnlineBattleV2";
import { localBattleDecksV2, practiceBattleDecksV2 } from "../battle-v2/decksV2";
import { loadStarters, practiceStarters } from "../features/decks/starters";
import { usePrintAccess } from "../hooks/usePrintAccess";
import type { SandboxLaunchStateV2 } from "../battle-v2/sandboxLaunchV2";
import { puzzles } from "../battle-v2/puzzles";
import { puzzleProgress } from "../battle-v2/usePuzzle";
import { useAuth } from "../hooks/useAuth";

import DeckPicker from "../components/battle-v2/DeckPicker";
import RankedPanel from "../components/battle-v2/RankedPanel";
const FriendLobby = lazy(()=>import("../components/battle-v2/FriendLobby"));
const WatchLobby = lazy(()=>import("../components/battle-v2/WatchLobby"));
import Tournaments from "../components/Tournaments";
import Social from "../components/Social";
import { pastedRoomCode, roomCodeFromHash } from "../features/battle/presentation/roomInvite";

const loadBoard = () => import("../components/battle-v2/BattleScreenV2");
const BattleScreenV2 = lazy(loadBoard);

type LobbyMode = "ranked" | "casual" | "friend" | "sandbox" | "lesson" | "watch";

export default function BattlePageV2({ db, savedDecks, cardMap }: { db: CardDatabase; savedDecks: Deck[]; cardMap: Map<string, Card> }) {
  const { t } = useLocale();
  const { user, session } = useAuth();
  const online = useOnlineBattleV2(db, session?.user.id);
  useEffect(() => {
    // A room or queue is the first point where the match is imminent.
    if (online.status === "queuing" || online.room) void loadBoard().catch(() => {});
  }, [online.status, online.room]);
  const { motion } = useBattleMotion();
  const { sound, volume } = useBattleFeedback();
  const prepareAudio = () => { if (sound && volume) unlockSound(); };
  useMusicScene(matchMusic(online.status, online.battle.view?.status === "finished", online.battle.view,
    online.battle.result?.winner, online.battle.seat ?? undefined));
  const navigate = useNavigate();
  const playerName = user?.nickname || user?.username || "Player";
  const [selectedDeckId, setSelectedDeckId] = useState("");
  const [sandboxOpponentDeckId, setSandboxOpponentDeckId] = useState("");
  const [openingOrder, setOpeningOrder] = useState<SandboxLaunchStateV2["openingOrder"]>("choice");
  const [opponent, setOpponent] = useState<SandboxLaunchStateV2["opponent"]>();
  const [guided, setGuided] = useState(false);
  const [exercise,setExercise]=useState("");
  const { hash } = useLocation();
  const [roomCode, setRoomCode] = useState("");
  const [invalidInvite, setInvalidInvite] = useState(false);
  const [choice, setMode] = useState<LobbyMode>("friend");
  const mode = online.room ? "friend" : online.queueMode ?? choice;
  const practice = mode === "sandbox" || mode === "lesson";
  const [loadedStarters, setLoadedStarters] = useState<{ db: CardDatabase; decks: Awaited<ReturnType<typeof loadStarters>> }>();
  useEffect(() => {
    if (!practice) return;
    let cancelled = false;
    loadStarters(db).then(decks => { if (!cancelled) setLoadedStarters({ db, decks }); }).catch(() => {});
    return () => { cancelled = true; };
  }, [db, practice]);
  const group = mode==="sandbox"?"friend":mode==="casual"||mode==="ranked"?"match":mode;
  useEffect(()=>{
    if (online.room) setMode("friend");
    if (online.queueMode) setMode(online.queueMode);
  },[online.room,online.queueMode]);
  useEffect(() => {
    if (hash==="#watch") { setMode("watch"); navigate("/battle",{replace:true}); return; }
    if (!/^#room=/i.test(hash)) return;
    const code = roomCodeFromHash(hash);
    setMode("friend");
    setRoomCode(code ?? "");
    setInvalidInvite(!code);
    navigate("/battle", { replace: true });
  }, [hash, navigate]);
  const access=usePrintAccess();
  const deckOptions = useMemo(() => localBattleDecksV2(db, cardMap, savedDecks,access), [db, cardMap, savedDecks,access]);
  const practiceDeckOptions = useMemo(() => practiceBattleDecksV2(db, deckOptions,
    loadedStarters?.db === db ? loadedStarters.decks : practiceStarters(db)), [db, deckOptions, loadedStarters]);
  const lobbyDeckOptions = practice ? practiceDeckOptions : deckOptions;
  const selectedDeck = lobbyDeckOptions.find(deck => deck.id === selectedDeckId) ?? lobbyDeckOptions[0] ?? null;
  const sandboxOpponentDeck = practiceDeckOptions.find(deck => deck.id === sandboxOpponentDeckId)
    ?? practiceDeckOptions[1] ?? practiceDeckOptions[0] ?? null;
  const problems = {
    entry: t("Check card numbers and quantities", "检查卡号、种类与数量", "ตรวจสอบรหัส ประเภท และจำนวนการ์ด"),
    size: t("Requires 50 characters", "需要 50 张角色卡", "ต้องมีตัวละคร 50 ใบ"),
    colors: t("Maximum two colors", "最多两种颜色", "ใช้ได้ไม่เกิน 2 สี"),
    copies: t("Up to 3 per name", "同名最多 3 张", "ชื่อซ้ำได้ไม่เกิน 3 ใบ"),
    rush: t("Requires 9 Rush cards", "需要 9 张冲击卡", "ต้องมีการ์ดรัช 9 ใบ"),
  };
  const deckSize = selectedDeck
    ? `${selectedDeck.mainDeck.length} ${t("main", "张主卡", "ใบในเด็คหลัก")} · ${selectedDeck.rushDeck.length} ${t("Rush", "张冲击卡", "ใบในเด็ครัช")}`
    : t("No deck available", "尚无可用卡组", "ไม่มีเด็คที่ใช้ได้");
  const disconnected = online.status === "reconnecting" || (online.status === "error" && !online.battle.lastError);
  const waitingForConnection = online.status !== "connected" || online.submitting;
  const warning = disconnected
    ? t("Connection lost. Stay here while we reconnect.", "连接中断，请留在此页等待自动重连。", "การเชื่อมต่อหลุด โปรดรอที่หน้านี้เพื่อเชื่อมต่ออีกครั้ง")
    : online.battle.lastError && battleError(online.battle.lastError.message, t, online.battle.lastError.code);
  const canEnter = Boolean(selectedDeck && selectedDeck.mainDeck.length === 50 && selectedDeck.rushDeck.length === 9);
  const canEnterSandbox = Boolean(canEnter
    && sandboxOpponentDeck
    && sandboxOpponentDeck.mainDeck.length === 50
    && sandboxOpponentDeck.rushDeck.length === 9);
  const surrender = () => { if (window.confirm(t("Concede and end this match?", "确定投降并结束本局对战吗？", "ยอมแพ้และจบเกมนี้หรือไม่"))) online.surrender(); };

  const rematch = online.status === "ended" && online.rematch ? (
    <RematchControlsV2 cardMap={cardMap} key={online.battle.matchId} status={online.rematch} decks={deckOptions}
      pending={online.submitting} error={warning || null} onReady={online.requestRematch} />
  ) : null;

  const times = online.status === "ended" && online.clock && online.battle.seat !== null
    ? <ResultTimes clock={online.clock} seat={online.battle.seat} /> : null;
  const report=online.status==="ended" && session && online.battle.matchId
    ? <ResultReport key={session.user.id+online.battle.matchId} token={session.access_token} id={online.battle.matchId}
      mode={mode==="casual"||mode==="ranked"?mode:undefined}/> : null;

  if (disconnected && online.battle.view) {
    return <main role="status" className="grid h-full place-items-center p-6 text-center text-sm">{warning}</main>;
  }

  if (online.status === "replaced") {
    return (
      <main className="grid h-full place-content-center gap-5 p-6 text-center">
        <p role="status">{t("This match is open in another window.", "对局已在其他窗口恢复。", "เกมนี้เปิดอยู่ในหน้าต่างอื่นแล้ว")}</p>
        <button type="button" onClick={online.returnToLobby} className="min-h-11 rounded-md bg-[#d83c30] px-4 text-sm font-semibold text-white">
          {t("Resume here", "在此窗口恢复", "กลับเข้าเกมในหน้าต่างนี้")}
        </button>
        <Link to="/" className="text-sm font-medium">{t("Home", "返回主页", "หน้าหลัก")}</Link>
      </main>
    );
  }

  if ((online.status === "inGame" || online.status === "ended") && online.battle.view) {
    const notice = rematch ? null : online.opponentConnected || online.status === "ended" ? warning
      : <DisconnectNotice deadline={online.reconnectDeadline} />;
    return (
      <div className="relative h-full">
        {session&&online.status==="inGame"&&online.battle.matchId&&<>
          <Social game={online.battle.matchId}/>
          <div className="absolute top-2 right-44 z-[79]"><Tournaments token={session.access_token} match={online.battle.matchId}/></div>
        </>}
        {notice && <div role="status" className="pointer-events-none absolute left-1/2 top-3 z-[70] -translate-x-1/2 rounded-lg bg-amber-100 px-4 py-2 text-xs font-medium text-amber-950 shadow">{notice}</div>}
        {online.battle.view.status !== "finished" && <button disabled={online.submitting} onClick={surrender} className="absolute right-2 top-2 z-[80] h-8 rounded-md bg-white px-3 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50">{t("Concede", "投降", "ยอมแพ้")}</button>}
        <BattleScreenV2 spectators={online.spectators} spectatorAvatars={online.spectatorAvatars} key={online.battle.matchId} feedbackToken={online.feedbackToken} clock={online.clock} resultActions={report || times || rematch ? <>{report}{times}{rematch}</> : null} view={online.battle.view} db={db} events={online.battle.events} submitting={online.submitting} onSubmitMulligan={online.submitMulligan} onSubmitGameCommand={online.submitGameCommand} onReturnToLobby={online.returnToLobby} />
      </div>
    );
  }

  const joinQueue = () => { prepareAudio(); if (selectedDeck) online.joinQueue(selectedDeck.mainDeck, selectedDeck.rushDeck, mode === "ranked" ? "ranked" : "casual",selectedDeck.name,selectedDeck.deckArt); };
  const createRoom = () => { prepareAudio(); if (selectedDeck) online.createPrivateRoom(selectedDeck.mainDeck, selectedDeck.rushDeck,selectedDeck.name,selectedDeck.deckArt); };
  const hasRoomCode = /^[A-F0-9]{6}$/.test(roomCode);
  const joinRoom = () => { prepareAudio(); if (selectedDeck && hasRoomCode) online.joinPrivateRoom(roomCode, selectedDeck.mainDeck, selectedDeck.rushDeck,selectedDeck.name,selectedDeck.deckArt); };
  const enterSandbox = () => {
    if (!selectedDeck || !sandboxOpponentDeck || !canEnterSandbox) return;
    const state: SandboxLaunchStateV2 = {
      source: "battle-lobby",
      guided:mode==='lesson'||guided,
      opponent:mode==="lesson"&&exercise?undefined:opponent,
      openingOrder:mode==="lesson"&&exercise?"first":openingOrder,
      puzzle:mode==="lesson"?exercise:undefined,
      seed:mode==="lesson"&&exercise?"lesson:"+exercise:`hero-rush-sandbox-${Date.now()}`,
      players: [
        { name: playerName.trim(), deckName: selectedDeck.name, deckArt:selectedDeck.deckArt, deck: selectedDeck.mainDeck, rushDeck: selectedDeck.rushDeck },
        { name: opponent ? t("Practice bot", "陪练", "บอตฝึกซ้อม") : "Player 2", deckName: sandboxOpponentDeck.name, deckArt:sandboxOpponentDeck.deckArt, deck: sandboxOpponentDeck.mainDeck, rushDeck: sandboxOpponentDeck.rushDeck },
      ],
    };
    prepareAudio();
    navigate("/battle/sandbox", { state });
  };

  const modes = [
    {key:"match",label:t("Match","匹配","จับคู่"),mode:"casual"},
    {key:"friend",label:t("Friend room","好友房","ห้องเพื่อน"),mode:"friend"},
    {key:"watch",label:t("Watch","观战","รับชม"),mode:"watch"},
    {key:"lesson",label:t("Tutorial","教学","สอนเล่น"),mode:"lesson"},
  ] as const;
  const choices = group==="match" ? [
    ["ranked",t("Ranked","排位","จัดอันดับ")],["casual",t("Casual","休闲匹配","ทั่วไป")],
  ] as const : group==="friend" ? [
    ["friend",t("Two players","双人对战","เล่นสองคน")],["sandbox",t("Practice","自由练习","ฝึกเล่น")],
  ] as const : null;
  const deckProblems = (practice ? [selectedDeck, sandboxOpponentDeck] : [selectedDeck])
    .flatMap(deck => deck?.problem ? [deck.name + " · " + problems[deck.problem]] : []);
  const result = online.battle.result;
  if (online.status === "ended" && result) {
    const outcome = result.winner === null ? "neutral" : result.winner === online.battle.seat ? "win" : "loss";
    const reason = {
      surrender: t("Concession", "投降", "ยอมแพ้"),
      disconnect_timeout: t("Connection timed out", "断线超时", "หมดเวลาเชื่อมต่อ"),
      action_timeout: t("Action timed out", "操作超时", "หมดเวลาดำเนินการ"),
      recovery_timeout: t("Resume timed out", "恢复超时", "หมดเวลากลับเข้าเกม"),
      game_rule: t("Game complete", "对局结束", "จบตามกฎ"),
    }[result.reason];
    return (
      <main data-arena-motion={motion ? "on" : "off"} data-result={outcome}
        className="hra-result-scene h-full">
        <section className="hra-result-sheet">
          <ResultHeading outcome={outcome} standalone winner={result.winner} facing={online.battle.seat??0}
            scores={result.scores} reason={reason}/>
          <div className="hra-result-extras">{report}{times}{rematch}</div>
          <footer className="hra-result-actions">
            <button type="button" onClick={online.returnToLobby}>{t("Back to lobby", "返回对战大厅", "กลับห้องต่อสู้")}</button>
          </footer>
        </section>
      </main>
    );
  }
  const primary = "hra-lobby-go";
  const queuing = online.status === "queuing";
  const currentMode = modes.find(item => item.key === group)!;
  return (
    <main className="hra-lobby h-full overflow-y-auto scrollbar-thin" data-arena-motion={motion ? "on" : "off"}>
      <div className="hra-lobby-layout">
        <LobbyCover />
        <nav className="hra-lobby-modes" aria-label={t("Game mode", "对战模式", "โหมดการเล่น")}>
          {modes.map(item => (
            <button key={item.key} aria-pressed={group === item.key} disabled={!!online.room || queuing || online.submitting} onClick={() => {
              setMode(item.mode);
              if (item.mode==="lesson") { setOpponent("easy"); setOpeningOrder("first"); }
            }}>
              <ModeMark mode={item.key} />
              {item.label}
            </button>
          ))}
        </nav>
        <div className="hra-lobby-desk">
          <div className="hra-lobby-heading"><h2>{currentMode.label}</h2>
            {session&&<Tournaments key={session.user.id} token={session.access_token} deck={selectedDeck}/>}
          </div>
          {mode==="watch" ? <Suspense fallback={<p>…</p>}><WatchLobby signedIn={!!session} page={online.tables}
            list={online.status==="connected"?online.listTables:undefined}/></Suspense> : online.room ?
            <Suspense fallback={<p>…</p>}><FriendLobby cardMap={cardMap} room={online.room} decks={deckOptions} busy={online.submitting} send={online.roomAction} leave={online.leaveQueue}/></Suspense> :
            queuing ? (
            <section className="hra-lobby-wait">
              <WaitingPair name={playerName} />
              <p role="status">{t("Finding an opponent…","正在寻找对手…","กำลังค้นหาคู่แข่ง…")}</p>
              <button onClick={online.leaveQueue} className="hra-lobby-cancel">{t("Cancel", "取消等待", "ยกเลิก")}</button>
            </section>
          ) : (
            <section className="hra-lobby-form">
              <div className="hra-lobby-decks">
              <div className="hra-lobby-fields">
                <DeckPicker label={practice ? t("Player 1 deck","玩家 1 卡组","เด็คผู้เล่น 1") : t("Your deck","本局卡组","เด็คของคุณ")}
                  decks={lobbyDeckOptions} cardMap={cardMap} selected={selectedDeck} onPick={deck=>setSelectedDeckId(deck.id)}/>
                {practice && <div data-ui-contract="hero-rush-v2-lobby-sandbox-setup">
                  <DeckPicker label={opponent ? t("Bot deck","陪练卡组","เด็คบอต") : t("Player 2 deck","玩家 2 卡组","เด็คผู้เล่น 2")}
                    decks={practiceDeckOptions} cardMap={cardMap} selected={sandboxOpponentDeck} onPick={deck=>setSandboxOpponentDeckId(deck.id)}/>
                </div>}
              </div>
              <div className="hra-lobby-meta">
                {deckProblems.length > 0
                  ? <span role="alert" className="text-red-700">{deckProblems.join(" / ")}</span>
                  : <span>{practice ? t("50 main + 9 Rush per deck", "每副卡组含 50 张主卡和 9 张冲击卡", "เด็คละ 50 การ์ดหลักและ 9 การ์ดรัช") : deckSize}</span>}
                <Link to="/plaza?tab=mine">{t("Manage decks", "管理卡组", "จัดการเด็ค")}</Link>
              </div>

              </div>
              <div className="hra-lobby-options">
          {choices && <div className="hra-lobby-levels" style={{gridTemplateColumns:"1fr 1fr"}} role="group" aria-label={currentMode.label}>
            {choices.map(([key,label])=><button type="button" className="min-h-11" key={key} disabled={online.submitting}
              aria-pressed={mode===key} onClick={()=>setMode(key)}>{label}</button>)}
          </div>}
          {mode === "ranked" && <RankedPanel key={session?.user.id ?? "guest"} token={session?.access_token} />}

              {mode==="sandbox" && <div role="group" aria-label={t("Opponent", "练习对手", "คู่ฝึก")} className="hra-lobby-levels">
                {([undefined, ...PRACTICE_LEVELS_V2] as const).map(level =>
                  <button key={level ?? "manual"} type="button" data-practice-level={level ?? "manual"}
                    aria-pressed={opponent === level} onClick={() => setOpponent(level)}
                    className="min-h-11">
                    {level === "advanced" ? t("Advanced bot", "进阶陪练", "บอตขั้นสูง") :
                      level === "standard" ? t("Standard bot", "标准陪练", "บอตมาตรฐาน") :
                      level === "easy" ? t("Easy bot", "入门陪练", "บอตง่าย") : t("Both sides", "双手操作", "เล่นสองฝ่าย")}
                  </button>)}
              </div>}
              {mode==="sandbox" && <div role="group" aria-label={t("Player 1 turn order","玩家 1 先后手","ลำดับผู้เล่น 1")} className="hra-lobby-levels">
                {(["choice","first","second","random"] as const).map(order =>
                  <button key={order} type="button" className="min-h-11" data-opening-order={order}
                    aria-pressed={openingOrder === order} onClick={() => setOpeningOrder(order)}>
                    {order === "choice" ? t("Flip coin","翻币决定","โยนเหรียญ") :
                      order === "first" ? t("P1 first","P1 先攻","P1 ก่อน") :
                      order === "second" ? t("P1 second","P1 后攻","P1 หลัง") : t("Random","随机","สุ่ม")}
                  </button>)}
              </div>}
              <p className="hra-lobby-hint">{practice && opponent
                ? t("Play the bottom seat against a bot. Hands stay hidden from each other. Practice is unranked.", "你操作下方，陪练操作上方。双方手牌互不可见，练习不计入战绩。", "คุณเล่นฝั่งล่างกับบอต ทั้งสองฝ่ายไม่เห็นไพ่ในมืออีกฝ่าย เกมฝึกไม่นับผล")
                : practice
                ? t("Play both sides with both hands visible. Practice games stay out of your match history.", "你可以操作双方并查看两边的手牌。练习不计入对战记录。", "เล่นได้ทั้งสองฝ่ายและเห็นไพ่ทั้งสองมือ เกมฝึกจะไม่บันทึกในประวัติ")
                : mode === "ranked"
                  ? t("Play at a similar rating. Your display name will appear in the standings.", "优先匹配积分接近的对手。对战昵称将显示在赛季排行榜。", "จับคู่ตามคะแนนใกล้เคียง ชื่อในเกมจะแสดงบนตารางอันดับ")
                : mode === "friend" && hasRoomCode
                  ? t("Check your deck, then join.","确认卡组后加入房间。","ตรวจสอบเด็คแล้วเข้าห้อง")
                : mode === "friend"
                  ? t("Create a room and share the code, or enter a code to join a friend.", "创建房间邀请好友，或输入房间码加入。", "สร้างห้องแล้วส่งรหัสให้เพื่อน หรือใส่รหัสของเพื่อนเพื่อเข้าห้อง")
                  : t("Casual games do not affect your rating.","休闲对战不影响排位积分。","การเล่นทั่วไปไม่มีผลต่อคะแนนอันดับ")}</p>
              {mode==="lesson" && <label className="hra-lobby-hint">教学内容
                <select className="hra-lobby-field" value={exercise} onChange={e=>setExercise(e.target.value)}>
                  <option value="">入门陪练 · 自由引导</option>
                  {puzzles.map(p=><option key={p.id} value={p.id}>{puzzleProgress(user?.id??"local",p.id)?"✓ ":""}{p.label}</option>)}
                </select>
                <span className="block">{puzzles.find(p=>p.id===exercise)?.goal??"先攻，对战入门陪练。每一步都有操作引导。"}</span>
              </label>}
              {mode==="sandbox" && <label className="mt-4 flex min-h-11 cursor-pointer items-center gap-2 text-sm font-medium">
                <input type="checkbox" className="size-4 accent-red-700" checked={guided} onChange={event => setGuided(event.target.checked)} />
                {t("Guide me through each move", "开启新手操作引导", "แนะนำการเล่นทีละขั้น")}
              </label>}
              {mode === "friend" ? (
                <div className="hra-lobby-access">
                  <button disabled={!canEnter || waitingForConnection} onClick={createRoom} className={hasRoomCode ? "hra-lobby-alternate" : primary}>{t("Create room", "创建房间", "สร้างห้อง")}</button>
                  <div className="hra-lobby-join">
                    <input value={roomCode} maxLength={6} onChange={(event) => { setInvalidInvite(false); setRoomCode(event.target.value.toUpperCase()); }}
                      onPaste={event => {
                        const text = event.clipboardData.getData("text");
                        const code = pastedRoomCode(text, window.location.origin);
                        if (!code && text.length < 6) return;
                        event.preventDefault();
                        setInvalidInvite(!code);
                        setRoomCode(code ?? "");
                      }}
                      aria-label={t("Room code", "房间码", "รหัสห้อง")} placeholder={t("6-character code", "输入六位房间码", "ใส่รหัสห้อง 6 ตัว")}
                      className="hra-lobby-code" />
                    <button disabled={!canEnter || waitingForConnection || !hasRoomCode} onClick={joinRoom} className={hasRoomCode ? primary : "hra-lobby-alternate"}>{t("Join room", "加入房间", "เข้าห้อง")}</button>
                  </div>
                </div>
              ) : (
                <button disabled={practice ? !canEnterSandbox : !canEnter || waitingForConnection} onClick={practice ? enterSandbox : joinQueue} className={primary}>
                  {mode==="lesson" ? t("Start tutorial","开始教学","เริ่มบทเรียน") : practice ? t("Start practice", "开始练习", "เริ่มฝึก") : mode === "ranked" ? t("Find ranked match", "开始排位", "เริ่มจัดอันดับ") : t("Find a match", "进入休闲匹配", "ค้นหาคู่แข่ง")}
                </button>
              )}
              {mode === "friend" && (invalidInvite || (roomCode.length === 6 && !hasRoomCode)) &&
                <p role="alert" className="mt-2 text-sm text-red-700">{t("Check the invite link or enter a six-digit room code (0–9, A–F).", "请检查邀请链接，或输入六位房间码（0–9、A–F）。", "ตรวจสอบลิงก์เชิญหรือใส่รหัสห้อง 6 ตัว (0–9, A–F)")}</p>}
              </div>
            </section>
          )}
          {!practice && warning && <p role="status" className="text-sm text-red-700">{warning}</p>}
        </div>
      </div>
    </main>
  );
}
