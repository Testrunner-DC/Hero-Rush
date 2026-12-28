import { baseCardCount } from "../baseCards";
import { retreatClosureCardIdsV2 } from "../attachmentClosure";
import { cardControllerV2 } from "../../control";
import { canMoveByEffect } from "../selectors";
import { resetFieldStateV2 } from "../fieldState";
import type { GameStateV2, PlayerStateV2 } from "../../model";

import type { OperationHandlers } from "./types";
import { removeFromAllPlayerZones, retreatCardsV2 } from "./zones";

export const attachmentsOperations = {
  ATTACH({ state, events }, operation) {
    let operationSucceeded = true;
    const hostIsFaceUp = state.players.some((player) => player.baseCards.includes(operation.hostCardId) || Object.values(player.field).flat().includes(operation.hostCardId));
    if (hostIsFaceUp && !Object.values(state.attachments).flat().includes(operation.hostCardId)) {
      // A former host becoming an attachment is no longer a character (301.25.l).
      const controller = cardControllerV2(state, operation.hostCardId)!;
      const count = baseCardCount(state, controller);
      const previousAttachmentCount = state.attachments[operation.hostCardId]?.length ?? 0;
      // 301.25.a: entering from outside the field is placement, rebinding is movement.
      const moving = state.players.some(player => player.baseCards.includes(operation.cardId)
        || player.baseCovered.includes(operation.cardId) || Object.values(player.field).some(ids => ids.includes(operation.cardId)))
        || Object.values(state.attachments).some(ids => ids.includes(operation.cardId));
      const followers = retreatClosureCardIdsV2(state, state.attachments[operation.cardId] ?? []);
      if (followers.length) {
        state = retreatCardsV2(state, followers);
        events.push({ type: "CARDS_RETREATED", reason: "effect", cardIds: followers, followedAttachmentCardIds: followers });
      }
      const selected = new Set([operation.cardId]);
      const players = state.players.map((player) => removeFromAllPlayerZones(player, selected)) as GameStateV2["players"];
      const attachments = Object.fromEntries(
        Object.entries(state.attachments).map(([host, cards]) => [host, cards.filter((id) => id !== operation.cardId)]),
      );
      attachments[operation.hostCardId] = [...(attachments[operation.hostCardId] ?? []), operation.cardId];
      state = { ...state, players, attachments };
      events.push({ type: "CARD_ATTACHED", previousAttachmentCount, ...(moving ? {} : { enteredFor: controller }), ...(baseCardCount(state, controller) > count ? { baseIncreaseActor: controller } : {}), cardId: operation.cardId, hostCardId: operation.hostCardId, ...(operation.sourceCardId ? { sourceCardId: operation.sourceCardId } : {}) });
    } else operationSucceeded = false;
    return { state, operationSucceeded };
  },
  DETACH({ state, events }, operation) {
    let operationSucceeded = true;
    const playerIndex = operation.destination === "hand" || operation.destination === "retreat"
      ? state.cards[operation.cardId]?.owner : cardControllerV2(state, operation.cardId);
    if (playerIndex != null) {
      const attached = Object.values(state.attachments).some((ids) => ids.includes(operation.cardId));
      const fieldDestination = (["vanguard", "flankLeft", "flankRight", "rear"] as const).find((zone) => zone === operation.destination);
      const capacity = operation.destination !== "base" || state.players[playerIndex].baseCards.length + state.players[playerIndex].baseCovered.length < 6;
      const destinationOpen = !fieldDestination || state.players[playerIndex].field[fieldDestination].length === 0;
      if (!attached || !capacity || !destinationOpen || !canMoveByEffect(state, operation.cardId)) {
        operationSucceeded = false;
      } else {
      const count = baseCardCount(state, playerIndex);
      const player = state.players[playerIndex];
      const destination = operation.destination;
      const nextPlayer: PlayerStateV2 = destination === "base"
        ? { ...player, baseCards: [...player.baseCards, operation.cardId] }
        : fieldDestination
          ? { ...player, field: { ...player.field, [fieldDestination]: [operation.cardId] } }
          : { ...player, [destination]: [...player[destination as "hand" | "retreat"], operation.cardId] };
      const players: GameStateV2["players"] = playerIndex === 0 ? [nextPlayer, state.players[1]] : [state.players[0], nextPlayer];
      const attachments = Object.fromEntries(
        Object.entries(state.attachments).map(([host, cards]) => [host, cards.filter((id) => id !== operation.cardId)]),
      );
      state = { ...state, players, attachments };
      if (destination === "hand" || destination === "retreat") state = resetFieldStateV2(state, new Set([operation.cardId]));
      events.push({ type: "CARD_DETACHED", ...(destination === "base" && baseCardCount(state, playerIndex) <= count ? { sameBase: true as const } : {}), cardId: operation.cardId, destination: operation.destination });
      }
    } else operationSucceeded = false;
    return { state, operationSucceeded };
  },
} satisfies Partial<OperationHandlers>;
