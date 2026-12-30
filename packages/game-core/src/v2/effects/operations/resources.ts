import { signalCardV2 } from "../../cardSignals";
import { bonusOperations } from "./bonuses";
import { nextRandom } from "../../random";
import type { GameEventV2, GameStateV2, PlayerStateV2 } from "../../model";

import type { OperationHandlers } from "./types";
import { pruneOrigin, retreatCardsV2, moveCardsToOwnerZoneV2, coverCardV2 } from "./zones";

// Only explicit continuations carry a source. Never infer it from an unrelated discard.
function discardedEvent(operation: { sourceCardId?: string; contextValue?: number }, cardIds: string[]): GameEventV2 {
  if (!operation.sourceCardId || !cardIds.length) return { type: "CARDS_DISCARDED", cardIds };
  return { type: "CARDS_DISCARDED", cardIds, sourceCardId: operation.sourceCardId,
    ...(operation.contextValue !== undefined ? { contextValue: operation.contextValue } : {}) };
}


// Snapshot at the reveal atom, before later moves or draws change the hand.
function handOrigin(s: GameStateV2, ids: string[]) {
  const fromHandCardIds = ids.filter(id => s.players.some(p => p.hand.includes(id)));
  return fromHandCardIds.length ? { fromHandCardIds, handCounts: s.players.map(p => p.hand.length) as [number, number] } : {};
}

