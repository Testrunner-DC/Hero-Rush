import type { WebSocket } from "ws";
import type { ConnectionBindingV2 } from "./ports/connectionPortV2.js";

export interface ClientSession {
  connectionId: string;
  ws: WebSocket;
  userId: string | null;
  authenticated: boolean;
  helloComplete: boolean;
  supportsRematch?: boolean;
  protocolVersion?: 2;
  matchId?: string;
  seat?: 0 | 1;
  matchGeneration?: number;
  observedMatchId?: string;
}

export interface MatchParticipant {
  userId: string;
  name: string;
  deck: string[];
  rushDeck: string[];
  connection: ConnectionBindingV2 | null;
}
