import { useLocale } from "../i18n/locale";
import { battleError } from "../i18n/battle";
import { useEffect, useState, useMemo } from "react";
import { useNavigate, useParams } from "react-router-dom";
import BattleScreenV2 from "../components/battle-v2/BattleScreenV2";
import { useCardCatalog } from "../features/cards/CardCatalogProvider";
import { spectatorBoard } from "../features/battle/presentation/spectatorBoard";
import type { ObserverBattleViewV2 } from "@hero-rush/game-core";
import { PROTOCOL_VERSION_V2, ServerMessageV2Schema } from "@hero-rush/protocol";
import { useAuth } from "../hooks/useAuth";
import { matchMusic } from "../features/music/score";
import { useMusicScene } from "../features/music/Music";
import { createBattleV2Socket } from "../transport/websocket/battleV2WebSocket";

export default function ObservePage() {
  const { matchId = "" } = useParams();
  const { session } = useAuth();
  return <Observation key={JSON.stringify([matchId,session?.user.id])} matchId={matchId} />;
}

function Observation({matchId}:{matchId:string}) {
  const { t } = useLocale();
  const navigate = useNavigate();
  const { session } = useAuth();
  const [state, setState] = useState<ObserverBattleViewV2 | null>(null);
  const [viewpoint, setViewpoint] = useState<"public" | "referee" | null>(null);
  const [events, setEvents] = useState<Array<Record<string, unknown>>>([]);
  const { db } = useCardCatalog();
  const [faces,setFaces]=useState<(string|null)[]>();
  const [viewers, setViewers] = useState<string[]>([]);
  const board = useMemo(()=>state && spectatorBoard(state),[state]);
  const [ended, setEnded] = useState(false);
  useMusicScene(matchMusic("inGame", ended || state?.status === "finished", state));
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setState(null);
    setViewers([]);
    setViewpoint(null);
    setError(null);
    setEvents([]);
    setEnded(false);
    if (!session || !matchId) return;
    let active = true;
    let finished = false;
    let resolved = "";
    const socket = createBattleV2Socket();
    const requestId = crypto.randomUUID();
    socket.addEventListener("open", () => {
      if (active) socket.send(JSON.stringify({ type: "HELLO_V2", protocolVersion: PROTOCOL_VERSION_V2, accessToken: session.access_token }));
    });
    socket.addEventListener("message", (raw) => {
      if (!active || finished) return;
      const message = ServerMessageV2Schema.parse(JSON.parse(String(raw.data)));
      if (message.type === "READY_V2") socket.send(JSON.stringify({ type: "OBSERVE_MATCH_V2", protocolVersion: PROTOCOL_VERSION_V2, requestId, matchId }));
      if (message.type === "OBSERVE_OK_V2" && message.requestId === requestId && !resolved) resolved = message.matchId;
      if ("matchId" in message && message.matchId !== resolved) return;
      if (message.type === "SPECTATORS_V2") {setViewers(message.names);setFaces(message.avatars);}
      if (message.type === "OBSERVE_OK_V2" || message.type === "OBSERVED_STATE_UPDATED_V2") {
        const view = message.state as ObserverBattleViewV2;
        if (view.matchId !== resolved || view.viewer !== message.viewpoint) return;
        setState(view);
        setViewpoint(message.viewpoint);
        if (message.type === "OBSERVED_STATE_UPDATED_V2") setEvents(current=>[...current,...message.events as Array<Record<string,unknown>>].slice(-80));
      }
      if (message.type === "MATCH_ENDED_V2") {
        finished = true;
        setEnded(true);
        setViewers([]);
        setState(old=>old && {...old,status:"finished", winner:message.winner, flow:{kind:"FINISHED"}});
      }
      if (message.type === "ERROR_V2") setError(`${message.code}：${message.message}`);
    });
    const lost = () => { if (active && !finished) setError("CONNECTION_FAILED"); };
    socket.addEventListener("error", lost);
    socket.addEventListener("close", lost);
    return () => {
      active = false;
      if (resolved && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: "OBSERVE_LEAVE_V2", protocolVersion: PROTOCOL_VERSION_V2, requestId: crypto.randomUUID(), matchId:resolved }));
      socket.close();
    };
  }, [matchId, session]);

  const leave=()=>navigate("/battle#watch");
  if(error || !board || !db) return <section className="grid h-full place-content-center justify-items-center gap-5">
    {error ? <p role="alert">{error==="CONNECTION_FAILED" ? t("Connection lost","观战连接已断开","ขาดการเชื่อมต่อ") : battleError(error,t)}</p>
      : <p role="status">{t("Connecting…","正在连接对局…","กำลังเชื่อมต่อ…")}</p>}
    {error && <button onClick={()=>navigate(0)}>{t("Retry","重试","ลองอีกครั้ง")}</button>}
    <button className="min-h-11 underline" onClick={leave}>{t("Back to lobby","返回对战","กลับห้องต่อสู้")}</button>
  </section>;
  return <section className="h-full" aria-label={viewpoint==="referee" ? t("Referee","裁判视角","กรรมการ") : t("Public board","公开场面","สนามที่เปิดเผย")}>
    <BattleScreenV2 watching spectators={viewers} spectatorAvatars={faces} view={board} db={db} events={events}
      onReturnToLobby={leave} submitting onSubmitMulligan={ignore} onSubmitGameCommand={ignore}/>
  </section>;
}

// No player command transport is attached to an observer.
function ignore() {}
