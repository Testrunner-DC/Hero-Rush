import { RULESET_VERSION_V2, ENGINE_VERSION_V2 } from "@hero-rush/game-core/client";
import type { BattleViewV2 } from "@hero-rush/game-core";
import {
  PROTOCOL_VERSION_V2,
  ServerMessageV2Schema,
  type GameCommandV2Message,
  type GameCommandEnvelopeV2Message,
  type ServerMessageV2,
} from "@hero-rush/protocol";

export function publicScores(view: BattleViewV2) {
  return {
    turn:view.turnNumber,
    players:view.players.map(p=>({name:p.name, avatar:p.appearance?.avatar, score:p.timeline?.length})),
  };
}
export interface OnlineBattleStateV2 {
  matchId: string | null;
  seat: 0 | 1 | null;
  opponentName: string;
  revision: number;
  stateHash: string | null;
  view: BattleViewV2 | null;
  events: unknown[];
  result: (Pick<Extract<ServerMessageV2, { type: "MATCH_ENDED_V2" }>, "winner" | "reason"> &
    { scores?:ReturnType<typeof publicScores> }) | null;
  lastError: { code: string; message: string } | null;
}

export const initialOnlineBattleStateV2: OnlineBattleStateV2 = {
  matchId: null,
  seat: null,
  opponentName: "",
  revision: 0,
  stateHash: null,
  view: null,
  events: [],
  result: null,
  lastError: null,
};

function isBattleViewV2(value: unknown, envelope: { matchId: string; revision: number; stateHash: string }, seat: 0 | 1 | null): value is BattleViewV2 {
  if (!value || typeof value !== "object") return false;
  const view = value as Partial<BattleViewV2>;
  return view.rulesetVersion === RULESET_VERSION_V2 && view.engineVersion === ENGINE_VERSION_V2
    && view.matchId === envelope.matchId
    && view.revision === envelope.revision
    && view.stateHash === envelope.stateHash
    && view.viewer === seat
    && Array.isArray(view.availableActions)
    && Array.isArray(view.legalActions)
    && Array.isArray(view.players)
    && view.players.length === 2;
}

export function parseServerMessageV2(input: unknown): ServerMessageV2 {
  return ServerMessageV2Schema.parse(input);
}

export function reduceOnlineBattleMessageV2(
  current: OnlineBattleStateV2,
  message: ServerMessageV2,
): OnlineBattleStateV2 {
  switch (message.type) {
    case "MATCH_FOUND_V2":
    case "RESUME_OK_V2": {
      const resume = message.type === "RESUME_OK_V2" && current.matchId === message.matchId;
      if (resume && (message.revision < current.revision || current.seat !== message.seat || current.result)) return current;
      if (!isBattleViewV2(message.state, message, message.seat)) {
        return { ...current, lastError: { code: "INVALID_VIEW", message: "服务器返回的 V2 对局视图无效" } };
      }
      return {
        matchId: message.matchId,
        seat: message.seat,
        opponentName: message.opponentName,
        revision: message.revision,
        stateHash: message.stateHash,
        view: message.state,
        events: resume ? current.events : [],
        result: null,
        lastError: null,
      };
    }
    case "STATE_UPDATED_V2":
    case "COMMAND_ACCEPTED_V2": {
      if (current.result || current.matchId !== message.matchId || message.revision < current.revision) return current;
      if (!isBattleViewV2(message.state, message, current.seat)) {
        return { ...current, lastError: { code: "INVALID_VIEW", message: "服务器返回的 V2 对局视图无效" } };
      }
      return {
        ...current,
        revision: message.revision,
        stateHash: message.stateHash,
        view: message.state,
        events: message.revision === current.view?.revision ? current.events : [...current.events, ...message.events].slice(-80),
        lastError: null,
      };
    }
    case "COMMAND_REJECTED_V2":
      if (current.result || current.matchId !== message.matchId || message.currentRevision < current.revision) return current;
      return {
        ...current,
        revision: message.currentRevision,
        stateHash: message.stateHash,
        lastError: { code: message.code, message: message.message },
      };
    case "ERROR_V2":
      if (message.code === "RESUME_DENIED") return { ...initialOnlineBattleStateV2, lastError: { code: message.code, message: message.message } };
      return { ...current, lastError: { code: message.code, message: message.message } };
    case "MATCH_ENDED_V2":
      if (current.result || current.matchId !== message.matchId) return current;
      return {
        ...current,
        result: { winner: message.winner, reason: message.reason,
          ...(current.view && current.view.status !== "finished" && {scores:publicScores(current.view)}) },
        lastError: null,
        view: current.view?.status === "finished" ? current.view : null,
      };
    case "READY_V2":
    case "QUEUE_STATUS_V2":
    case "PRIVATE_ROOM_STATE_V2":
    case "OPPONENT_CONNECTION_V2":
    case "PONG_V2":
      return current;
  }
  return current;
}

// A rejection carries the current server revision but no replacement view.
// Do not tag a choice made on an outdated board with that newer revision.
function requireCurrentBoard(state: OnlineBattleStateV2) {
  if (state.result || state.view?.status === "finished" || state.view?.revision !== state.revision || state.view.stateHash !== state.stateHash) {
    throw new Error("当前选择已经过期");
  }
}

export function buildMulliganCommandV2(
  state: OnlineBattleStateV2,
  cardIds: string[],
  ids: { requestId: string; commandId: string },
): GameCommandEnvelopeV2Message {
  if (!state.matchId || state.seat === null || !state.view) {
    throw new Error("当前没有可提交调度的 V2 对局");
  }
  requireCurrentBoard(state);
  if (state.view.pendingDecision?.kind !== "MULLIGAN" || !state.view.availableActions.includes("SUBMIT_MULLIGAN")) {
    throw new Error("当前没有调度决策");
  }
  if (state.view.pendingDecision.actor !== state.seat) {
    throw new Error("当前不是本方的调度决策");
  }
  const choices = new Set(state.view.pendingDecision.choices);
  if (new Set(cardIds).size !== cardIds.length || cardIds.some((id) => !choices.has(id))) {
    throw new Error("调度选择包含重复或不可选卡牌");
  }
  return {
    protocolVersion: PROTOCOL_VERSION_V2,
    requestId: ids.requestId,
    matchId: state.matchId,
    commandId: ids.commandId,
    expectedRevision: state.revision,
    command: { type: "SUBMIT_MULLIGAN", cardIds },
  };
}

export function buildGameCommandV2(
  state: OnlineBattleStateV2,
  command: GameCommandV2Message,
  ids: { requestId: string; commandId: string },
): GameCommandEnvelopeV2Message {
  if (!state.matchId || state.seat === null || !state.view) {
    throw new Error("当前没有可提交命令的 V2 对局");
  }
  requireCurrentBoard(state);
  if (!state.view.availableActions.includes(command.type)) {
    throw new Error("当前阶段不允许执行该操作");
  }
  if ("decisionId" in command) {
    if (!state.view.pendingDecision || state.view.pendingDecision.id !== command.decisionId) {
      throw new Error("当前选择已经过期");
    }
  }
  return {
    protocolVersion: PROTOCOL_VERSION_V2,
    requestId: ids.requestId,
    matchId: state.matchId,
    commandId: ids.commandId,
    expectedRevision: state.revision,
    command,
  };
}
