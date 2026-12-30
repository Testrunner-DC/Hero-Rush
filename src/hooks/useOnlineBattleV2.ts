import { useEffect, useSyncExternalStore } from "react";
import { attachOnline, onlineEntry, subscribe } from "./onlinePresence";
import type { RoomActionV2 } from "@hero-rush/protocol";
import type { CardDatabase } from "@hero-rush/game-core";
import type { GameCommandV2Message } from "@hero-rush/protocol";
import { initialSessionV2, startOnlineSessionV2, type OnlineSessionStateV2 } from "../battle-v2/onlineBattleV2Session";
import { getAccessToken } from "../services/authService";
import { createBattleV2Socket } from "../transport/websocket/battleV2WebSocket";

export type OnlineStatusV2 = OnlineSessionStateV2["status"];

export function useOnlineBattleV2(_db: CardDatabase, accountId?: string) {
  const entry = useSyncExternalStore(subscribe, onlineEntry, () => undefined);
  const bound = entry?.account === accountId ? entry : undefined;
  const state = bound?.state ?? initialSessionV2;
  const session = bound?.api;
  useEffect(() => attachOnline(accountId,initialSessionV2,
    publish=>startOnlineSessionV2(publish,createBattleV2Socket,getAccessToken)),[accountId]);

  // Bind commands to the actual projection the player saw, even if a newer
  // update arrives before React commits the next render.
  const board = state.battle.view;
  return {
    ...state,
    enterTournament: session?.enterTournament,
    leaveTournament: session?.leaveTournament,
    joinQueue: (deck: string[], rushDeck: string[], mode: "casual" | "ranked" = "casual",wardrobeKey?:string,deckArt?:string[]) => session?.joinQueue(deck, rushDeck, mode,wardrobeKey,deckArt),
    createPrivateRoom: (deck: string[], rushDeck: string[],wardrobeKey?:string,deckArt?:string[]) => session?.createPrivateRoom(deck, rushDeck,wardrobeKey,deckArt),
    joinPrivateRoom: (code: string, deck: string[], rushDeck: string[],wardrobeKey?:string,deckArt?:string[]) => session?.joinPrivateRoom(code, deck, rushDeck,wardrobeKey,deckArt),
    requestRematch: (selection?: { deck: string[]; rushDeck: string[] }) => session?.requestRematch(state.battle.matchId, selection),
    listTables: session?.listTables,
    roomAction: (action:RoomActionV2) => session?.roomAction(action),
    leaveQueue: () => session?.leaveQueue(),
    returnToLobby: () => session?.returnToLobby(),
    submitMulligan: (cardIds: string[]) => session?.submit(board, { type: "SUBMIT_MULLIGAN", cardIds }),
    submitGameCommand: (command: GameCommandV2Message) => session?.submit(board, command),
    feedbackToken: () => session?.feedbackToken(),
    surrender: () => session?.submit(board, "surrender"),
  };
}
