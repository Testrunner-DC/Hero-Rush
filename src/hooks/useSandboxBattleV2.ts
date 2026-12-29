import { authorizeReview } from "../transport/http/adminApi";
import type { SandboxLaunchStateV2 } from "../battle-v2/sandboxLaunchV2";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  AtomicOperationV2,
  BattleViewV2,
  GameEventV2,
  PlayerIndex,
} from "@hero-rush/game-core";
import {
  PROTOCOL_VERSION_V2,
  ServerMessageV2Schema,
  type GameCommandV2Message,
  type PracticeLevelV2 as PracticeLevel,
  type SandboxCommandPayloadV2Message,
  type SandboxCreatedV2Message,
} from "@hero-rush/protocol";
import { getAccessToken } from "../services/authService";
import { createBattleV2Socket } from "../transport/websocket/battleV2WebSocket";

const identityKey = "hero-rush:v2:resume-token";
const sandboxMatchKey = "hero-rush:v2:active-sandbox";
const id = () => crypto.randomUUID();

export interface SandboxDeckInputV2 {
  wardrobeKey?:string;
  deckArt?:string[];
  name: string;
  deck: string[];
  rushDeck: string[];
}

export interface SandboxLogV2 {
  revision: number;
  label: string;
  events: GameEventV2[];
  trace?: unknown[];
}

interface SandboxInput {
  seed: string;
  players: [SandboxDeckInputV2, SandboxDeckInputV2];
  opponent?: PracticeLevel;
  openingOrder?: SandboxLaunchStateV2["openingOrder"];
}

type SandboxStatusV2 = "connecting" | "connected" | "creating" | "ready" | "reconnecting" | "error";