export const resourcesOperations = {
  DRAW({ state, events, effectSourceCardId }, operation) {
    let operationSucceeded = true;
    const player = state.players[operation.actor];
    const drawn = player.deck.slice(0, operation.count);
    const nextPlayer = { ...player, deck: player.deck.slice(drawn.length), hand: [...player.hand, ...drawn] };
    const players: GameStateV2["players"] = operation.actor === 0
      ? [nextPlayer, state.players[1]]
      : [state.players[0], nextPlayer];
    state = { ...state, players };
    // Only the automatic turn draw has no source. Some effects provide it on the queue entry.
    const sourceCardId = operation.sourceCardId ?? effectSourceCardId;
    events.push(signalCardV2({ type: "TURN_CARDS_DRAWN", actor: operation.actor, count: drawn.length, ...(sourceCardId ? { sourceCardId } : {}), ...(operation.contextValue !== undefined ? { contextValue: operation.contextValue } : {}) }, { drawn }));
    operationSucceeded = drawn.length === operation.count;
    return { state, operationSucceeded };
  },
  DISCARD({ state, events }, operation) {
    let operationSucceeded = true;
    const legal = operation.cardIds.every((id) => {
      const owner = state.cards[id]?.owner;
      return owner !== undefined && (state.players[owner].hand.includes(id) || state.players[owner].deck.includes(id));
    });
    operationSucceeded = legal;
    if (legal) {
      state = moveCardsToOwnerZoneV2(state, operation.cardIds, "retreat");
      events.push(discardedEvent(operation, [...operation.cardIds]));
    }
    return { state, operationSucceeded };
  },
  DISCARD_DECK_TOP({ state, events }, operation) {
    let operationSucceeded = true;
    const player = state.players[operation.actor];
    const discarded = player.deck.slice(0, operation.count);
    const nextPlayer = { ...player, deck: player.deck.slice(discarded.length), retreat: [...player.retreat, ...discarded] };
    state = { ...state, players: operation.actor === 0 ? [nextPlayer, state.players[1]] : [state.players[0], nextPlayer] };
    events.push(discardedEvent(operation, discarded));
    operationSucceeded = discarded.length === operation.count;
    return { state, operationSucceeded };
  },
  BANISH_RANDOM_COVERED(context, { actor, sourceCardId, bonusIfLevel }) {
    const { state, events } = context;
    const pool = state.players[actor].baseCovered;
    if (!pool.length) return { state, operationSucceeded: false };
    const next = nextRandom(state.randomState);
    const cardId = pool[Math.floor(next.value * pool.length)];
    const moved = { ...moveCardsToOwnerZoneV2(state, [cardId], "void"), randomState: next.state };
    events.push({ type: "CARDS_BANISHED", cardIds: [cardId], nonCharacterCardIds: [cardId], ...pruneOrigin(context.input, sourceCardId) });
    if (bonusIfLevel && moved.cards[cardId].level === bonusIfLevel.level) {
      const bonus = bonusOperations.GRANT_ACTIVATION({ ...context, state: moved },
        { kind: "GRANT_ACTIVATION", cardId: sourceCardId, effectId: bonusIfLevel.effectId });
      return { state: bonus.state, operationSucceeded: true };
    }
    return { state: moved, operationSucceeded: true };
  },
  BANISH_DECK_TOP({ state, events, input, effectSourceCardId }, operation) {
    let operationSucceeded = true;
    const player = state.players[operation.actor];
    const banished = player.deck.slice(0, operation.count);
    const nextPlayer = { ...player, deck: player.deck.slice(banished.length), void: [...player.void, ...banished] };
    state = { ...state, players: operation.actor === 0 ? [nextPlayer, state.players[1]] : [state.players[0], nextPlayer] };
    events.push({ type: "CARDS_BANISHED", cardIds: banished, ...pruneOrigin(input, operation.sourceCardId ?? effectSourceCardId) });
    operationSucceeded = banished.length === operation.count;
    return { state, operationSucceeded };
  },
  REVEAL_RANDOM_HAND({ state, events }, operation) {
    let operationSucceeded = true;
    const hand = [...state.players[operation.actor].hand];
    const selected: string[] = [];
    let randomState = state.randomState;
    while (selected.length < operation.count && hand.length > 0) {
      const next = nextRandom(randomState);
      randomState = next.state;
      selected.push(...hand.splice(Math.floor(next.value * hand.length), 1));
    }
    state = { ...state, randomState };
    events.push({ type: "CARDS_REVEALED", ...handOrigin(state, selected), cards: selected.map((instanceId) => ({ instanceId, definitionId: state.cards[instanceId].definitionId })), ...(operation.sourceCardId ? { sourceCardId: operation.sourceCardId } : {}) });
    operationSucceeded = selected.length === operation.count;
    return { state, operationSucceeded };
  },
  RETREAT_RANDOM_BASE_COVERED({ state, events, effectSourceCardId }, operation) {
    let operationSucceeded = true;
    const covered = [...state.players[operation.actor].baseCovered];
    if (covered.length === 0) operationSucceeded = false;
    else {
      const cardIds: string[] = [];
      let randomState = state.randomState;
      while (covered.length && cardIds.length < (operation.count ?? 1)) {
        const next = nextRandom(randomState);
        randomState = next.state;
        cardIds.push(...covered.splice(Math.floor(next.value * covered.length), 1));
      }
      state = { ...retreatCardsV2(state, cardIds), randomState };
      const sourceCardId = operation.sourceCardId ?? effectSourceCardId;
      events.push({ type: "CARDS_RETREATED", cardIds, reason: "effect", ...(sourceCardId ? { sourceCardId } : {}) });
      operationSucceeded = cardIds.length === (operation.count ?? 1);
    }
    return { state, operationSucceeded };
  },
  COVER_RANDOM_HAND({ state, events }, operation) {
    let operationSucceeded = true;
    const hand = state.players[operation.actor].hand;
    if (hand.length === 0 || state.players[operation.actor].baseCards.length + state.players[operation.actor].baseCovered.length >= 6) operationSucceeded = false;
    else {
      const next = nextRandom(state.randomState);
      const cardId = hand[Math.floor(next.value * hand.length)];
      state = { ...coverCardV2(state, cardId), randomState: next.state };
      events.push({ type: "CARDS_PLACED_IN_BASE", actor: operation.actor, cardIds: [cardId], face: "down", ...(operation.sourceCardId ? { sourceCardId: operation.sourceCardId } : {}) });
    }
    return { state, operationSucceeded };
  },
  REVEAL({ state, events }, operation) {
    events.push({ type: "CARDS_REVEALED", ...handOrigin(state, operation.cardIds), cards: operation.cardIds.map((instanceId) => ({ instanceId, definitionId: state.cards[instanceId].definitionId })), ...(operation.sourceCardId ? { sourceCardId: operation.sourceCardId } : {}) });
    return { state, operationSucceeded: true };
  },
  REORDER_DECK_CARDS({ state, events }, operation) {
    const inspected = new Set(operation.inspectedCardIds);
    const player = state.players[operation.actor];
    const nextPlayer: PlayerStateV2 = { ...player, deck: [...operation.topCardIds, ...player.deck.filter((id) => !inspected.has(id)), ...operation.bottomCardIds] };
    state = { ...state, players: operation.actor === 0 ? [nextPlayer, state.players[1]] : [state.players[0], nextPlayer] };
    events.push({ type: "DECK_CARDS_REORDERED", actor: operation.actor, topCardIds: [...operation.topCardIds], bottomCardIds: [...operation.bottomCardIds], ...(operation.sourceCardId ? { sourceCardId: operation.sourceCardId } : {}) });
    return { state, operationSucceeded: true };
  },
} satisfies Partial<OperationHandlers>;
