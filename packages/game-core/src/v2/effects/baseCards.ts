import type { GameStateV2, PlayerIndex } from "../model";

// 301.25.k/o: attachments belong to the host's zone and count as cards,
// but never count as characters, set cards or occupied slots (302.6.a).
export function occupiedBaseSlots(state: GameStateV2, actor: PlayerIndex): number {
  const p = state.players[actor];
  return p.baseCards.length + p.baseCovered.length;
}

export function baseCardCount(state: GameStateV2, actor: PlayerIndex): number {
  let count = occupiedBaseSlots(state, actor);
  for (const host of state.players[actor].baseCards) count += state.attachments[host]?.length ?? 0;
  return count;
}

export function cardsInBase(state: GameStateV2, actor: PlayerIndex): string[] {
  const p = state.players[actor];
  return [...p.baseCards, ...p.baseCovered, ...p.baseCards.flatMap(host => state.attachments[host] ?? [])];
}
