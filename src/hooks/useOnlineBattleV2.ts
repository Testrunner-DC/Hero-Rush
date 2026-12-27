import { useEffect, useRef, useState } from "react";
import type { CardDatabase } from "@hero-rush/game-core";
import type { GameCommandV2Message } from "@hero-rush/protocol";
import { initialSessionV2, startOnlineSessionV2, type OnlineSessionStateV2 } from "../battle-v2/onlineBattleV2Session";
import { supabase } from "../transport/supabase/client";
import { createBattleV2Socket } from "../transport/websocket/battleV2WebSocket";

export type OnlineStatusV2 = OnlineSessionStateV2["status"];

export function useOnlineBattleV2(_db: CardDatabase, accountId?: string) {
  const [state, setState] = useState(initialSessionV2);
  const session = useRef<ReturnType<typeof startOnlineSessionV2> | null>(null);
  useEffect(() => {
    setState(initialSessionV2);
    const active = startOnlineSessionV2(setState, createBattleV2Socket, async () =>
      (await supabase.auth.getSession()).data.session?.access_token);
    session.current = active;
    return () => {
      session.current = null;
      active.close();
    };
  }, [accountId]);

  // Bind commands to the actual projection the player saw, even if a newer
  // update arrives before React commits the next render.
  const board = state.battle.view;
  return {
    ...state,
    joinQueue: (deck: string[], rushDeck: string[], name: string, mode: "casual" | "ranked" = "casual") => session.current?.joinQueue(deck, rushDeck, name, mode),
    createPrivateRoom: (deck: string[], rushDeck: string[], name: string) => session.current?.createPrivateRoom(deck, rushDeck, name),
    joinPrivateRoom: (code: string, deck: string[], rushDeck: string[], name: string) => session.current?.joinPrivateRoom(code, deck, rushDeck, name),
    requestRematch: (selection?: { deck: string[]; rushDeck: string[] }) => session.current?.requestRematch(state.battle.matchId, selection),
    leaveQueue: () => session.current?.leaveQueue(),
    returnToLobby: () => session.current?.returnToLobby(),
    submitMulligan: (cardIds: string[]) => session.current?.submit(board, { type: "SUBMIT_MULLIGAN", cardIds }),
    submitGameCommand: (command: GameCommandV2Message) => session.current?.submit(board, command),
    surrender: () => session.current?.submit(board, "surrender"),
  };
}
