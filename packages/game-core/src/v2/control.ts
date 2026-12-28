import type { CardInstanceIdV2, GameEventV2, GameStateV2, PlayerIndex } from "./model";

/** The losing character may already be in its owner's retreat by trigger collection. */
export function battleControllerV2(
  state: GameStateV2, event: Extract<GameEventV2, { type: "CHARACTER_BATTLE_RESOLVED" }>, id: string,
) {
  if (event.attackingPlayer === undefined) return cardControllerV2(state, id);
  if (id === event.attackerId) return event.attackingPlayer;
  if (id === event.targetId) return event.attackingPlayer === 0 ? 1 : 0;
  return null;
}

/** An ability requiring entry into RETREAT also checks the card's actual destination. */
export function battleRetreatV2(
  state: GameStateV2, event: Extract<GameEventV2, { type: "CHARACTER_BATTLE_RESOLVED" }>, id: string,
) {
  return event.defeatedCardIds.includes(id) && !!state.cards[id]
    && state.players[state.cards[id].owner].retreat.includes(id);
}

export type EffectSourceZoneV2 = "hand" | "field" | "base" | "retreat" | "void" | "timeline" | "attachment";

/**
 * 场上卡牌由其所在场地的玩家控制；场外卡牌由拥有者控制。
 * 结附卡跟随宿主的控制者。拥有者始终保存在卡牌实例上，离场移动仍回拥有者区域。
 */
export function cardControllerV2(state: GameStateV2, cardId: CardInstanceIdV2): PlayerIndex | null {
  let attachments: [string, string[]][] | undefined;
  for (let depth = 0; ; depth++) {
    for (const seat of [0, 1] as const) {
      const player = state.players[seat];
      if (player.baseCards.includes(cardId) || player.baseCovered.includes(cardId) || Object.values(player.field).some((cards) => cards.includes(cardId))) return seat;
    }
    attachments ??= Object.entries(state.attachments);
    const host = attachments.find(([, cards]) => cards.includes(cardId))?.[0];
    if (!host) return state.cards[cardId]?.owner ?? null;
    // A malformed cycle must reach invariant validation instead of overflowing here.
    if (depth >= attachments.length) return null;
    cardId = host;
  }
}

/** 301.25.a/o: an attached card keeps its printed features, but is not a character. */
export function isAttachmentV2(state: GameStateV2, id: CardInstanceIdV2): boolean {
  return Object.values(state.attachments).some(ids => ids.includes(id));
}

export function controlledAttachmentsV2(state: GameStateV2, seat: PlayerIndex): CardInstanceIdV2[] {
  return Object.entries(state.attachments)
    .flatMap(([host, cards]) => cardControllerV2(state, host) === seat ? cards : []);
}

export function controlledFaceUpCardsV2(state: GameStateV2, seat: PlayerIndex): CardInstanceIdV2[] {
  const player = state.players[seat];
  return [...player.baseCards, ...Object.values(player.field).flat(), ...controlledAttachmentsV2(state, seat)];
}

/** 盖卡不具有可起动/触发的效果，因此不会返回 source zone。 */
export function effectSourceZoneV2(state: GameStateV2, controller: PlayerIndex, cardId: CardInstanceIdV2): EffectSourceZoneV2 | null {
  const player = state.players[controller];
  if (player.hand.includes(cardId)) return "hand";
  if (Object.values(player.field).some((cards) => cards.includes(cardId))) return "field";
  if (player.baseCards.includes(cardId)) return "base";
  if (player.retreat.includes(cardId)) return "retreat";
  if (player.void.includes(cardId)) return "void";
  if (player.timeline.includes(cardId)) return "timeline";
  const host = Object.entries(state.attachments).find(([, cards]) => cards.includes(cardId))?.[0];
  return host && cardControllerV2(state, host) === controller ? "attachment" : null;
}
