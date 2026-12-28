import { effectiveValueV2 } from "../effectiveValues";
import { attachmentClosure, retreatClosureCardIdsV2 } from "../attachmentClosure";
import { cardControllerV2 } from "../../control";
import { resetFieldStateV2 } from "../fieldState";
import type { CardInstanceIdV2, FieldZoneV2, GameStateV2 } from "../../model";

import type { OperationHandlers, OperationHandler } from "./types";
import {
  pruneOrigin,
  followedAttachmentCardIdsV2,
  removeFromAllPlayerZones,
  retreatControllers,
  retreatCardsV2,
  moveCardsToOwnerZoneV2,
  moveCardsToOwnerHandsV2,
  fieldLocationV2,
} from "./zones";

const moveToDeckEnd: OperationHandler<"MOVE_TO_DECK_BOTTOM" | "MOVE_TO_DECK_TOP"> = ({ state, events }, operation) => {
  // 301.25.e–i: host first, then each attachment in attachment order, to its owner's deck.
  const moved = attachmentClosure(state, [operation.cardId]);
  const top = operation.kind === "MOVE_TO_DECK_TOP";
  const players = state.players.map((player, seat) => {
    const without = removeFromAllPlayerZones(player, moved);
    const owned = [...moved].filter(id => state.cards[id].owner === seat);
    return { ...without, deck: top ? [...owned.reverse(), ...without.deck] : [...without.deck, ...owned] };
  }) as GameStateV2["players"];
  const attachments = Object.fromEntries(Object.entries(state.attachments)
    .filter(([host]) => !moved.has(host))
    .map(([host, ids]) => [host, ids.filter(id => !moved.has(id))] as const)
    .filter(([, ids]) => ids.length));
  state = resetFieldStateV2({ ...state, players, attachments }, moved);
  for (const cardId of moved) {
    const actor = state.cards[cardId].owner;
    events.push(operation.kind === "MOVE_TO_DECK_TOP"
      ? { type: "CARD_MOVED_TO_DECK_TOP", actor, cardId, ...(operation.sourceCardId ? { sourceCardId: operation.sourceCardId } : {}) }
      : { type: "CARD_MOVED_TO_DECK_BOTTOM", actor, cardId, ...(operation.sourceCardId ? { sourceCardId: operation.sourceCardId } : {}) });
  }
  return { state, operationSucceeded: true };
};

const returnToHand: OperationHandler<"RETURN_TO_HAND" | "MOVE_TO_HAND"> = ({ state, events }, operation) => {
  let operationSucceeded = true;
  operationSucceeded = operation.cardIds.every((id) => {
    const owner = state.cards[id]?.owner;
    if (owner === undefined) return false;
    const player = state.players[owner];
    if (player.hand.includes(id)) return false;
    return operation.kind === "MOVE_TO_HAND" || (!player.deck.includes(id) && !player.rushDeck.includes(id));
  });
  if (operationSucceeded) {
    const moved = [...attachmentClosure(state, operation.cardIds)];
    state = moveCardsToOwnerHandsV2(state, operation.cardIds);
    events.push({ type: "CARDS_RETURNED_TO_HAND", cardIds: moved, ...(operation.kind === "MOVE_TO_HAND" && operation.sourceCardId ? { sourceCardId: operation.sourceCardId } : {}) });
  }
  return { state, operationSucceeded };
};

