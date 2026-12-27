import { DisconnectNotice, ResultTimes } from "../components/battle-v2/ThinkingTime";
import { battleError, battleLabel } from "../i18n/battle";
import { useLocale } from "../i18n/locale";
import { LanguagePicker } from "../i18n/LanguagePicker";
import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import type { Card, CardDatabase, Deck } from "@hero-rush/game-core";
import RematchControlsV2 from "../components/battle-v2/RematchControlsV2";
import BattleScreenV2 from "../components/battle-v2/BattleScreenV2";
import ResultHeading from "../components/battle-v2/ResultHeading";
import { MusicToggle, useMusicScene } from "../features/music/Music";
import { matchMusic } from "../features/music/score";
import { useBattleFeedback } from "../hooks/useBattleFeedback";
import { useOnlineBattleV2 } from "../hooks/useOnlineBattleV2";
import { loadOfficialBattleDecksV2, localBattleDecksV2, lobbyDeckOptions, type BattleDeckOptionV2 } from "../battle-v2/decksV2";
import type { SandboxLaunchStateV2 } from "../battle-v2/sandboxLaunchV2";
import { useAuth } from "../hooks/useAuth";

import RankedPanel from "../components/battle-v2/RankedPanel";
import RoomInvite from "../components/battle-v2/RoomInvite";
import { pastedRoomCode, roomCodeFromHash } from "../features/battle/presentation/roomInvite";

type LobbyMode = "ranked" | "casual" | "friend" | "sandbox";

