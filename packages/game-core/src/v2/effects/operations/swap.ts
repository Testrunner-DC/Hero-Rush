import { uniqueConflict, conflictsWithUniqueV2 } from "../keywords";
import { cardControllerV2, controlledFaceUpCardsV2, isAttachmentV2 } from "../../control";
import { canMoveByEffect } from "../selectors";
import { swapFieldStateV2 } from "../fieldState";
import type { GameStateV2 } from "../../model";

import type { OperationHandlers } from "./types";
import { fieldLocationV2 } from "./zones";

export const swapOperations = {
  SWAP_POSITIONS({ input, state, events, validationIssues, eventOffset }, operation) {
    let operationSucceeded = true;
    const [firstId, secondId] = operation.cardIds;
    const beforeSwap = state;
    let entering: string | undefined;
    const firstField = fieldLocationV2(state, firstId);
    const secondField = fieldLocationV2(state, secondId);
    const firstBase = state.players.findIndex(player => player.baseCards.includes(firstId));
    const secondBase = state.players.findIndex(player => player.baseCards.includes(secondId));
    const firstOwner = state.cards[firstId]?.owner;
    const secondOwner = state.cards[secondId]?.owner;
    const firstRetreat = firstOwner !== undefined && state.players[firstOwner].retreat.includes(firstId);
    const secondRetreat = secondOwner !== undefined && state.players[secondOwner].retreat.includes(secondId);
    const firstHand = firstOwner !== undefined && state.players[firstOwner].hand.includes(firstId);
    const secondHand = secondOwner !== undefined && state.players[secondOwner].hand.includes(secondId);
    const firstHost = Object.entries(state.attachments).find(([, cards]) => cards.includes(firstId))?.[0];
    const secondHost = Object.entries(state.attachments).find(([, cards]) => cards.includes(secondId))?.[0];
    // 301.18: cards already on the field move, incoming cards from off-field are placed.
    if (firstId === secondId || (!firstHand && !firstRetreat && !canMoveByEffect(state, firstId))
      || (!secondHand && !secondRetreat && !canMoveByEffect(state, secondId))) {
      operationSucceeded = false;
    } else if ((firstHand && secondHost) || (secondHand && firstHost)) {
      const incoming = firstHand ? firstId : secondId;
      const outgoing = firstHand ? secondId : firstId;
      const hostCardId = (firstHand ? secondHost : firstHost)!;
      const actor = state.cards[incoming].owner;
      if (cardControllerV2(state, hostCardId) !== actor) operationSucceeded = false;
      else {
        entering = incoming;
        state = { ...state, players: state.players.map((p, seat) => ({
          ...p, hand: [...p.hand.filter(id => id !== incoming), ...(seat === state.cards[outgoing].owner ? [outgoing] : [])],
        })) as GameStateV2["players"] };
        events.push({ type: "CARDS_RETURNED_TO_HAND", cardIds: [outgoing] },
          { type: "CARD_ATTACHED", previousAttachmentCount: beforeSwap.attachments[hostCardId]?.length ?? 0, enteredFor: actor, cardId: incoming, hostCardId, sourceCardId: operation.sourceCardId });
      }
    } else if (firstHost === secondId || secondHost === firstId) {
      const attachedId = firstHost === secondId ? firstId : secondId;
      const hostId = attachedId === firstId ? secondId : firstId;
      const hostField = hostId === firstId ? firstField : secondField;
      const seat = hostField?.controller ?? ([0, 1] as const).find((index) => state.players[index].baseCards.includes(hostId));
      if (seat === undefined) operationSucceeded = false;
      else {
        // Both cards are already on the field. The common swap below
        // exchanges their roles and preserves the attachment stack order.
        const player = state.players[seat];
        const updated = hostField
          ? { ...player, field: { ...player.field, [hostField.zone]: [attachedId] } }
          : { ...player, baseCards: player.baseCards.map((id) => id === hostId ? attachedId : id) };
        state = { ...state, players: seat === 0 ? [updated, state.players[1]] : [state.players[0], updated] };
        events.push(
          { type: "CARD_DETACHED", cardId: attachedId, destination: hostField?.zone ?? "base", swap: true },
          { type: "CARD_ATTACHED", previousAttachmentCount: beforeSwap.attachments[attachedId]?.length ?? 0, cardId: hostId, hostCardId: attachedId, ...(operation.sourceCardId ? { sourceCardId: operation.sourceCardId } : {}) },
        );
      }
    } else if (firstField?.controller === secondBase || secondField?.controller === firstBase) {
      // Simultaneous, including a full base. Neither role enters the field.
      const { controller: actor, zone } = (firstField ?? secondField)!;
      const [out, incoming] = firstField ? [firstId, secondId] : [secondId, firstId];
      const player = state.players[actor];
      const updated = { ...player, field: { ...player.field, [zone]: [incoming] },
        baseCards: player.baseCards.map(id => id === incoming ? out : id) };
      state = { ...state, players: actor === 0 ? [updated, state.players[1]] : [state.players[0], updated] };
      events.push(
        { type: "BATTLE_BASE_MOVED", actor, cardId: out, from: zone, destination: "base", swap: true },
        { type: "BATTLE_BASE_MOVED", actor, cardId: incoming, from: "base", destination: zone, swap: true },
      );
    } else if (firstField && secondField && firstField.controller === secondField.controller) {
      const actor = firstField.controller;
      const player = state.players[actor];
      const updated = { ...player, field: { ...player.field, [firstField.zone]: [secondId], [secondField.zone]: [firstId] } };
      state = { ...state, players: actor === 0 ? [updated, state.players[1]] : [state.players[0], updated] };
      events.push(
        { type: "CARD_MOVED_BY_EFFECT", actor, cardId: firstId, from: firstField.zone, destination: secondField.zone },
        { type: "CARD_MOVED_BY_EFFECT", actor, cardId: secondId, from: secondField.zone, destination: firstField.zone },
      );
    } else {
      const incomingId = (firstRetreat || firstHand) && (secondField || secondBase >= 0) ? firstId
        : (secondRetreat || secondHand) && (firstField || firstBase >= 0) ? secondId : null;
      const outgoingId = incomingId === firstId ? secondId : incomingId === secondId ? firstId : null;
      const outgoingField = outgoingId === firstId ? firstField : secondField;
      const incomingOwner = incomingId ? state.cards[incomingId]?.owner : undefined;
      const incomingFromHand = incomingId === firstId ? firstHand : incomingId === secondId ? secondHand : false;
      const destination = outgoingField?.zone ?? "base";
      const controller = outgoingField?.controller ?? (outgoingId === firstId ? firstBase : secondBase);
      if (!incomingId || !outgoingId || incomingOwner === undefined || incomingOwner !== controller) operationSucceeded = false;
      else {
        // This is simultaneous, not a normal return followed by placement.
        // The outgoing card alone leaves. Its attachments stay in the slot.
        entering = incomingId;
        const returnZone = incomingFromHand ? "hand" : "retreat";
        const players = state.players.map((player, seat) => {
          const returned = player[returnZone].filter(id => id !== incomingId);
          if (seat === state.cards[outgoingId].owner) returned.push(outgoingId);
          const next = { ...player, [returnZone]: returned };
          if (seat !== incomingOwner) return next;
          return destination === "base"
            ? { ...next, baseCards: player.baseCards.map(id => id === outgoingId ? incomingId : id) }
            : { ...next, field: { ...player.field, [destination]: [incomingId] } };
        }) as GameStateV2["players"];
        state = { ...state, players };
        if (incomingFromHand) events.push({ type: "CARDS_RETURNED_TO_HAND", cardIds: [outgoingId] });
        else events.push({ type: "CARDS_RETREATED", cardIds: [outgoingId], reason: "effect", fromFieldCardIds: [outgoingId], previousControllers: { [outgoingId]: incomingOwner }, ...(destination === "base" ? {} : { fromFieldZones: { [outgoingId]: destination } }) });
        const origin = operation.sourceCardId ? { sourceCardId: operation.sourceCardId } : {};
        events.push(destination === "base"
          ? { type: "CARDS_PLACED_IN_BASE", actor: incomingOwner, cardIds: [incomingId], face: "up", swap: true, ...origin }
          : { type: "CARD_PLACED_FIELD_BY_EFFECT",
              ...(operation.sourceCardId && isAttachmentV2(input, operation.sourceCardId) ? { sourceWasAttachment: true as const } : {}),
              actor: incomingOwner, cardId: incomingId, destination, fromZone: incomingFromHand ? "hand" : "retreat", ...origin });
        events.push({ type: "CHARACTER_PLACED", actor: incomingOwner, cardId: incomingId, destination, placementKind: "effect" });
      }
    }
    if (operationSucceeded) {
      state = swapFieldStateV2(state, firstId, secondId, entering);
      // Check the final set, so an outgoing UNIQUE does not block its own replacement.
      const conflict = operation.cardIds.some(id => {
        const actor = cardControllerV2(state, id);
        if (actor === null) return false;
        const faceUp = controlledFaceUpCardsV2(state, actor);
        return faceUp.includes(id) && conflictsWithUniqueV2(state, actor, id, faceUp);
      });
      if (conflict) {
        validationIssues.push(uniqueConflict);
        state = beforeSwap;
        events.length = eventOffset;
        operationSucceeded = false;
      }
    }
    return { state, operationSucceeded };
  },
} satisfies Partial<OperationHandlers>;
