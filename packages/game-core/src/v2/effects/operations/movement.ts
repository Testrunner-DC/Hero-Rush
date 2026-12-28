import { baseCardCount } from "../baseCards";
import { retreatClosureCardIdsV2 } from "../attachmentClosure";
import { conflictsWithUniqueV2 } from "../keywords";
import { cardControllerV2, isAttachmentV2 } from "../../control";
import { battleBaseMoveIssue, movedBattleBasePlayer } from "../../battleBaseRules";
import { canMoveByEffect, fieldZoneOf } from "../selectors";
import type { GameStateV2 } from "../../model";

import type { OperationHandlers } from "./types";
import { removeFromAllPlayerZones, fieldLocationV2, coverCardV2 } from "./zones";

export const movementOperations = {
  MOVE_TO_BASE({ state, events }, operation) {
    let operationSucceeded = true;
    const owner = state.cards[operation.cardId]?.owner;
    const controller = operation.controller ?? owner;
    const isPlacement = owner !== undefined && !state.players.some((player) => Object.values(player.field).flat().includes(operation.cardId) || player.baseCards.includes(operation.cardId) || player.baseCovered.includes(operation.cardId));
    if (owner !== undefined && controller !== undefined && state.players[controller].baseCards.length + state.players[controller].baseCovered.length < 6) {
      const count = baseCardCount(state, controller);
      if (operation.face === "down") {
        const attached = retreatClosureCardIdsV2(state, state.attachments[operation.cardId] ?? []);
        state = coverCardV2(state, operation.cardId, controller);
        if (attached.length) events.push({ type: "CARDS_RETREATED", cardIds: attached, reason: "effect" });
      }
      else {
        const selected = new Set([operation.cardId]);
        const players = state.players.map((player, seat) => {
          const without = removeFromAllPlayerZones(player, selected);
          return seat === controller ? { ...without, baseCards: [...without.baseCards, operation.cardId] } : without;
        }) as GameStateV2["players"];
        state = { ...state, players };
      }
      events.push({ type: "CARDS_PLACED_IN_BASE", actor: controller, ...(baseCardCount(state, controller) <= count ? { sameBase: true as const } : {}), cardIds: [operation.cardId], face: operation.face, ...(operation.sourceCardId ? { sourceCardId: operation.sourceCardId } : {}) });
      if (operation.face === "up" && isPlacement && state.cards[operation.cardId]?.deckKind === "main") {
        state = { ...state, usage: { ...state.usage, enteredThisTurn: [...state.usage.enteredThisTurn, operation.cardId] } };
        events.push({ type: "CHARACTER_PLACED", actor: controller, cardId: operation.cardId, destination: "base", placementKind: "effect" });
      }
    } else operationSucceeded = false;
    return { state, operationSucceeded };
  },
  PLACE_FIELD({ input, state, events }, operation) {
    let operationSucceeded = true;
    const owner = state.cards[operation.cardId]?.owner;
    const controller = operation.controller ?? owner;
    if (owner !== undefined && controller !== undefined && state.players[controller].field[operation.destination].length === 0) {
      const ownerPlayer = state.players[owner];
      const fromZone = ownerPlayer.hand.includes(operation.cardId) ? "hand"
        : ownerPlayer.retreat.includes(operation.cardId) ? "retreat"
          : ownerPlayer.void.includes(operation.cardId) ? "void"
            : ownerPlayer.baseCards.includes(operation.cardId) || ownerPlayer.baseCovered.includes(operation.cardId) ? "base"
              : ownerPlayer.deck.includes(operation.cardId) ? "deck"
                : Object.values(state.players).some((player) => Object.values(player.field).flat().includes(operation.cardId)) ? "field"
                  : Object.values(state.attachments).flat().includes(operation.cardId) ? "attachment"
                    : "unknown";
      const selected = new Set([operation.cardId]);
      const players = state.players.map((player, seat) => {
        const without = removeFromAllPlayerZones(player, selected);
        return seat === controller ? { ...without, field: { ...without.field, [operation.destination]: [operation.cardId] } } : without;
      }) as GameStateV2["players"];
      state = { ...state, players, usage: { ...state.usage, enteredThisTurn: [...state.usage.enteredThisTurn, operation.cardId] } };
      events.push({ type: "CARD_PLACED_FIELD_BY_EFFECT",
        ...(operation.sourceCardId && isAttachmentV2(input, operation.sourceCardId) ? { sourceWasAttachment: true as const } : {}),
        actor: controller, cardId: operation.cardId, destination: operation.destination, fromZone, ...(operation.contextValue !== undefined ? { contextValue: operation.contextValue } : {}), ...(operation.sourceCardId ? { sourceCardId: operation.sourceCardId } : {}) });
      events.push({ type: "CHARACTER_PLACED", actor: controller, cardId: operation.cardId, destination: operation.destination, placementKind: "effect" });
    } else operationSucceeded = false;
    return { state, operationSucceeded };
  },
  COVER({ state, events }, operation) {
    let operationSucceeded = true;
    const controller = cardControllerV2(state, operation.cardId);
    const alreadyInBase = controller !== null && state.players[controller].baseCards.includes(operation.cardId);
    if (controller !== null && (alreadyInBase || state.players[controller].baseCards.length + state.players[controller].baseCovered.length < 6)) {
      const attached = retreatClosureCardIdsV2(state, state.attachments[operation.cardId] ?? []);
      state = coverCardV2(state, operation.cardId, controller);
      if (attached.length) events.push({ type: "CARDS_RETREATED", cardIds: attached, reason: "effect" });
      events.push({ type: "CARDS_COVERED", cardIds: [operation.cardId] });
    } else operationSucceeded = false;
    return { state, operationSucceeded };
  },
  FLIP_BASE_FACE_UP({ state, events }, operation) {
    let operationSucceeded = true;
    const controller = cardControllerV2(state, operation.cardId);
    if (controller !== null && state.players[controller].baseCovered.includes(operation.cardId)
      && conflictsWithUniqueV2(state, controller, operation.cardId)) {
      // 301.22.d: a blocked flip reveals only this face, never a successful flip.
      operationSucceeded = false;
      events.push({ type: "CARDS_REVEALED", cards: [{ instanceId: operation.cardId, definitionId: state.cards[operation.cardId].definitionId }] });
    } else if (controller !== null && state.players[controller].baseCovered.includes(operation.cardId)) {
      const player = state.players[controller];
      const nextPlayer = { ...player, baseCovered: player.baseCovered.filter((id) => id !== operation.cardId), baseCards: [...player.baseCards, operation.cardId] };
      state = { ...state, players: controller === 0 ? [nextPlayer, state.players[1]] : [state.players[0], nextPlayer] };
      events.push({ type: "BASE_CARD_FLIPPED", actor: controller, cardId: operation.cardId });
    } else operationSucceeded = false;
    return { state, operationSucceeded };
  },
  MOVE_FIELD({ state, events }, operation) {
    let operationSucceeded = true;
    const { cardId, destination } = operation;
    const location = fieldLocationV2(state, cardId);
    if (!location || !canMoveByEffect(state, cardId) || state.players[location.controller].field[destination].length > 0) operationSucceeded = false;
    else {
      const { controller: actor, zone: from } = location;
      const player = state.players[actor];
      const updated = { ...player, field: { ...player.field, [from]: [], [destination]: [cardId] } };
      state = { ...state, players: actor === 0 ? [updated, state.players[1]] : [state.players[0], updated] };
      events.push({ type: "CARD_MOVED_BY_EFFECT", actor, cardId, from, destination });
    }
    return { state, operationSucceeded };
  },
  MOVE_BATTLE_BASE({ state, events }, operation) {
    let operationSucceeded = true;
    const { cardId, destination } = operation;
    const actor = cardControllerV2(state, cardId);
    const from = actor === null ? "base" : fieldZoneOf(state, actor, cardId) ?? "base";
    const move = { from, destination, cardId } as const;
    if (actor === null || battleBaseMoveIssue(state, actor, move, "effect")) {
      operationSucceeded = false;
    } else {
      const updated = movedBattleBasePlayer(state.players[actor], move);
      state = {
        ...state,
        players: actor === 0 ? [updated, state.players[1]] : [state.players[0], updated],
      };
      events.push({ type: "BATTLE_BASE_MOVED", actor, cardId, from, destination,
        ...(operation.sourceCardId ? { sourceCardId: operation.sourceCardId } : {}) });
    }
    return { state, operationSucceeded };
  },
} satisfies Partial<OperationHandlers>;
