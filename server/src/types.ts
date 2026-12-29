import type { WebSocket } from "ws";
import type { ConnectionBindingV2 } from "./ports/connectionPortV2.js";

export interface ClientSession {
  connectionId: string;
  ws: WebSocket;
  userId: string | null;
  authenticated: boolean;
  displayName?: string;
  premium?:boolean;
  wardrobe?:import("./rewards/shop.js").Wardrobe;
  helloComplete: boolean;
  protocolVersion?: 2;
  matchId?: string;
  seat?: 0 | 1;
  matchGeneration?: number;
  observedMatchId?: string;
}

export interface MatchParticipant {
  look?:ReturnType<typeof import("./rewards/shop.js").costume>;
  deckArt?:string[];
  wardrobeKey?:string;
  userId: string;
  name: string;
  deck: string[];
  rushDeck: string[];
  connection: ConnectionBindingV2 | null;
}