export const departuresOperations = {
  RETREAT({ state, events, effectSourceCardId, input }, operation) {
    let operationSucceeded = true;
    if (operation.fromZone === "void") {
      // Moving back from VOID never counts as leaving the field or discarding.
      const sourceCardId = operation.sourceCardId ?? effectSourceCardId;
      state = moveCardsToOwnerZoneV2(state, operation.cardIds, "retreat");
      events.push({ type: "CARDS_RETREATED", cardIds: [...operation.cardIds], reason: "effect", fromFieldCardIds: [], ...(sourceCardId ? { sourceCardId } : {}) });
      return { state, operationSucceeded: true };
    }
    const fromFieldCardIds: CardInstanceIdV2[] = [];
    const directAttachmentCardIds: CardInstanceIdV2[] = [];
    const fromFieldZones: Record<CardInstanceIdV2, FieldZoneV2> = {};
    operationSucceeded = operation.cardIds.every(id => {
      const location = fieldLocationV2(state, id);
      if (location) {
        fromFieldCardIds.push(id);
        fromFieldZones[id] = location.zone;
        return true;
      }
      if (state.players.some(player => player.baseCards.includes(id))) {
        fromFieldCardIds.push(id);
        return true;
      }
      if (Object.values(state.attachments).some(cards => cards.includes(id))) {
        directAttachmentCardIds.push(id);
        return true;
      }
      return state.players.some(player => player.baseCovered.includes(id));
    });
    if (operationSucceeded) {
      const retreated = retreatClosureCardIdsV2(state, operation.cardIds);
      const followedAttachmentCardIds = followedAttachmentCardIdsV2(state, operation.cardIds);
      const controllers = retreatControllers(state, fromFieldCardIds);
      const fromFieldLevels = Object.fromEntries(fromFieldCardIds.map(id => [id, effectiveValueV2(state, id, "level")]));
      state = retreatCardsV2(state, operation.cardIds);
      const sourceCardId = operation.sourceCardId ?? effectSourceCardId;
      events.push({ type: "CARDS_RETREATED", cardIds: retreated, reason: "effect", fromFieldCardIds,
        ...(directAttachmentCardIds.length ? { directAttachmentCardIds } : {}), ...controllers, ...(fromFieldCardIds.length ? { fromFieldLevels } : {}), ...(sourceCardId ? { effectController: cardControllerV2(input, sourceCardId) ?? undefined } : {}), ...(Object.keys(fromFieldZones).length ? { fromFieldZones } : {}), ...(followedAttachmentCardIds.length ? { followedAttachmentCardIds } : {}), ...(sourceCardId ? { sourceCardId } : {}) });
    }
    return { state, operationSucceeded };
  },
  BANISH({ state, events, effectSourceCardId, input }, operation) {
    const cause = operation.sourceCardId ?? effectSourceCardId;
    const fromFieldCardIds = operation.cardIds.filter(id => fieldLocationV2(state, id) || state.players.some(p => p.baseCards.includes(id)));
    // 301.21.h / 301.45.d: the card enters VOID as its former type, then resets.
    const attachments = Object.values(state.attachments);
    const nonCharacterCardIds = operation.cardIds.filter(id =>
      state.players.some(p => p.baseCovered.includes(id)) || attachments.some(cards => cards.includes(id)));
    const origin = {
      ...(fromFieldCardIds.length ? { fromFieldCardIds, ...retreatControllers(state, fromFieldCardIds) } : {}),
      ...(nonCharacterCardIds.length ? { nonCharacterCardIds } : {}),
    };
    const fromRetreatCardIds = operation.cardIds.filter((id) => {
      const owner = state.cards[id]?.owner;
      return owner !== undefined && state.players[owner].retreat.includes(id);
    });
    const attached = operation.cardIds.flatMap((id) => state.attachments[id] ?? []);
    if (attached.length) {
      const retreated = retreatClosureCardIdsV2(state, attached);
      state = retreatCardsV2(state, attached);
      events.push({ type: "CARDS_RETREATED", cardIds: retreated, reason: "effect", followedAttachmentCardIds: retreated });
    }
    state = moveCardsToOwnerZoneV2(state, operation.cardIds, "void");
    events.push({ type: "CARDS_BANISHED", ...origin, cardIds: [...operation.cardIds], ...pruneOrigin(input, cause),
      ...(fromRetreatCardIds.length ? { fromRetreatCardIds } : {}) });
    return { state, operationSucceeded: true };
  },
  MOVE_TO_DECK_BOTTOM: moveToDeckEnd,
  MOVE_TO_DECK_TOP: moveToDeckEnd,
  RETURN_TO_HAND: returnToHand,
  MOVE_TO_HAND: returnToHand,
} satisfies Partial<OperationHandlers>;
