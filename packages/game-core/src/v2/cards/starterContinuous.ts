import type { ContinuousGrant } from "../effects/continuousValues";
import { cardControllerV2, controlledFaceUpCardsV2 } from "../control";
import { fieldZoneOf, zoneCardsV2, battleFieldZonesV2 as fieldZones } from "../fieldSelectors";
import type { GameStateV2, ModifierStateV2, OfficialKeywordV2, PlayerIndex } from "../model";
import { isCardEffectSuppressedV2, isCardProtectedFromCharacterEffectV2 } from "../effects/suppression";
import { cardHasEffectIdentityV2 } from "../effects/copying";

type ValueResolverV2 = (cardId: string, type: ModifierStateV2["type"]) => number;

function attachmentHost(state: GameStateV2, cardId: string): string | null {
  return Object.entries(state.attachments).find(([, cards]) => cards.includes(cardId))?.[0] ?? null;
}

function battleZoneCard(state: GameStateV2, owner: PlayerIndex, cardId: string): boolean {
  return fieldZoneOf(state, owner, attachmentHost(state, cardId) ?? cardId) !== null;
}

function isBattlePhase(state: GameStateV2): boolean {
  return state.flow.kind.startsWith("BATTLE_");
}

/** Power and level deltas for SD01-SD04. R sources are tracked by continuousRangeV2. */
export function starterContinuousDeltaV2(
  state: GameStateV2,
  targetCardId: string,
  type: Exclude<ModifierStateV2["type"], "range">,
  resolve: ValueResolverV2,
  powerLoss: (amount: number) => number,
  add: ContinuousGrant,
) {
  const target = state.cards[targetCardId];
  if (!target) return;
  const owner = cardControllerV2(state, targetCardId) ?? target.owner;
  const opponent: PlayerIndex = owner === 0 ? 1 : 0;
  const targetEffectsActive = !isCardEffectSuppressedV2(state, targetCardId);

  for (const [hostCardId, attachedIds] of Object.entries(state.attachments)) {
    if (hostCardId !== targetCardId) continue;
    for (const attachedId of attachedIds) {
      if (isCardEffectSuppressedV2(state, attachedId) || isCardProtectedFromCharacterEffectV2(state, targetCardId, attachedId, id => resolve(id, "level"))) continue;
      if (cardHasEffectIdentityV2(state, attachedId, "SD01-002") && type === "power") add(attachedId, "SD01-002", 2500);
      if (cardHasEffectIdentityV2(state, attachedId, "SD01-016") && type === "power") add(attachedId, "SD01-016", 1000);
      if (cardHasEffectIdentityV2(state, attachedId, "SD04-001") && type === "power") add(attachedId, "SD04-001", 1000);
    }
  }

  if (targetEffectsActive && cardHasEffectIdentityV2(state, targetCardId, "SD01-004") && type === "power" && battleZoneCard(state, owner, targetCardId) && state.activePlayer === opponent && isBattlePhase(state)) {
    add(targetCardId, "SD01-004", fieldZones.reduce((count, zone) => count + state.players[opponent].field[zone].length, 0) * 1000);
  }
  if (targetEffectsActive && cardHasEffectIdentityV2(state, targetCardId, "SD01-008") && type === "level" && state.players[owner].hand.includes(targetCardId)) {
    const allFaceUp = ([0, 1] as const).flatMap((seat) => [
      ...state.players[seat].baseCards,
      ...fieldZones.flatMap((zone) => state.players[seat].field[zone]),
    ]);
    if (!allFaceUp.some((id) => resolve(id, "level") >= 4)) add(targetCardId, "SD01-008", -2);
  }
  if (targetEffectsActive && cardHasEffectIdentityV2(state, targetCardId, "SD02-001") && type === "power" && battleZoneCard(state, owner, targetCardId)) add(targetCardId, "SD02-001", state.players[owner].baseCovered.length * 1000);

  // Only ask for an effective source level after matching its identity and
  // zone. Two protected teams must not recursively evaluate every opposing card.
  const applies = (id: string) => !isCardEffectSuppressedV2(state, id)
    && !isCardProtectedFromCharacterEffectV2(state, targetCardId, id, source => resolve(source, "level"));
  const targetZone = fieldZoneOf(state, owner, targetCardId);
  if (type === "power" && target.features.includes("机械") && targetZone) {
    for (const sourceId of zoneCardsV2(state, Object.values(state.players[owner].field).flat())) {
      if (!cardHasEffectIdentityV2(state, sourceId, "SD02-001") || !applies(sourceId)) continue;
      const yellowRetreatCount = state.players[owner].retreat.filter(id => state.cards[id]?.attribute === 2).length;
      if (yellowRetreatCount >= 9 && resolve(targetCardId, "level") === 1) add(sourceId, "SD02-001", state.players[owner].baseCovered.length * 1000);
    }
  }
  if (type === "power" && targetZone === "vanguard") {
    for (const rear of zoneCardsV2(state, state.players[opponent].field.rear)) {
      if (cardHasEffectIdentityV2(state, rear, "SD02-003") && applies(rear)) add(rear, "SD02-003", -powerLoss(500));
    }
  }
  if (targetEffectsActive && cardHasEffectIdentityV2(state, targetCardId, "SD02-018") && type === "power" && battleZoneCard(state, owner, targetCardId)) {
    const enemyVanguard = state.players[opponent].field.vanguard[0];
    if (enemyVanguard && resolve(enemyVanguard, "range") === 1) add(targetCardId, "SD02-018", 1500);
  }
  if (targetEffectsActive && cardHasEffectIdentityV2(state, targetCardId, "SD03-004")) {
    if (type === "level" && zoneCardsV2(state, state.players[owner].baseCards).includes(targetCardId)) add(targetCardId, "SD03-004", 1);
  }
  if (type === "level" && targetZone === "rear") {
    for (const id of controlledFaceUpCardsV2(state, opponent)) {
      if (cardHasEffectIdentityV2(state, id, "SD04-016") && applies(id)) add(id, "SD04-016", -2);
    }
  }
  if (type !== "power" || !targetZone || targetZone === "rear") return;
  const field = state.players[opponent].field;
  const targetsFront = targetZone === "vanguard";
  for (const id of zoneCardsV2(state, targetsFront ? [...field.flankLeft, ...field.flankRight] : field.vanguard)) {
    if (cardHasEffectIdentityV2(state, id, "SD03-011") && applies(id)) add(id, "SD03-011", -powerLoss(targetsFront ? 500 : 1000));
  }
}

export function starterContinuousKeywordsV2(state: GameStateV2, cardId: string): OfficialKeywordV2[] {
  const card = state.cards[cardId];
  const actor = cardControllerV2(state, cardId);
  if (actor === null || !card || isCardEffectSuppressedV2(state, cardId) || !cardHasEffectIdentityV2(state, cardId, "SD01-017") || !battleZoneCard(state, actor, cardId)) return [];
  const fieldCount = fieldZones.reduce((count, zone) => count + state.players[actor].field[zone].length, 0);
  return fieldCount === 1 ? ["combo"] : [];
}

export function preventsTieRetreatV2(state: GameStateV2, cardId: string): boolean {
  const card = state.cards[cardId];
  return Boolean(card && !isCardEffectSuppressedV2(state, cardId) && cardHasEffectIdentityV2(state, cardId, "SD02-003") && fieldZoneOf(state, cardControllerV2(state, cardId) ?? card.owner, cardId) === "vanguard");
}
