import type { BattleBaseLocationV2, FieldZoneV2, GameEventV2, GameStateV2, PlayerIndex } from "../model";
import type { EffectContextV2 } from "./registry";
import { movementBlockedV2 } from "../battleTargetRules";
import { battleFieldZonesV2, opponentOf } from "../fieldSelectors";
import { battleBaseDestinations as destinationsFor } from "../battleBaseRules";
import { cardControllerV2 } from "../control";

export { opponentOf, fieldZoneOf, hasFeature } from "../fieldSelectors";

// The iteration order is observable in targeting prompts and replays.
export const fieldZones = battleFieldZonesV2;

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
  return ids.every(id => !movementBlockedV2(state, id));
}

export function battleBaseDestinations(state: GameStateV2, actor: PlayerIndex, cardId: string) {
  return destinationsFor(state, actor, cardId, "effect");
}

export function eventOf<T extends GameEventV2["type"]>(context: EffectContextV2 | undefined, type: T) {
  const event = context?.triggerEvent;
  // Card text referring to ± excludes expiry, exchange and revaluations (301.40).
  if (event?.type === "CARD_VALUE_CHANGED" && event.adjustmentOnly) return null;
  return event?.type === type ? event as Extract<GameEventV2, { type: T }> : null;
}

// 301.16.a.1: attribute only the actual power target to the opposing effect.
// Losing an aura after another character leaves is a separate state check.
export function combatLosses(s: GameStateV2, a: PlayerIndex, c?: EffectContextV2) {
  const event = eventOf(c, "CARDS_RETREATED");
  if (!event) return [];
  const causedBy = event.effectController ?? (event.sourceCardId ? cardControllerV2(s, event.sourceCardId) : null);
  if (event.reason === "summon_payment" || (event.reason !== "battle" && causedBy !== opponentOf(a))) return [];
  return (event.fromFieldCardIds ?? []).filter(card =>
    (event.reason !== "state" || event.directTargetId === card) &&
    (event.previousControllers?.[card] ?? s.cards[card].owner) === a);
}

export function useKey(source: string, effectId: string, index?: number): string {
  return `${source}:${effectId}${index ? `:${index}` : ""}`;
}

// 301.45.d / 301.47. The previous controller can place a borrowed character
// from its owner's VOID. Set cards and attachments entered as non-characters.
export function ownPrunedCharacters(state: GameStateV2, actor: PlayerIndex, context?: EffectContextV2) {
  const event = eventOf(context, "CARDS_BANISHED");
  return event?.cardIds.filter(id => {
    const card = state.cards[id];
    return card?.deckKind === "main" && !event.nonCharacterCardIds?.includes(id)
      && (event.previousControllers?.[id] ?? card.owner) === actor
      && state.players[card.owner].void.includes(id);
  }) ?? [];
}

export function ownPruneSource(state: GameStateV2, actor: PlayerIndex, event: Extract<GameEventV2, { type: "CARDS_BANISHED" }>) {
  return !!event.sourceCardId && (event.effectController ?? state.cards[event.sourceCardId]?.owner) === actor;
}

/** A borrowed effect source can have left play by trigger collection. */
export function prunedByOwnEffect(state: GameStateV2, actor: PlayerIndex, source: string, context: EffectContextV2) {
  const event = eventOf(context, "CARDS_BANISHED");
  if (!event?.fromRetreatCardIds?.includes(source) || !event.sourceCardId) return false;
  return ownPruneSource(state, actor, event);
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
