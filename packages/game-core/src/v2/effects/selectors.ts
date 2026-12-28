import type { BattleBaseLocationV2, FieldZoneV2, GameEventV2, GameStateV2, PlayerIndex } from "../model";
import type { EffectContextV2 } from "./registry";
import { battleFieldZonesV2, locateBattleFieldCardV2 } from "../battleTargetRules";
import { battleBaseDestinations as destinationsFor } from "../battleBaseRules";
import { cardControllerV2 } from "../control";

// The iteration order is observable in targeting prompts and replays.
export const fieldZones = battleFieldZonesV2;

export function opponentOf(actor: PlayerIndex): PlayerIndex {
  return actor === 0 ? 1 : 0;
}

export function battleRoles(state: GameStateV2, actor: PlayerIndex): string[] {
  return fieldZones.flatMap(zone => state.players[actor].field[zone]);
}

export function faceUpRoles(state: GameStateV2, actor: PlayerIndex): string[] {
  return [...battleRoles(state, actor), ...state.players[actor].baseCards];
}

export function openFieldZones(state: GameStateV2, actor: PlayerIndex): FieldZoneV2[] {
  return fieldZones.filter(zone => state.players[actor].field[zone].length === 0);
}

// English BATTLE means the four combat zones. FIELD additionally permits face-up BASE.
export function fieldChoices(state: GameStateV2, actor: PlayerIndex, afterBaseRetreat = false): string[] {
  const choices = openFieldZones(state, actor).map(zoneChoice);
  const player = state.players[actor];
  if (afterBaseRetreat || player.baseCards.length + player.baseCovered.length < 6) choices.push(zoneChoice("base"));
  return choices;
}

export function canMoveByEffect(state: GameStateV2, ...ids: string[]) {
  return ids.every(id => !state.usage.movementBlockedCardIds.includes(id));
}

export function battleBaseDestinations(state: GameStateV2, actor: PlayerIndex, cardId: string) {
  return destinationsFor(state, actor, cardId, "effect");
}

export function fieldZoneOf(state: GameStateV2, actor: PlayerIndex, cardId: string): FieldZoneV2 | null {
  return locateBattleFieldCardV2(state.players[actor], cardId);
}

export function hasFeature(state: GameStateV2, cardId: string, feature: string): boolean {
  return state.cards[cardId]?.features.some(value => value.includes(feature)) ?? false;
}

export function eventOf<T extends GameEventV2["type"]>(context: EffectContextV2 | undefined, type: T) {
  const event = context?.triggerEvent;
  // Card text referring to ± excludes expiry, exchange and revaluations (301.40).
  if (event?.type === "CARD_VALUE_CHANGED" && event.adjustmentOnly) return null;
  return event?.type === type ? event as Extract<GameEventV2, { type: T }> : null;
}

export function useKey(source: string, effectId: string, index?: number): string {
  return `${source}:${effectId}${index ? `:${index}` : ""}`;
}

/** A borrowed effect source can have left play by trigger collection. */
export function prunedByOwnEffect(state: GameStateV2, actor: PlayerIndex, source: string, context: EffectContextV2) {
  const event = eventOf(context, "CARDS_BANISHED");
  if (!event?.fromRetreatCardIds?.includes(source) || !event.sourceCardId) return false;
  return (event.effectController ?? cardControllerV2(state, event.sourceCardId)) === actor;
}

export function zoneChoice(zone: BattleBaseLocationV2): string {
  return `zone:${zone}`;
}

// Call after checking the choice against the candidate set for this effect.
export function parseZone(choice: string): BattleBaseLocationV2 {
  return choice.replace(/^zone:/, "") as BattleBaseLocationV2;
}

export function parseFieldZone(choice: string): FieldZoneV2 {
  // An out-of-set location must fail the caller's membership check, never throw.
  return parseZone(choice) as FieldZoneV2;
}
