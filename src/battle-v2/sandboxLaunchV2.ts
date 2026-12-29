import { PRACTICE_LEVELS_V2, type PracticeLevelV2 } from "@hero-rush/protocol";

export interface SandboxLaunchPlayerV2 {
  name: string;
  deckName: string;
  deckArt?:string[];
  deck: string[];
  rushDeck: string[];
}

export interface SandboxLaunchStateV2 {
  source: "battle-lobby";
  guided?: boolean;
  puzzle?:string;
  openingOrder?: "choice" | "first" | "second" | "random";
  opponent?: PracticeLevelV2;
  seed: string;
  players: [SandboxLaunchPlayerV2, SandboxLaunchPlayerV2];
}

function isLaunchPlayer(value: unknown): value is SandboxLaunchPlayerV2 {
  if (!value || typeof value !== "object") return false;
  const player = value as Partial<SandboxLaunchPlayerV2>;
  return typeof player.name === "string"
    && typeof player.deckName === "string"
    && (player.deckArt===undefined||Array.isArray(player.deckArt)&&player.deckArt.length<=50&&player.deckArt.every(id=>typeof id==="string"))
    && Array.isArray(player.deck)
    && player.deck.length === 50
    && player.deck.every((id) => typeof id === "string")
    && Array.isArray(player.rushDeck)
    && player.rushDeck.length === 9
    && player.rushDeck.every((id) => typeof id === "string");
}

export function isSandboxLaunchStateV2(value: unknown): value is SandboxLaunchStateV2 {
  if (!value || typeof value !== "object") return false;
  const state = value as Partial<SandboxLaunchStateV2>;
  return state.source === "battle-lobby"
    && (state.openingOrder === undefined || ["choice","first","second","random"].includes(state.openingOrder))
    && (state.guided === undefined || typeof state.guided === "boolean")
    && (state.opponent === undefined || PRACTICE_LEVELS_V2.includes(state.opponent))
    && typeof state.seed === "string" && state.seed.length > 0 && state.seed.length <= 160
    && Array.isArray(state.players)
    && state.players.length === 2
    && isLaunchPlayer(state.players[0])
    && isLaunchPlayer(state.players[1]);
}