export default function BattlePageV2({ db, savedDecks, cardMap }: { db: CardDatabase; savedDecks: Deck[]; cardMap: Map<string, Card> }) {
  const { t } = useLocale();
  const { user, session, isLoading: authLoading } = useAuth();
  const online = useOnlineBattleV2(db, session?.user.id);
  const { motion } = useBattleFeedback();
  useMusicScene(matchMusic(online.status, online.battle.view?.status === "finished"));
  const navigate = useNavigate();
  const [customPlayerName, setPlayerName] = useState<string | null>(null);
  const playerName = customPlayerName ?? user?.username ?? (authLoading ? "" : "Player 1");
  const [sandboxOpponentName, setSandboxOpponentName] = useState("Player 2");
  const [officialDecks, setOfficialDecks] = useState<BattleDeckOptionV2[]>([]);
  const [selectedDeckId, setSelectedDeckId] = useState("");
  const [sandboxOpponentDeckId, setSandboxOpponentDeckId] = useState("");
  const [opponent, setOpponent] = useState<SandboxLaunchStateV2["opponent"]>();
  const [guided, setGuided] = useState(false);
  const { hash } = useLocation();
  const [roomCode, setRoomCode] = useState("");
  const [invalidInvite, setInvalidInvite] = useState(false);
  const [mode, setMode] = useState<LobbyMode>("friend");
  useEffect(() => {
    if (!/^#room=/i.test(hash)) return;
    const code = roomCodeFromHash(hash);
    setMode("friend");
    setRoomCode(code ?? "");
    setInvalidInvite(!code);
    navigate("/battle", { replace: true });
  }, [hash, navigate]);
  const [deckError, setDeckError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void loadOfficialBattleDecksV2(db)
      .then((decks) => {
        if (cancelled) return;
        setOfficialDecks(decks);
        setSelectedDeckId((current) => current || decks[0]?.id || "");
        setSandboxOpponentDeckId((current) => current || decks[1]?.id || decks[0]?.id || "");
      })
      .catch((error) => { if (!cancelled) setDeckError(error instanceof Error ? error.message : "official"); });
    return () => { cancelled = true; };
  }, [db]);

  const mine = useMemo(() => localBattleDecksV2(db, cardMap, savedDecks), [db, cardMap, savedDecks]);
  const deckOptions = useMemo(() => lobbyDeckOptions(officialDecks, mine), [officialDecks, mine]);
  const selectedDeck = deckOptions.find((deck) => deck.id === selectedDeckId) ?? deckOptions[0] ?? null;
  const sandboxOpponentDeck = deckOptions.find((deck) => deck.id === sandboxOpponentDeckId) ?? deckOptions[1] ?? deckOptions[0] ?? null;
  const problems = {
    entry: t("Check card numbers and quantities", "检查卡号、种类与数量", "ตรวจสอบรหัส ประเภท และจำนวนการ์ด"),
    size: t("Requires 50 characters", "需要 50 张角色卡", "ต้องมีตัวละคร 50 ใบ"),
    colors: t("Maximum two colors", "最多两种颜色", "ใช้ได้ไม่เกิน 2 สี"),
    copies: t("Up to 3 per name", "同名最多 3 张", "ชื่อซ้ำได้ไม่เกิน 3 ใบ"),
    rush: t("Requires 9 Rush cards", "需要 9 张冲击卡", "ต้องมีการ์ดรัช 9 ใบ"),
  };
  const deckList = deckOptions.map((deck) => (
    <option key={deck.id} value={deck.id}>
      {deck.source === "mine" ? deck.name : battleLabel(deck.name, t)}
      {deck.source === "mine" ? t(" · Mine", " · 我的", " · ของฉัน") : t(" · Starter", " · 官方", " · เด็คเริ่มต้น")}
      {deck.problem && " · " + problems[deck.problem]}
    </option>
  ));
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
    && sandboxOpponentDeck.rushDeck.length === 9
    && playerName.trim()
    && (opponent || sandboxOpponentName.trim()));
  const surrender = () => { if (window.confirm(t("Concede and end this match?", "确定投降并结束本局对战吗？", "ยอมแพ้และจบเกมนี้หรือไม่"))) online.surrender(); };

  const rematch = online.status === "ended" && online.rematch ? (
    <RematchControlsV2 key={online.battle.matchId} status={online.rematch} decks={deckOptions}
      pending={online.submitting} error={warning || null} onReady={online.requestRematch} />
  ) : null;

  const times = online.status === "ended" && online.clock && online.battle.seat !== null
    ? <ResultTimes clock={online.clock} seat={online.battle.seat} /> : null;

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
        {notice && <div role="status" className="pointer-events-none absolute left-1/2 top-3 z-[70] -translate-x-1/2 rounded-lg bg-amber-100 px-4 py-2 text-xs font-medium text-amber-950 shadow">{notice}</div>}
        {online.battle.view.status !== "finished" && <button disabled={online.submitting} onClick={surrender} className="absolute right-2 top-2 z-[80] h-8 rounded-md bg-white px-3 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50">{t("Concede", "投降", "ยอมแพ้")}</button>}
        <BattleScreenV2 key={online.battle.matchId} clock={online.clock} resultActions={times || rematch ? <>{times}{rematch}</> : null} view={online.battle.view} db={db} events={online.battle.events} submitting={online.submitting} onSubmitMulligan={online.submitMulligan} onSubmitGameCommand={online.submitGameCommand} onReturnToLobby={online.returnToLobby} />
      </div>
    );
  }

  const joinQueue = () => { if (selectedDeck) online.joinQueue(selectedDeck.mainDeck, selectedDeck.rushDeck, playerName, mode === "ranked" ? "ranked" : "casual"); };
  const createRoom = () => { if (selectedDeck) online.createPrivateRoom(selectedDeck.mainDeck, selectedDeck.rushDeck, playerName); };
  const hasRoomCode = /^[A-F0-9]{6}$/.test(roomCode);
  const joinRoom = () => { if (selectedDeck && hasRoomCode) online.joinPrivateRoom(roomCode, selectedDeck.mainDeck, selectedDeck.rushDeck, playerName); };
  const enterSandbox = () => {
    if (!selectedDeck || !sandboxOpponentDeck || !canEnterSandbox) return;
    const state: SandboxLaunchStateV2 = {
      source: "battle-lobby",
      guided,
      opponent,
      seed: `hero-rush-sandbox-${Date.now()}`,
      players: [
        { name: playerName.trim(), deckName: selectedDeck.name, deck: selectedDeck.mainDeck, rushDeck: selectedDeck.rushDeck },
        { name: opponent ? t("Practice bot", "陪练", "บอตฝึกซ้อม") : sandboxOpponentName.trim(), deckName: sandboxOpponentDeck.name, deck: sandboxOpponentDeck.mainDeck, rushDeck: sandboxOpponentDeck.rushDeck },
      ],
    };
    navigate("/battle/sandbox", { state });
  };

  const inputStyle = "mt-2 h-11 w-full min-w-0 rounded-md border border-slate-200 bg-white px-3 text-sm font-medium text-slate-900 outline-none transition focus:border-red-500 focus:ring-2 focus:ring-red-100";
  const primary = "min-h-11 rounded-md bg-[#d83c30] px-6 py-2 text-sm font-semibold text-white transition hover:bg-[#bd3027] disabled:cursor-not-allowed disabled:opacity-45";
  const modes = [
    { key: "casual", label: t("Casual", "休闲匹配", "จับคู่") },
    { key: "ranked", label: t("Ranked", "排位", "จัดอันดับ") },
    { key: "friend", label: t("Friend room", "好友房", "ห้องเพื่อน") },
    { key: "sandbox", label: t("Practice", "自由练习", "ฝึกเล่น") },
  ] as const;
  const practice = mode === "sandbox";
  const deckProblems = (practice ? [selectedDeck, sandboxOpponentDeck] : [selectedDeck])
    .flatMap(deck => deck?.problem ? [deck.name + " · " + problems[deck.problem]] : []);
  const result = online.battle.result;
  if (online.status === "ended" && result) {
    const outcome = result.winner === null ? "neutral" : result.winner === online.battle.seat ? "win" : "loss";
    const reason = {
      surrender: t("Concession", "投降", "ยอมแพ้"),
      disconnect_timeout: t("Connection timed out", "断线超时", "หมดเวลาเชื่อมต่อ"),
      recovery_timeout: t("Resume timed out", "恢复超时", "หมดเวลากลับเข้าเกม"),
      game_rule: t("Game complete", "对局结束", "จบตามกฎ"),
    }[result.reason];
    return (
      <main data-arena-motion={motion ? "on" : "off"} data-result={outcome}
        className="flex h-full overflow-auto bg-slate-100 p-4 text-center text-slate-900">
        <section className="hra-result-sheet m-auto grid w-full max-w-md gap-4 overflow-hidden rounded-xl bg-white px-6 pb-6 shadow-lg sm:px-9 sm:pb-9">
          <ResultHeading outcome={outcome} standalone />
          <p role="status" className="text-sm text-slate-600">{reason}</p>
          {times}
          {rematch}
          <button type="button" onClick={online.returnToLobby} className={rematch ? "min-h-11 text-sm font-semibold text-slate-600 hover:underline" : primary}>{t("Back to lobby", "返回对战大厅", "กลับห้องต่อสู้")}</button>
        </section>
      </main>
    );
  }
  return (
    <main className="h-full overflow-y-auto bg-white text-slate-900 scrollbar-thin">
      <div className="mx-auto max-w-3xl px-5 py-7 sm:px-10 sm:py-12">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs font-extrabold tracking-wider text-[#d83c30]">HeroRushArena</p>
            <h1 className="mt-1 text-3xl font-bold tracking-tight">{t("Battle lobby", "对战大厅", "ห้องต่อสู้")}</h1>
          </div>
          <div className="flex items-center gap-2">
            <MusicToggle />
            <LanguagePicker />
            <Link to="/" className="text-sm font-medium text-slate-600 hover:text-red-700">{t("← Home", "← 返回主页", "← หน้าหลัก")}</Link>
          </div>
        </header>
        <nav className="mt-7 flex flex-wrap justify-between gap-x-2 border-b sm:justify-start border-slate-200 sm:gap-9" aria-label={t("Game mode", "对战模式", "โหมดการเล่น")}>
          {modes.map((item) => (
            <button key={item.key} aria-pressed={mode === item.key} disabled={online.status === "queuing" || online.submitting} onClick={() => setMode(item.key)}
              className={`-mb-px border-b-2 py-3 text-sm font-semibold transition ${mode === item.key ? "border-[#d83c30] text-[#c73327]" : "border-transparent text-slate-500 hover:text-slate-900"}`}>
              {item.label}
            </button>
          ))}
        </nav>

        {mode === "ranked" && <RankedPanel key={session?.user.id ?? "guest"} token={session?.access_token} />}
        {online.status === "queuing" ? (
          <section className="space-y-5 py-12 text-center">
            <p role="status" className="text-sm text-slate-600">{online.privateRoomCode
              ? t("Share this code with your friend to start.", "分享房间码，等待好友加入。", "ส่งรหัสนี้ให้เพื่อนเพื่อเริ่มเล่น")
              : t("Finding an opponent…", "正在寻找对手…", "กำลังค้นหาคู่แข่ง…")}</p>
            {online.privateRoomCode && <RoomInvite key={online.privateRoomCode} code={online.privateRoomCode} />}
            <button onClick={online.leaveQueue} className="px-5 py-2 text-sm font-semibold text-red-700 hover:underline">{t("Cancel", "取消等待", "ยกเลิก")}</button>
          </section>
        ) : (
          <section className="py-6">
            {practice && <div role="group" aria-label={t("Opponent", "练习对手", "คู่ฝึก")} className="mb-4 grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1">
              {([undefined, "easy", "standard"] as const).map(level =>
                <button key={level ?? "manual"} type="button" data-practice-level={level ?? "manual"}
                  aria-pressed={opponent === level} onClick={() => setOpponent(level)}
                  className="min-h-11 rounded-md px-1 text-sm font-semibold text-slate-600 aria-pressed:bg-white aria-pressed:text-red-700 aria-pressed:shadow-sm">
                  {level === "standard" ? t("Standard bot", "标准陪练", "บอตมาตรฐาน") :
                    level === "easy" ? t("Easy bot", "入门陪练", "บอตง่าย") : t("Both sides", "双手操作", "เล่นสองฝ่าย")}
                </button>)}
            </div>}
            <p className="text-sm leading-6 text-slate-600">{practice && opponent
              ? t("Play the bottom seat against a bot. Hands stay hidden from each other. Practice is unranked.", "你操作下方，陪练操作上方。双方手牌互不可见，练习不计入战绩。", "คุณเล่นฝั่งล่างกับบอต ทั้งสองฝ่ายไม่เห็นไพ่ในมืออีกฝ่าย เกมฝึกไม่นับผล")
              : practice
              ? t("Play both sides with both hands visible. Practice games stay out of your match history.", "你可以操作双方并查看两边的手牌。练习不计入对战记录。", "เล่นได้ทั้งสองฝ่ายและเห็นไพ่ทั้งสองมือ เกมฝึกจะไม่บันทึกในประวัติ")
              : mode === "ranked"
                ? t("Play at a similar rating. Your display name will appear in the standings.", "优先匹配积分接近的对手。对战昵称将显示在赛季排行榜。", "จับคู่ตามคะแนนใกล้เคียง ชื่อในเกมจะแสดงบนตารางอันดับ")
              : mode === "friend" && hasRoomCode
                ? t("Check your name and deck, then join the room.", "确认昵称和卡组后，点击加入房间。", "ตรวจสอบชื่อและเด็คแล้วกดเข้าห้อง")
              : mode === "friend"
                ? t("Create a room and share the code, or enter a friend’s code to join.", "创建房间并分享房间码，或输入好友的房间码加入对局。", "สร้างห้องแล้วส่งรหัสให้เพื่อน หรือใส่รหัสของเพื่อนเพื่อเข้าห้อง")
                : t("Play as a guest or sign in. Your rank won’t change.", "游客也可参与，不影响排位积分。", "เล่นได้โดยไม่ต้องลงชื่อเข้าใช้ ไม่มีผลต่อคะแนนอันดับ")}</p>
            <div className="mt-6 grid gap-x-5 gap-y-4 text-sm font-semibold text-slate-700 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
              <label className="min-w-0">{practice ? t("Player 1 name", "玩家 1 昵称", "ชื่อผู้เล่น 1") : t("Display name", "昵称", "ชื่อในเกม")}
                <input value={playerName} maxLength={24} onChange={(event) => setPlayerName(event.target.value)} className={inputStyle} />
              </label>
              <label className="min-w-0">{practice ? t("Player 1 deck", "玩家 1 卡组", "เด็คผู้เล่น 1") : t("Your deck", "本局卡组", "เด็คของคุณ")}
                <select value={selectedDeck?.id ?? ""} onChange={(event) => setSelectedDeckId(event.target.value)} className={inputStyle}>{deckList}</select>
              </label>
              {practice && <div className="contents" data-ui-contract="hero-rush-v2-lobby-sandbox-setup">
                {!opponent && <label className="min-w-0">{t("Player 2 name", "玩家 2 昵称", "ชื่อผู้เล่น 2")}
                  <input value={sandboxOpponentName} maxLength={24} onChange={(event) => setSandboxOpponentName(event.target.value)} className={inputStyle} />
                </label>}
                <label className="min-w-0">{opponent ? t("Bot deck", "陪练卡组", "เด็คบอต") : t("Player 2 deck", "玩家 2 卡组", "เด็คผู้เล่น 2")}
                  <select value={sandboxOpponentDeck?.id ?? ""} onChange={(event) => setSandboxOpponentDeckId(event.target.value)} className={inputStyle}>{deckList}</select>
                </label>
              </div>}
            </div>
            <div className="mt-3 flex flex-wrap items-center justify-end gap-x-4 gap-y-2 text-xs text-slate-500">
              {deckProblems.length > 0
                ? <span role="alert" className="text-red-700">{deckProblems.join(" / ")}</span>
                : <span>{practice ? t("50 main + 9 Rush per deck", "每副卡组含 50 张主卡和 9 张冲击卡", "เด็คละ 50 การ์ดหลักและ 9 การ์ดรัช") : deckSize}</span>}
              <Link to="/builder" className="font-semibold text-slate-700 underline">{t("Deck builder", "组卡器", "จัดเด็ค")}</Link>
              <Link to="/plaza" className="font-semibold text-slate-700 underline decoration-slate-300 underline-offset-4 hover:text-red-700">{t("Manage decks", "管理卡组", "จัดการเด็ค")}</Link>
            </div>

            {practice && <label className="mt-4 flex min-h-11 cursor-pointer items-center gap-2 text-sm font-medium">
              <input type="checkbox" className="size-4 accent-red-700" checked={guided} onChange={event => setGuided(event.target.checked)} />
              {t("Guide me through each move", "开启新手操作引导", "แนะนำการเล่นทีละขั้น")}
            </label>}
            {mode === "friend" ? (
              <div className="mt-8 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <button disabled={!canEnter || waitingForConnection} onClick={createRoom} className={primary}>{t("Create room", "创建房间", "สร้างห้อง")}</button>
                <div className="flex min-w-0 items-center gap-3">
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
                    className="h-11 min-w-0 flex-1 rounded-md border border-slate-200 px-3 font-mono text-sm uppercase tracking-widest outline-none placeholder:font-sans placeholder:normal-case placeholder:tracking-normal focus:border-red-500 focus:ring-2 focus:ring-red-100 sm:w-44" />
                  <button disabled={!canEnter || waitingForConnection || !hasRoomCode} onClick={joinRoom} className="h-11 shrink-0 rounded-md bg-slate-100 px-5 text-sm font-semibold hover:bg-slate-200 disabled:opacity-50">{t("Join room", "加入房间", "เข้าห้อง")}</button>
                </div>
              </div>
            ) : (
              <button disabled={practice ? !canEnterSandbox : !canEnter || waitingForConnection || (mode === "ranked" && (!session || !playerName.trim()))} onClick={practice ? enterSandbox : joinQueue} className={`${primary} mt-8 w-full sm:w-auto sm:min-w-48`}>
                {practice ? t("Start practice", "开始练习", "เริ่มฝึก") : mode === "ranked" ? t("Find ranked match", "开始排位", "เริ่มจัดอันดับ") : t("Find a match", "进入休闲匹配", "ค้นหาคู่แข่ง")}
              </button>
            )}
            {mode === "friend" && (invalidInvite || (roomCode.length === 6 && !hasRoomCode)) &&
              <p role="alert" className="mt-2 text-sm text-red-700">{t("Check the invite link or enter a six-digit room code (0–9, A–F).", "请检查邀请链接，或输入六位房间码（0–9、A–F）。", "ตรวจสอบลิงก์เชิญหรือใส่รหัสห้อง 6 ตัว (0–9, A–F)")}</p>}
          </section>
        )}
        {deckError && <p role="alert" className="text-sm text-red-700">{t("Starter decks didn’t load. Refresh to try again.", "预组加载失败，请刷新页面重试。", "โหลดเด็คเริ่มต้นไม่ได้ โปรดรีเฟรชหน้าแล้วลองอีกครั้ง")}</p>}
        {!practice && warning && <p role="status" className="text-sm text-red-700">{warning}</p>}
      </div>
    </main>
  );
}
