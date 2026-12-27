import "../design/workspace.css";
import { useLocale } from "../i18n/locale";
import { battleError, battleLabel } from "../i18n/battle";
import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import PublicBoardV2 from "../components/battle-v2/PublicBoardV2";
import type { ObserverBattleViewV2 } from "@hero-rush/game-core";
import { PROTOCOL_VERSION_V2, publicBoardV2, type ServerMessageV2 } from "@hero-rush/protocol";
import { useAuth } from "../hooks/useAuth";
import { matchMusic } from "../features/music/score";
import { useMusicScene } from "../features/music/Music";
import { createBattleV2Socket } from "../transport/websocket/battleV2WebSocket";

export default function ObservePage() {
  const { t } = useLocale();
  const { matchId = "" } = useParams();
  const navigate = useNavigate();
  const { session } = useAuth();
  const [state, setState] = useState<ObserverBattleViewV2 | null>(null);
  const [viewpoint, setViewpoint] = useState<"public" | "referee" | null>(null);
  const [events, setEvents] = useState<Array<Record<string, unknown>>>([]);
  const [ended, setEnded] = useState(false);
  useMusicScene(matchMusic("inGame", ended || state?.status === "finished", state));
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setState(null);
    setViewpoint(null);
    setError(null);
    setEvents([]);
    setEnded(false);
    if (!session || !matchId) return;
    let active = true;
    let finished = false;
    const socket = createBattleV2Socket();
    const requestId = crypto.randomUUID();
    socket.addEventListener("open", () => {
      if (active) socket.send(JSON.stringify({ type: "HELLO_V2", protocolVersion: PROTOCOL_VERSION_V2, accessToken: session.access_token }));
    });
    socket.addEventListener("message", (raw) => {
      if (!active || finished) return;
      const message = JSON.parse(String(raw.data)) as ServerMessageV2;
      if (message.type === "READY_V2") socket.send(JSON.stringify({ type: "OBSERVE_MATCH_V2", protocolVersion: PROTOCOL_VERSION_V2, requestId, matchId }));
      if ("matchId" in message && message.matchId !== matchId) return;
      if (message.type === "OBSERVE_OK_V2" || message.type === "OBSERVED_STATE_UPDATED_V2") {
        const view = message.state as ObserverBattleViewV2;
        if (view.matchId !== matchId || view.viewer !== message.viewpoint) return;
        setState(view);
        setViewpoint(message.viewpoint);
        if (message.type === "OBSERVED_STATE_UPDATED_V2") setEvents(message.events as Array<Record<string, unknown>>);
      }
      if (message.type === "MATCH_ENDED_V2") {
        finished = true;
        setEnded(true);
      }
      if (message.type === "ERROR_V2") setError(`${message.code}：${message.message}`);
    });
    const lost = () => { if (active && !finished) setError("CONNECTION_FAILED"); };
    socket.addEventListener("error", lost);
    socket.addEventListener("close", lost);
    return () => {
      active = false;
      if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: "OBSERVE_LEAVE_V2", protocolVersion: PROTOCOL_VERSION_V2, requestId: crypto.randomUUID(), matchId }));
      socket.close();
    };
  }, [matchId, session]);

  return <div className="h-full overflow-y-auto bg-slate-950 p-4 text-white md:p-6">
    <div className="mx-auto max-w-6xl">
      <div className="flex items-center justify-between"><div><h1 className="text-xl font-bold">{t("Watch live", "实时观战", "ชมสด")}</h1><p className="mt-1 text-xs text-white/50">{viewpoint === "public" ? t("Spectator", "公开观战", "ผู้ชม") : viewpoint === "referee" ? t("Referee", "裁判视角", "กรรมการ") : t("Checking access…", "正在验证权限", "กำลังตรวจสอบสิทธิ์…")}</p></div><button onClick={() => navigate("/battle")} className="rounded border border-white/20 px-3 py-1.5 text-xs">{t("Back to lobby", "返回对战", "กลับห้องต่อสู้")}</button></div>
      {error && <p role="alert" className="mt-4 rounded bg-red-950/70 p-3 text-sm text-red-200">{error === "CONNECTION_FAILED" ? t("Cannot connect to spectator service", "无法连接观战服务", "เชื่อมต่อบริการรับชมไม่ได้") : battleError(error, t)}</p>}
      {!state && !error && <div className="grid min-h-[28rem] place-items-center text-[var(--muted)]">{t("Connecting to match…", "正在连接对局…", "กำลังเชื่อมต่อกับเกม…")}</div>}
      {state?.matchId === matchId && <>
        <p role="status" className="mt-4 text-sm text-[var(--muted)]">
          {ended ? t("Match over", "对局结束", "จบเกม") : battleLabel(state.flow.kind, t)}
        </p>
        <PublicBoardV2 board={publicBoardV2(state)} names={state.players.map(player => player.name)} />
        <section className="mt-4 rounded-xl border border-white/10 bg-white/5 p-4"><h2 className="text-sm font-semibold">{t("Latest events", "最近操作", "เหตุการณ์ล่าสุด")}</h2><div className="mt-2 space-y-1 text-xs text-white/60">{events.length === 0 ? t("Waiting for a move", "等待下一步操作", "กำลังรอการเล่นถัดไป") : events.map((event, index) => <div key={index}>{battleLabel(String(event.type ?? "EVENT"), t)}</div>)}</div></section>
      </>}
    </div>
  </div>;
}
