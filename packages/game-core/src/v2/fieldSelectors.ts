import type { BattleBaseLocationV2, FieldZoneV2, GameStateV2, PlayerIndex, PlayerStateV2 } from "./model";

export const battleFieldZonesV2: readonly FieldZoneV2[] = ["vanguard", "flankLeft", "flankRight", "rear"];

export function locateBattleFieldCardV2(player: PlayerStateV2, cardId: string): FieldZoneV2 | null {
  return battleFieldZonesV2.find((zone) => player.field[zone].includes(cardId)) ?? null;
}

export function opponentOf(actor: PlayerIndex): PlayerIndex {
  return actor === 0 ? 1 : 0;
}

export function fieldZoneOf(state: GameStateV2, actor: PlayerIndex, cardId: string): FieldZoneV2 | null {
  return locateBattleFieldCardV2(state.players[actor], cardId);
}

/** 301.25.k/o: location of "this card" for AUTO only. Never use to select a character. */
export function autoLocationV2(state: GameStateV2, actor: PlayerIndex, id: string): BattleBaseLocationV2 | null {
  const player = state.players[actor];
  const location = (card: string) => player.baseCards.includes(card) ? "base" : locateBattleFieldCardV2(player, card);
  const direct = location(id);
  if (direct) return direct;
  for (const host in state.attachments) {
    if (state.attachments[host].includes(id)) return location(host);
  }
  return null;
}

/** 301.25.k: attachments share their host's zone for AUTO effects, never character counts. */
export function zoneCardsV2(state: GameStateV2, characters: readonly string[]): readonly string[] {
  let cards: string[] | undefined;
  for (const host of characters) {
    const attached = state.attachments[host];
    if (!attached?.length) continue;
    cards ??= [...characters];
    cards.push(...attached);
  }
  return cards ?? characters;
}

export function hasFeature(state: GameStateV2, cardId: string, feature: string): boolean {
  return state.cards[cardId]?.features.some(value => value.includes(feature)) ?? false;
}