export function useSandboxBattleV2(reviewId?: string) {
  const [status, setStatus] = useState<SandboxStatusV2>("connecting");
  const [practiceSeed, setPracticeSeed] = useState<string>();
  const [submitting, setSubmitting] = useState(false);
  const [view, setView] = useState<BattleViewV2 | null>(null);
  const [logs, setLogs] = useState<SandboxLogV2[]>([]);
  const [history, setHistory] = useState<NonNullable<SandboxCreatedV2Message["sandboxHistory"]>>({ undo: 0, redo: 0 });
  const [positionKey, setPositionKey] = useState(0);
  const [lastError, setLastError] = useState<string | null>(null);
  const [invariantIssues, setInvariantIssues] = useState<string[]>([]);
  const wsRef = useRef<WebSocket | null>(null);
  const viewRef = useRef<BattleViewV2 | null>(null);
  const disposedRef = useRef(false);
  const readyRef = useRef(false);
  const pendingCreateRef = useRef<SandboxInput | null>(null);
  const commandLabelsRef = useRef(new Map<string, string>());
  const resumeRequestRef = useRef<string | null>(null);

  useEffect(() => { viewRef.current = view; }, [view]);

  const send = useCallback((message: object): boolean => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return false;
    ws.send(JSON.stringify(message));
    return true;
  }, []);

  const sendCreate = useCallback((input: SandboxInput) => {
    setStatus("creating");
    setLastError(null);
    return send({
      type: "SANDBOX_CREATE_V2",
      protocolVersion: PROTOCOL_VERSION_V2,
      requestId: id(),
      seed: input.seed,
      opponent: input.opponent,
      openingOrder: input.openingOrder,
      players: input.players.map((player) => ({
        name: player.name,
        deckSelection: { wardrobeKey:player.wardrobeKey,deckArt:player.deckArt, deck: player.deck, rushDeck: player.rushDeck },
      })),
    });
  }, [send]);

  useEffect(() => {
    disposedRef.current = false;
    function clearReview() {
      viewRef.current = null;
      setView(null);
      setLogs([]);
      setHistory({ undo: 0, redo: 0 });
      setPracticeSeed(undefined);
      setInvariantIssues([]);
    }
    let retry: ReturnType<typeof setTimeout> | null = null;
    let heartbeat: ReturnType<typeof setInterval> | null = null;
    let attempt = 0;

    const connect = async () => {
      if (disposedRef.current) return;
      readyRef.current = false;
      setStatus(attempt === 0 ? "connecting" : "reconnecting");
      const ws = createBattleV2Socket();
      wsRef.current = ws;
      ws.onopen = async () => {
        let accessToken: string | undefined;
        try { if (!reviewId) accessToken = await getAccessToken(); }
        catch { ws.close(); return; }
        if (wsRef.current !== ws || ws.readyState !== WebSocket.OPEN) return;
        ws.send(JSON.stringify({
          type: "HELLO_V2",
          protocolVersion: PROTOCOL_VERSION_V2,
          accessToken,
          resumeToken: reviewId ? undefined : sessionStorage.getItem(identityKey) ?? undefined,
        }));
        heartbeat = setInterval(() => {
          if (wsRef.current === ws && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: "PING_V2", protocolVersion: PROTOCOL_VERSION_V2, timestamp: Date.now() }));
          }
        }, 25_000);
      };
      ws.onmessage = (event) => {
        if (wsRef.current !== ws) return;
        let raw: unknown;
        try {
          raw = JSON.parse(event.data);
        } catch {
          setLastError("服务器返回了无效 JSON");
          setStatus("error");
          return;
        }
        const parsed = ServerMessageV2Schema.safeParse(raw);
        if (!parsed.success) {
          setLastError("服务器返回了无法解析的 V2 沙盒消息");
          setStatus("error");
          return;
        }
        const message = parsed.data;
        if (message.type === "READY_V2") {
          attempt = 0;
          readyRef.current = true;
          setLastError(null);
          if (reviewId) {
            setStatus("creating");
            void authorizeReview(reviewId, message.connectionId).then(({ grant }) => {
              if (wsRef.current === ws && ws.readyState === WebSocket.OPEN)
                send({ type: "SANDBOX_REVIEW_V2", protocolVersion: PROTOCOL_VERSION_V2, requestId: id(), grant });
            }).catch(() => {
              if (wsRef.current !== ws) return;
              setLastError("REVIEW_UNAVAILABLE：复现授权失效，请从后台重新进入");
              setStatus("error");
            });
            return;
          }
          sessionStorage.setItem(identityKey, message.resumeToken);
          const activeMatchId = viewRef.current?.matchId ?? sessionStorage.getItem(sandboxMatchKey);
          if (activeMatchId) {
            const requestId = id();
            resumeRequestRef.current = requestId;
            setStatus("reconnecting");
            send({
              type: "SANDBOX_RESUME_V2",
              protocolVersion: PROTOCOL_VERSION_V2,
              requestId,
              matchId: activeMatchId,
              lastRevision: viewRef.current?.revision ?? 0,
            });
            return;
          }
          const pending = pendingCreateRef.current;
          if (pending) sendCreate(pending);
          else setStatus("connected");
          return;
        }
        if (message.type === "SANDBOX_CREATED_V2") {
          const nextView = message.state as BattleViewV2;
          if (viewRef.current?.matchId === nextView.matchId && nextView.revision < viewRef.current.revision) return;
          setView(nextView);
          viewRef.current = nextView;
          if (!reviewId) sessionStorage.setItem(sandboxMatchKey, message.matchId);
          resumeRequestRef.current = null;
          setInvariantIssues(message.invariantIssues);
          commandLabelsRef.current.clear();
          setSubmitting(false);
          setPracticeSeed(message.practiceSeed ?? pendingCreateRef.current?.seed);
          setHistory(message.sandboxHistory ?? { undo: 0, redo: 0 });
          setPositionKey(n => n + 1);
          setLogs(message.recovered
            ? (message.journal ?? []).map((entry) => ({
                revision: entry.revision,
                label: entry.accepted ? entry.label : `${entry.label} · 拒绝 ${entry.code ?? "UNKNOWN"}`,
                events: entry.events as GameEventV2[],
                trace: entry.trace,
              }))
            : [{ revision: message.revision, label: "服务端建立沙盒", events: [] }]);
          setLastError(null);
          setStatus("ready");
          return;
        }
        if (message.type === "COMMAND_ACCEPTED_V2" && viewRef.current?.matchId === message.matchId) {
          const label = commandLabelsRef.current.get(message.commandId) ?? "服务端接受命令";
          if (commandLabelsRef.current.delete(message.commandId)) setSubmitting(false);
          if (message.revision < viewRef.current.revision) return;
          const advanced = message.revision > viewRef.current.revision;
          const nextView = message.state as BattleViewV2;
          setView(nextView);
          viewRef.current = nextView;
          setInvariantIssues(message.invariantIssues ?? []);
          if (message.sandboxHistory) {
            const { caseFile, ...history } = message.sandboxHistory;
            setHistory(history);
            if (caseFile) {
              const link = document.createElement("a");
              link.href = URL.createObjectURL(new Blob([caseFile], { type: "application/json" }));
              link.download = `hero-rush-case-r${message.revision}.json`;
              link.click();
              setTimeout(() => URL.revokeObjectURL(link.href), 1000);
            }
          }
          if (advanced) setLogs((current) => [...current.slice(-49), {
            revision: message.revision,
            label,
            events: message.events as GameEventV2[],
            trace: message.trace,
          }]);
          setLastError(null);
          setStatus("ready");
          return;
        }
        if (message.type === "COMMAND_REJECTED_V2" && viewRef.current?.matchId === message.matchId) {
          setLastError(`${message.code}：${message.message}`);
          if (commandLabelsRef.current.delete(message.commandId)) setSubmitting(false);
          return;
        }
        if (message.type === "ERROR_V2") {
          commandLabelsRef.current.clear();
          setSubmitting(false);
          if (message.code === "SANDBOX_RESUME_DENIED" && message.requestId === resumeRequestRef.current) {
            resumeRequestRef.current = null;
            sessionStorage.removeItem(sandboxMatchKey);
            setView(null);
            viewRef.current = null;
            const pending = pendingCreateRef.current;
            if (pending) sendCreate(pending);
            else setStatus("connected");
            return;
          }
          setLastError(`${message.code}：${message.message}`);
          if (reviewId) clearReview();
          setStatus(viewRef.current ? "ready" : "error");
        }
      };
      ws.onclose = () => {
        if (wsRef.current !== ws || disposedRef.current) return;
        if (heartbeat) clearInterval(heartbeat);
        heartbeat = null;
        readyRef.current = false;
        commandLabelsRef.current.clear();
        setSubmitting(false);
        if (reviewId) {
          clearReview();
          setLastError("REVIEW_UNAVAILABLE：复现连接中断，请从后台重新进入");
          setStatus("error");
          return;
        }
        attempt += 1;
        setStatus("reconnecting");
        retry = setTimeout(connect, Math.min(1000 * 2 ** Math.min(attempt - 1, 4), 15_000));
      };
      ws.onerror = () => {
        setLastError("无法连接 V2 权威沙盒服务");
        setStatus("error");
      };
    };

    void connect();
    return () => {
      disposedRef.current = true;
      if (retry) clearTimeout(retry);
      if (heartbeat) clearInterval(heartbeat);
      const activeMatchId = viewRef.current?.matchId ?? (reviewId ? null : sessionStorage.getItem(sandboxMatchKey));
      if (activeMatchId && wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({
          type: "SANDBOX_CLOSE_V2",
          protocolVersion: PROTOCOL_VERSION_V2,
          requestId: id(),
          matchId: activeMatchId,
        }));
      }
      if (!reviewId) sessionStorage.removeItem(sandboxMatchKey);
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [sendCreate, reviewId]);

  const createSandbox = useCallback((seed: string, players: [SandboxDeckInputV2, SandboxDeckInputV2], opponent?: PracticeLevel, openingOrder?: SandboxLaunchStateV2["openingOrder"]) => {
    const input = { seed, players, opponent, openingOrder };
    pendingCreateRef.current = input;
    resumeRequestRef.current = null;
    if (readyRef.current) sendCreate(input);
  }, [sendCreate]);

  const submitPayload = useCallback((payload: SandboxCommandPayloadV2Message, label: string) => {
    if (status !== "ready" || commandLabelsRef.current.size) return false;
    const current = viewRef.current;
    if (!current) {
      setLastError("沙盒尚未由服务器建立");
      return false;
    }
    const commandId = id();
    commandLabelsRef.current.set(commandId, label);
    const sent = send({
      type: "SANDBOX_COMMAND_V2",
      protocolVersion: PROTOCOL_VERSION_V2,
      requestId: id(),
      matchId: current.matchId,
      commandId,
      expectedRevision: current.revision,
      payload,
    });
    if (!sent) {
      commandLabelsRef.current.delete(commandId);
      setLastError("沙盒连接不可用，命令未发送");
    }
    setSubmitting(sent);
    return sent;
  }, [send, status]);

  const submitGameCommand = useCallback((actor: PlayerIndex, command: GameCommandV2Message, label: string = command.type) => (
    submitPayload({ kind: "GAME", actor, command }, label)
  ), [submitPayload]);

  const applyAtomicOperations = useCallback((operations: AtomicOperationV2[], label: string) => (
    submitPayload({ kind: "ATOMIC", operations }, label)
  ), [submitPayload]);

  const stepOpponent = useCallback((matchId: string, revision: number) => {
    if (viewRef.current?.matchId !== matchId || viewRef.current.revision !== revision || !history.opponent?.acting) return false;
    return submitPayload({ kind: "OPPONENT_STEP" }, "陪练");
  }, [history, submitPayload]);
  const takeOver = useCallback(() => submitPayload({ kind: "TAKE_OVER" }, "接管练习"), [submitPayload]);

  const finishMulligan = useCallback(() => submitPayload({ kind: "FINISH_MULLIGAN" }, "双方跳过调度"), [submitPayload]);
  const navigateHistory = useCallback((direction: Extract<SandboxCommandPayloadV2Message, { kind: "HISTORY" }>["direction"], slot: 0 | 1 | 2 = 0) => {
    if (status !== "ready" || commandLabelsRef.current.size) return false;
    if (slot && !history.checkpointTurns) return false;
    const turn = history.checkpointTurns ? history.checkpointTurns[slot] : history.checkpointTurn;
    if (direction === "restore" && turn == null) return false;
    if ((direction === "undo" || direction === "redo") && !history[direction]) return false;
    return submitPayload({ kind: "HISTORY", direction, slot: slot || undefined }, direction);
  }, [history, status, submitPayload]);

  return useMemo(() => ({
    status,
    submitting,
    practiceSeed,
    history,
    positionKey,
    navigateHistory,
    view,
    logs,
    lastError,
    invariantIssues,
    createSandbox,
    submitGameCommand,
    submitPayload,
    applyAtomicOperations,
    takeOver,
    stepOpponent,
    finishMulligan,
  }), [status, submitting, practiceSeed, history, positionKey, navigateHistory, view, logs, lastError, invariantIssues, createSandbox, submitGameCommand, submitPayload, applyAtomicOperations, takeOver, stepOpponent, finishMulligan]);
}
