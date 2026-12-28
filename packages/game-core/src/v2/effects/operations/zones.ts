import { attachmentClosure, retreatClosureCardIdsV2 } from "../attachmentClosure";
import { cardControllerV2 } from "../../control";
import { fieldZoneOf } from "../selectors";
import { resetFieldStateV2 } from "../fieldState";
import type { GameStateV2, PlayerIndex, PlayerStateV2 } from "../../model";

// 301.47. A borrowed source may already be back with its owner when triggers run.
export function pruneOrigin(input: GameStateV2, sourceCardId?: string) {
  if (!sourceCardId) return {};
  const controller = cardControllerV2(input, sourceCardId);
  return controller !== null && controller !== input.cards[sourceCardId]?.owner
    ? { sourceCardId, effectController: controller } : { sourceCardId };
}

export function removeFromFieldAndBase(player: PlayerStateV2, cardIds: ReadonlySet<string>): PlayerStateV2 {
  return {
    ...player,
    baseCards: player.baseCards.filter((id) => !cardIds.has(id)),
    baseCovered: player.baseCovered.filter((id) => !cardIds.has(id)),
    field: {
      vanguard: player.field.vanguard.filter((id) => !cardIds.has(id)),
      flankLeft: player.field.flankLeft.filter((id) => !cardIds.has(id)),
      flankRight: player.field.flankRight.filter((id) => !cardIds.has(id)),
      rear: player.field.rear.filter((id) => !cardIds.has(id)),
    },
  };
}

export function followedAttachmentCardIdsV2(state: GameStateV2, cardIds: readonly string[]): string[] {
  const roots = new Set(cardIds);
  return retreatClosureCardIdsV2(state, cardIds).filter((id) => !roots.has(id));
}

export function removeFromAllPlayerZones(player: PlayerStateV2, cardIds: ReadonlySet<string>): PlayerStateV2 {
  const without = removeFromFieldAndBase(player, cardIds);
  return {
    ...without,
    deck: without.deck.filter((id) => !cardIds.has(id)),
    rushDeck: without.rushDeck.filter((id) => !cardIds.has(id)),
    hand: without.hand.filter((id) => !cardIds.has(id)),
    timeline: without.timeline.filter((id) => !cardIds.has(id)),
    retreat: without.retreat.filter((id) => !cardIds.has(id)),
    void: without.void.filter((id) => !cardIds.has(id)),
  };
}

// Only borrowed characters need an override once the card is back with its owner.
export function retreatControllers(state: GameStateV2, ids: readonly string[]) {
  const previousControllers: Record<string, PlayerIndex> = {};
  for (const id of ids) {
    const controller = cardControllerV2(state, id);
    if (controller !== null && controller !== state.cards[id]?.owner) previousControllers[id] = controller;
  }
  return Object.keys(previousControllers).length ? { previousControllers } : {};
}

export function retreatCardsV2(state: GameStateV2, cardIds: readonly string[]): GameStateV2 {
  const selected = attachmentClosure(state, cardIds);
  const players = state.players.map((player, seat) => {
    const without = removeFromAllPlayerZones(player, selected);
    const owned = [...selected].filter((id) => state.cards[id]?.owner === seat);
    return { ...without, retreat: [...without.retreat, ...owned.filter((id) => !without.retreat.includes(id))] };
  }) as GameStateV2["players"];
  const attachments = Object.fromEntries(
    Object.entries(state.attachments)
      .filter(([host]) => !selected.has(host))
      .map(([host, attached]) => [host, attached.filter((id) => !selected.has(id))])
      .filter(([, attached]) => attached.length > 0),
  );
  return resetFieldStateV2({ ...state, players, attachments }, selected);
}

export function moveCardsToOwnerZoneV2(state: GameStateV2, cardIds: readonly string[], zone: "retreat" | "void"): GameStateV2 {
  const selected = new Set(cardIds);
  const players = state.players.map((player, seat) => {
    const without = removeFromAllPlayerZones(player, selected);
    const owned = [...selected].filter((id) => state.cards[id]?.owner === seat);
    return { ...without, [zone]: [...without[zone], ...owned.filter((id) => !without[zone].includes(id))] };
  }) as GameStateV2["players"];
  const attachments = Object.fromEntries(
    Object.entries(state.attachments).map(([host, cards]) => [host, cards.filter((id) => !selected.has(id))]).filter(([, cards]) => cards.length > 0),
  );
  return resetFieldStateV2({ ...state, players, attachments }, selected);
}

export function moveCardsToOwnerHandsV2(state: GameStateV2, cardIds: readonly string[]): GameStateV2 {
  const selected = attachmentClosure(state, cardIds);
  const players = state.players.map((player, seat) => {
    const without = removeFromAllPlayerZones(player, selected);
    const owned = [...selected].filter((id) => state.cards[id]?.owner === seat);
    return { ...without, hand: [...without.hand, ...owned.filter((id) => !without.hand.includes(id))] };
  }) as GameStateV2["players"];
  const attachments = Object.fromEntries(
    Object.entries(state.attachments)
      .filter(([host]) => !selected.has(host))
      .map(([host, cards]) => [host, cards.filter((id) => !selected.has(id))])
      .filter(([, cards]) => cards.length > 0),
  );
  return resetFieldStateV2({ ...state, players, attachments }, selected);
}

export function fieldLocationV2(state: GameStateV2, cardId: string) {
  for (const controller of [0, 1] as const) {
    const zone = fieldZoneOf(state, controller, cardId);
    if (zone) return { controller, zone };
  }
  return null;
}

export function coverCardV2(state: GameStateV2, cardId: string, controller = cardControllerV2(state, cardId)): GameStateV2 {
  if (controller === null) return state;
  const attachments = state.attachments[cardId] ?? [];
  let next = attachments.length ? retreatCardsV2(state, attachments) : state;
  const selected = new Set([cardId]);
  const players = next.players.map((player, seat) => {
    const without = removeFromAllPlayerZones(player, selected);
    return seat === controller ? { ...without, baseCovered: [...without.baseCovered, cardId] } : without;
  }) as GameStateV2["players"];
  const nextAttachments = Object.fromEntries(Object.entries(next.attachments)
    .filter(([host]) => host !== cardId)
    .map(([host, ids]) => [host, ids.filter(id => id !== cardId)] as const)
    .filter(([, ids]) => ids.length));
  return resetFieldStateV2({ ...next, players, attachments: nextAttachments }, selected);
}
