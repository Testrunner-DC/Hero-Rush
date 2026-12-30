import { PROTOCOL_VERSION_V2, type RoomStateV2, type RoomActionV2, type ThinkingClockV2, type ClientMessageV2, type GameCommandV2Message, type ServerMessageV2 } from "@hero-rush/protocol";
import { buildGameCommandV2, buildMulliganCommandV2, initialOnlineBattleStateV2, parseServerMessageV2, reduceOnlineBattleMessageV2, type OnlineBattleStateV2 } from "./onlineBattleV2State";

const waitingKey = "hero-rush:waiting-room";
const activeMatchKey = "hero-rush:v2:active-match";
const identityKey = "hero-rush:v2:resume-token";
const protocolVersion = PROTOCOL_VERSION_V2;
const id = () => crypto.randomUUID();

export type SessionClock = ThinkingClockV2 & { receivedAt: number };
function captureClock(clock?: ThinkingClockV2): SessionClock | null {
  return clock ? { ...clock, receivedAt: performance.now() } : null;
}

export interface OnlineSessionStateV2 {
  clock: SessionClock | null;
  reconnectDeadline: number | null;
  status: "connecting" | "connected" | "queuing" | "inGame" | "reconnecting" | "ended" | "replaced" | "error";
  battle: OnlineBattleStateV2;
  spectators: string[];
  spectatorAvatars?: (string|null)[];
  opponentConnected: boolean;
  room: RoomStateV2 | null;
  eventId?: string;
  queueMode: "casual" | "ranked" | null;
  tables: Extract<ServerMessageV2,{ type:"LIVE_TABLES_V2" }> | null;
  submitting: boolean;
  rematch: Extract<ServerMessageV2, { type: "REMATCH_STATUS_V2" }>["status"] | null;
}

export const initialSessionV2: OnlineSessionStateV2 = {
  clock: null, reconnectDeadline: null, status: "connecting", rematch: null, battle: initialOnlineBattleStateV2, spectators:[], opponentConnected: true, room:null, tables:null, queueMode:null, eventId:undefined, submitting: false,
};

type LobbyRequest = Extract<ClientMessageV2, { type: "TOURNAMENT_ENTER_V2" | "QUEUE_JOIN_V2" | "PRIVATE_ROOM_JOIN_V2" | "PRIVATE_ROOM_CREATE_V2" }>;
type Socket = Pick<WebSocket, "readyState" | "onopen" | "onclose" | "onmessage" | "send" | "close">;

function read(key: string) {
  try { return sessionStorage.getItem(key) ?? undefined; } catch { return undefined; }
}

function save(key: string, value?: string) {
  try {
    if (value) sessionStorage.setItem(key, value);
    else sessionStorage.removeItem(key);
  } catch { /* In private mode, keep recovery data in this session only. */ }
}

// One owner per mounted lobby. Callbacks from a previous socket cannot write
// storage, publish a stale view or create a second retry timer.
export function startOnlineSessionV2(
  publish: (state: OnlineSessionStateV2) => void,
  openSocket: () => Socket,
  getAccessToken: () => Promise<string | undefined>,
) {
  let current = initialSessionV2;
  let socket: Socket | null = null;
  let stopped = false;
  let attempt = 0;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let resumeToken = read(identityKey);
  let activeMatch = read(activeMatchKey);
  let waiting = read(waitingKey);
  let retryQueue: Extract<LobbyRequest,{type:"QUEUE_JOIN_V2"}> | undefined;
  let listRequest: string | undefined;
  let restoringRoom = false;
  function rememberRoom(code?:string) {
    waiting = code;
    save(waitingKey,code);
  }
  let resumeRequest: string | undefined;
  let lobbyRequest: string | undefined;
  let commandRequest: string | undefined;
  let ready = false;
  let rematchRequest: string | undefined;
  let leavingResult = false;

  function update(patch: Partial<OnlineSessionStateV2>) {
    current = { ...current, ...patch };
    if (!stopped) publish(current);
  }

  function disconnect() {
    clearTimeout(retry);
    clearTimeout(timeout);
    ready = false;
    listRequest = undefined;
    rematchRequest = undefined;
    resumeRequest = lobbyRequest = commandRequest = undefined;
    const previous = socket;
    socket = null;
    previous?.close();
  }

  function finish(battle: OnlineBattleStateV2, clock = current.clock) {
    clearTimeout(timeout);
    activeMatch = commandRequest = resumeRequest = undefined;
    save(activeMatchKey);
    update({ ...initialSessionV2, status: "ended", eventId:current.eventId, battle, clock: clock && { ...clock, running: null } });
  }

  function rejectInvalidSession() {
    disconnect();
    update({ ...initialSessionV2, status: "error", battle: {
      ...initialOnlineBattleStateV2, lastError: { code: "INVALID_VIEW", message: "INVALID_VIEW" },
    } });
  }

  function reconnect() {
    disconnect();
    if (stopped) return;
    if (current.status === "ended") {
      if (leavingResult) return backToLobby();
      if (current.rematch) update({ rematch: "closed", submitting: false });
      return;
    }
    // The final projection arrives before MATCH_ENDED_V2. It is already
    // authoritative and the room may be gone by the time a retry succeeds.
    if (current.battle.view?.status === "finished") return finish(current.battle);
    update({ status: "reconnecting", eventId:activeMatch?current.eventId:undefined, submitting: false, room:null, tables:null, queueMode:null });
    retry = setTimeout(connect, Math.min(1000 * 2 ** Math.min(attempt++, 4), 15_000));
  }

  function waitForReply() {
    clearTimeout(timeout);
    timeout = setTimeout(reconnect, 15_000);
  }

  function send(message: ClientMessageV2) {
    if (socket?.readyState !== WebSocket.OPEN) return false;
    socket.send(JSON.stringify(message));
    return true;
  }

  function resume() {
    if (!activeMatch || resumeRequest) return;
    resumeRequest = id();
    waitForReply();
    send({ type: "RESUME_MATCH_V2", protocolVersion, requestId: resumeRequest, matchId: activeMatch, lastRevision: current.battle.view?.revision ?? 0 });
  }

  function replaced() {
    disconnect();
    save(activeMatchKey);
    rememberRoom();
    update({ ...initialSessionV2, status: "replaced" });
  }

  function receive(message: ServerMessageV2) {
    if (message.type === "READY_V2") {
      if (ready) return;
      ready = true;
      resumeToken = message.resumeToken;
      save(identityKey, resumeToken);
      if (activeMatch) return resume();
      if (waiting) {
        restoringRoom = true;
        lobbyRequest = id();
        send({type:"PRIVATE_ROOM_ACTION_V2",protocolVersion,requestId:lobbyRequest,roomCode:waiting,epoch:0,action:{kind:"resume"}});
        return;
      }
      clearTimeout(timeout);
      attempt = 0;
      update({ status: "connected", submitting:!!retryQueue, battle: initialOnlineBattleStateV2 });
      if (retryQueue) enter({...retryQueue,requestId:id()});
      return;
    }
    if (message.type === "LIVE_TABLES_V2") {
      if (listRequest === message.requestId) { listRequest=undefined; update({tables:message}); }
      return;
    }
    if (message.type === "ERROR_V2" && message.matchId && message.matchId !== activeMatch) return;
    if (message.type === "ERROR_V2" && current.status === "ended") {
      if (!rematchRequest || (message.requestId && message.requestId !== rematchRequest)) return;
      clearTimeout(timeout);
      rematchRequest = undefined;
      if (leavingResult) return backToLobby();
      update({
        submitting: false,
        rematch: message.code === "INVALID_DECK" ? current.rematch : "closed",
        battle: reduceOnlineBattleMessageV2(current.battle, message),
      });
      return;
    }
    if (message.type === "ERROR_V2") {
      if (message.requestId && ![resumeRequest, lobbyRequest, commandRequest].includes(message.requestId)) return;
      retryQueue=undefined;
      if (restoringRoom) { restoringRoom=false; rememberRoom(); }
      if (message.code === "STALE_CONNECTION") return replaced();
      if (message.code === "RESUME_DENIED") {
        if (message.requestId!==resumeRequest && !(current.eventId && message.requestId===lobbyRequest)) return;
        activeMatch = undefined;
        save(activeMatchKey);
      } else if (!ready || resumeRequest) {
        return reconnect();
      }
      clearTimeout(timeout);
      resumeRequest = lobbyRequest = commandRequest = undefined;
      update({
        eventId:activeMatch?current.eventId:undefined,
        queueMode:null,
        status: activeMatch ? "inGame" : current.room ? "queuing" : "connected",
        clock: activeMatch ? captureClock(message.clock) ?? current.clock : null,
        battle: reduceOnlineBattleMessageV2(current.battle, message),
        submitting: false,
      });
      return;
    }
    if (!ready) return;
    if (message.type === "REMATCH_STATUS_V2") {
      if (current.status !== "ended" || message.matchId !== current.battle.matchId || current.rematch === "closed") return;
      if (message.status === "closed") {
        clearTimeout(timeout);
        rematchRequest = undefined;
        if (leavingResult) return backToLobby();
      } else if (message.status === "waiting" && !leavingResult) {
        clearTimeout(timeout);
      }
      update({ rematch: message.status, submitting: leavingResult || (!!rematchRequest && message.status === "invited") });
      return;
    }
    if (message.type === "PRIVATE_ROOM_STATE_V2") {
      if (activeMatch || (!current.room && (!lobbyRequest || message.requestId !== lobbyRequest))) return;
      if (message.requestId && message.requestId !== lobbyRequest) return;
      const { room,reason } = message;
      if (message.requestId || !room) {
        clearTimeout(timeout);
        lobbyRequest=undefined;
        restoringRoom=false;
      }
      attempt=0;
      rememberRoom(room?.roomCode);
      update({room,status:room?"queuing":"connected", submitting:!!lobbyRequest, queueMode:null,
        battle:reason && reason !== "left" ? {...initialOnlineBattleStateV2,lastError:{code:reason==="removed"?"ROOM_REMOVED":"ROOM_CLOSED",message:reason}} : initialOnlineBattleStateV2});
      return;
    }
    if (message.type === "TOURNAMENT_WAITING_V2") {
      if (!current.eventId || message.requestId!==lobbyRequest) return;
      clearTimeout(timeout);
      lobbyRequest=undefined;
      update({status:"queuing",submitting:false});
      return;
    }
    if (message.type === "QUEUE_STATUS_V2") {
      if (!lobbyRequest || message.requestId !== lobbyRequest) return;
      clearTimeout(timeout);
      lobbyRequest = undefined;
      update({ status:"queuing", submitting:false, queueMode:message.mode });
      return;
    }
    if (message.type === "MATCH_FOUND_V2" || message.type === "RESUME_OK_V2") {
      if (message.type === "RESUME_OK_V2") {
        const tableResume=current.eventId && current.eventId===message.eventId && message.requestId===lobbyRequest;
        if (!tableResume && (message.requestId !== resumeRequest || message.matchId !== activeMatch)) return;
      } else if (message.previousMatchId) {
        if (current.status !== "ended" || !rematchRequest || current.battle.matchId !== message.previousMatchId || message.matchId === message.previousMatchId) return;
      } else if (activeMatch || current.status === "ended") return;
      rematchRequest = undefined;
      leavingResult = false;
      const battle = reduceOnlineBattleMessageV2(current.battle, message);
      if (battle === current.battle) return reconnect();
      if (battle.lastError) return rejectInvalidSession();
      clearTimeout(timeout);
      attempt = 0;
      resumeRequest = lobbyRequest = commandRequest = undefined;
      retryQueue=undefined;
      rememberRoom();
      activeMatch = message.matchId;
      save(activeMatchKey, activeMatch);
      update({ ...initialSessionV2, eventId:message.eventId, battle, clock: captureClock(message.clock), status: "inGame" });
      return;
    }
    if (!activeMatch || !("matchId" in message) || message.matchId !== activeMatch) return;
    if (message.type === "SPECTATORS_V2") {
      if (!resumeRequest && current.status==="inGame") update({spectators:message.names,spectatorAvatars:message.avatars});
      return;
    }
    if (message.type === "OPPONENT_CONNECTION_V2") {
      update({
        opponentConnected: message.connected,
        clock: captureClock(message.clock) ?? current.clock,
        reconnectDeadline: !message.connected && message.graceRemainingMs != null
          ? performance.now() + message.graceRemainingMs : null,
      });
      return;
    }
    if (message.type === "MATCH_ENDED_V2") {
      return finish(reduceOnlineBattleMessageV2(current.battle, message), captureClock(message.clock) ?? current.clock);
    }
    if (resumeRequest || (message.type !== "COMMAND_REJECTED_V2" && message.type !== "COMMAND_ACCEPTED_V2" && message.type !== "STATE_UPDATED_V2")) return;
    if (message.type === "COMMAND_REJECTED_V2" && message.requestId !== commandRequest) return;
    const battle = reduceOnlineBattleMessageV2(current.battle, message);
    if (battle === current.battle) return;
    if (battle.lastError?.code === "INVALID_VIEW") return rejectInvalidSession();
    clearTimeout(timeout);
    commandRequest = undefined;
    if (battle.view?.revision !== battle.revision || battle.view?.stateHash !== battle.stateHash) {
      update({ status: "reconnecting", battle, submitting: false });
      return resume();
    }
    update({ battle, clock: captureClock(message.clock) ?? current.clock, submitting: false });
  }

  function connect() {
    if (stopped) return;
    let ws: Socket;
    try { ws = openSocket(); } catch { return reconnect(); }
    socket = ws;
    waitForReply();
    ws.onopen = async () => {
      if (socket !== ws) return;
      try {
        const accessToken = await getAccessToken();
        if (socket === ws) send({ type: "HELLO_V2", protocolVersion, accessToken,
          resumeToken: accessToken ? undefined : resumeToken });
      } catch { if (socket === ws) reconnect(); }
    };
    ws.onmessage = event => {
      if (socket !== ws) return;
      let message: ServerMessageV2;
      try { message = parseServerMessageV2(JSON.parse(event.data)); }
      catch { return rejectInvalidSession(); }
      receive(message);
    };
    ws.onclose = event => {
      if (socket !== ws) return;
      if (event.code === 4001) replaced();
      else reconnect();
    };
  }

  function enter(request: LobbyRequest) {
    if (current.status !== "connected" || lobbyRequest || !send(request)) return;
    retryQueue = request.type === "QUEUE_JOIN_V2" ? request : undefined;
    lobbyRequest = request.requestId;
    waitForReply();
    update({ eventId:request.type==="TOURNAMENT_ENTER_V2"?request.eventId:undefined, submitting: true, battle: initialOnlineBattleStateV2 });
  }

  function submit(board: OnlineBattleStateV2["view"], command: GameCommandV2Message | "surrender") {
    if (current.status !== "inGame" || !activeMatch || commandRequest || !board || board !== current.battle.view || board.status === "finished") return;
    const requestId = id();
    try {
      const ids = { requestId, commandId: id() };
      const sent = command === "surrender"
        ? send({ type: "SURRENDER_V2", protocolVersion, requestId, matchId: activeMatch })
        : send({ type: "GAME_COMMAND_V2", ...(command.type === "SUBMIT_MULLIGAN"
          ? buildMulliganCommandV2(current.battle, command.cardIds, ids)
          : buildGameCommandV2(current.battle, command, ids)) });
      if (!sent) return;
      commandRequest = requestId;
      waitForReply();
      update({ submitting: true });
    } catch (error) {
      update({ battle: { ...current.battle, lastError: { code: "CLIENT_VALIDATION", message: error instanceof Error ? error.message : "" } } });
    }
  }

  function backToLobby() {
    clearTimeout(timeout);
    rematchRequest = undefined;
    leavingResult = false;
    const connected = ready && socket?.readyState === WebSocket.OPEN;
    update({ ...initialSessionV2, status: connected ? "connected" : "connecting" });
    if (!connected) connect();
  }

  connect();
  return {
    feedbackToken: () => resumeToken,
    submit,
    enterTournament: (eventId:string, tableNo:number) =>
      enter({type:"TOURNAMENT_ENTER_V2",protocolVersion,requestId:id(),eventId,tableNo}),
    leaveTournament(eventId:string) {
      if(activeMatch || current.eventId!==eventId || (!lobbyRequest && current.status!=="queuing"))return;
      if(!send({type:"QUEUE_LEAVE_V2",protocolVersion,requestId:id()}))return reconnect();
      clearTimeout(timeout);
      lobbyRequest=undefined;
      update({status:"connected",submitting:false,eventId:undefined});
    },
    joinQueue: (deck: string[], rushDeck: string[], mode: "ranked" | "casual" = "casual",wardrobeKey?:string,deckArt?:string[]) =>
      enter({ type: "QUEUE_JOIN_V2", protocolVersion, requestId: id(), mode, deckSelection: { deck, rushDeck,wardrobeKey,deckArt } }),
    createPrivateRoom: (deck: string[], rushDeck: string[],wardrobeKey?:string,deckArt?:string[]) =>
      enter({ type: "PRIVATE_ROOM_CREATE_V2", protocolVersion, requestId: id(), deckSelection: { deck, rushDeck,wardrobeKey,deckArt } }),
    joinPrivateRoom: (roomCode: string, deck: string[], rushDeck: string[],wardrobeKey?:string,deckArt?:string[]) =>
      enter({ type: "PRIVATE_ROOM_JOIN_V2", protocolVersion, requestId: id(), roomCode: roomCode.trim().toUpperCase(), deckSelection: { deck, rushDeck,wardrobeKey,deckArt } }),
    roomAction(action:RoomActionV2) {
      if (!current.room || lobbyRequest || !ready) return;
      const {roomCode,epoch}=current.room;
      lobbyRequest=id();
      if (!send({type:"PRIVATE_ROOM_ACTION_V2",protocolVersion,requestId:lobbyRequest,roomCode,epoch,action})) return reconnect();
      waitForReply();
      update({submitting:true});
    },
    listTables(offset:number) {
      if (!ready || current.status !== "connected") return;
      listRequest=id();
      send({type:"LIVE_TABLES_REQUEST_V2",protocolVersion,requestId:listRequest,offset});
    },
    leaveQueue() {
      if (current.status === "queuing" && send({ type: "QUEUE_LEAVE_V2", protocolVersion, requestId: id() })) {
        clearTimeout(timeout);
        lobbyRequest=undefined;
        retryQueue=undefined;
        rememberRoom();
        update({ status:"connected", submitting:false, room:null, queueMode:null });
      }
    },
    requestRematch(matchId: string | null, deckSelection?: { deck: string[]; rushDeck: string[] }) {
      if (!matchId || current.battle.matchId !== matchId || current.status !== "ended" || rematchRequest || leavingResult
        || (current.rematch !== "available" && current.rematch !== "invited")) return;
      const requestId = id();
      if (!send({ type: "REMATCH_V2", protocolVersion, matchId, requestId, action: "ready", deckSelection })) return reconnect();
      rematchRequest = requestId;
      waitForReply();
      update({ submitting: true, battle: { ...current.battle, lastError: null } });
    },
    returnToLobby() {
      if (current.status !== "ended" && current.status !== "replaced") return;
      const matchId = current.battle.matchId;
      if (leavingResult) return;
      if (matchId && current.rematch && current.rematch !== "closed") {
        const requestId = id();
        if (send({ type: "REMATCH_V2", protocolVersion, requestId, matchId, action: "leave" }) && rematchRequest) {
          // The other player may have accepted already. Wait for the server
          // to settle this race before letting the player join another room.
          leavingResult = true;
          waitForReply();
          update({ submitting: true });
          return;
        }
      }
      backToLobby();
    },
    close() {
      stopped = true;
      disconnect();
    },
  };
}
