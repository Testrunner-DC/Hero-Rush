import type { GameEventV2, GameStateV2, PlayerIndex } from "@hero-rush/game-core";

const PUBLIC_REPLAY_EVENT_TYPES = new Set<GameEventV2["type"]>([
  "ORDER_CHOSEN",
  "MULLIGAN_SUBMITTED",
  "BASE_DEPLOYED",
  "CHARACTER_SUMMONED",
  "CHARACTER_PLACED",
  "BATTLE_BASE_MOVED",
  "ACTION_PHASE_ENDED",
  "BATTLE_PHASE_STARTED",
  "BATTLE_LAYOUT_SUBMITTED",
  "ATTACK_DECLARED",
  "ATTACK_TARGET_REDIRECTED",
  "CHARACTER_BATTLE_RESOLVED",
  "BREACH_HIT",
  "BATTLE_PHASE_ENDED",
  "TURN_ENDED",
  "CARDS_REVEALED",
  "EFFECT_PRESENTED",
  "GAME_WON",
]);

type Deployment = Extract<GameEventV2, { type: "BASE_DEPLOYED" }>;
type Reveal = Extract<GameEventV2, { type: "CARDS_REVEALED" }>;
type Faces = Pick<Reveal, "type" | "presentationOnly"> & { cards: { definitionId: string }[] };
type WithoutSource<E> = E extends { sourceCardId?: string } ? Omit<E, "sourceCardId"> : never;
export type ReceiverEventV2 = GameEventV2 | Omit<Deployment, "cardId"> | WithoutSource<GameEventV2> | Faces;

// A reveal grants knowledge of a print, not a handle on its hand, deck or
// face-down position. Rebuild both levels instead of spreading the payload.
export function dressEvent(event:GameEventV2,state:GameStateV2):GameEventV2{
  const print=(id:string,base:string)=>{
    const c=state.cards?.[id];
    return c?.definitionId===base?c.artworkId??base:base;
  };
  if(event.type==="EFFECT_PRESENTED")return {...event,definitionId:print(event.sourceCardId,event.definitionId)};
  if(event.type==="CARDS_REVEALED")return {...event,cards:event.cards.map(c=>({...c,definitionId:print(c.instanceId,c.definitionId)}))};
  return event;
}
function facesOnly(event: Reveal): Faces {
  return {
    type: event.type, ...(event.presentationOnly ? { presentationOnly: true } : {}),
    cards: event.cards.map(({ definitionId }) => ({ definitionId })),
  };
}

function publicDeployment({ actor, drawnCount }: Deployment): Omit<Deployment, "cardId"> {
  return { type: "BASE_DEPLOYED", actor, drawnCount };
}

type Hidden = (id: string) => boolean;

// A single command may expose, move and hide the same card. Project the
// entire batch against its committed zones, including earlier nested IDs.
function maskReferences(event: GameEventV2, hidden: Hidden): GameEventV2 {
  const mask = (id: string) => hidden(id) ? "" : id;
  const target = (item: Extract<GameEventV2, { type: "ATTACK_DECLARED" }>["target"]) =>
    item.kind === "character" ? { ...item, cardId: mask(item.cardId) } : item;
  const omitHiddenKeys = <T>(map: Record<string, T>) =>
    Object.fromEntries(Object.entries(map).filter(([id]) => !hidden(id)));
  switch (event.type) {
    case "CARDS_RETREATED": {
      const { directTargetId, fromFieldLevels: _levels, previousControllers, fromFieldZones, fromFieldCardIds, directAttachmentCardIds, followedAttachmentCardIds, ...rest } = event;
      return {
        ...rest, cardIds: event.cardIds.map(mask),
        ...(directTargetId && !hidden(directTargetId) ? { directTargetId } : {}),
        ...(previousControllers && { previousControllers: omitHiddenKeys(previousControllers) }),
        ...(fromFieldZones && { fromFieldZones: omitHiddenKeys(fromFieldZones) }),
        ...(fromFieldCardIds && { fromFieldCardIds: fromFieldCardIds.map(mask) }),
        ...(directAttachmentCardIds && { directAttachmentCardIds: directAttachmentCardIds.map(mask) }),
        ...(followedAttachmentCardIds && { followedAttachmentCardIds: followedAttachmentCardIds.map(mask) }),
      };
    }
    case "CARDS_BANISHED":
      return { ...event, cardIds: event.cardIds.map(mask),
        ...(event.nonCharacterCardIds && { nonCharacterCardIds: event.nonCharacterCardIds.map(mask) }),
        ...(event.previousControllers && { previousControllers: omitHiddenKeys(event.previousControllers) }),
        ...(event.fromFieldCardIds && { fromFieldCardIds: event.fromFieldCardIds.map(mask) }),
        ...(event.fromRetreatCardIds && { fromRetreatCardIds: event.fromRetreatCardIds.map(mask) }) };
    case "CARD_ATTACHED":
      return { ...event, cardId: mask(event.cardId), hostCardId: mask(event.hostCardId) };
    case "CHARACTER_SUMMONED":
      return { ...event, cardId: mask(event.cardId), paymentCardIds: event.paymentCardIds.map(mask) };
    case "ATTACK_DECLARED":
      return { ...event, attackerId: mask(event.attackerId), target: target(event.target) };
    case "ATTACK_TARGET_REDIRECTED":
      return { ...event, sourceCardId: mask(event.sourceCardId), attackerId: mask(event.attackerId), target: target(event.target),
        ...(event.previousTarget && { previousTarget: target(event.previousTarget) }) };
    case "CHARACTER_BATTLE_RESOLVED":
      return { ...event, attackerId: mask(event.attackerId), targetId: mask(event.targetId),
        winnerCardId: event.winnerCardId && mask(event.winnerCardId), defeatedCardIds: event.defeatedCardIds.map(mask) };
    case "BREACH_HIT":
      return { ...event, attackerCardId: mask(event.attackerCardId), rushCardId: mask(event.rushCardId) };
    default:
      if ("cardId" in event && hidden(event.cardId)) return { ...event, cardId: "" };
      if ("cardIds" in event && event.cardIds.some(hidden)) return { ...event, cardIds: event.cardIds.map(mask) };
      if ("attackerId" in event && hidden(event.attackerId)) return { ...event, attackerId: "" };
      return event;
  }
}

function hiddenFromOtherSeat(player: GameStateV2["players"][number]): Hidden {
  return id => player.baseCovered.includes(id) || player.hand.includes(id)
    || player.deck.includes(id) || player.rushDeck.includes(id);
}

// Archived public batches have no matching zone snapshot. Show actions,
// counts and faces without any persistent card handles.
export function publicReplayEventsV2(events: readonly GameEventV2[], state?: GameStateV2): ReceiverEventV2[] {
  const hidden = state ? state.players.map(hiddenFromOtherSeat) : [];
  const privateId: Hidden = id => !state || hidden.some(check => check(id));
  return events.filter(event => PUBLIC_REPLAY_EVENT_TYPES.has(event.type)).map(raw => {
    const event=state?dressEvent(raw,state):raw;
    if (event.type === "BASE_DEPLOYED") return publicDeployment(event);
    if (event.type === "CARDS_REVEALED") return facesOnly(event);
    const safe = maskReferences(event, privateId);
    if ("sourceCardId" in safe) {
      const { sourceCardId, ...presentation } = safe;
      return structuredClone(presentation);
    }
    return structuredClone(safe);
  });
}

// Keep authority, persistence and referee records intact. A hidden instance ID
// can link a face-down card to a previously revealed hand or deck position.
export function playerEventsV2(events: readonly GameEventV2[], seat: PlayerIndex, state: GameStateV2): ReceiverEventV2[] {
  const visible: ReceiverEventV2[] = [];
  const hidden = hiddenFromOtherSeat(state.players[seat === 0 ? 1 : 0]);
  for (const raw of events) {
    const event=dressEvent(raw,state);
    switch (event.type) {
      case "CARDS_REVEALED":
        visible.push(facesOnly(event));
        break;
      case "CARD_VALUE_CHANGED": {
        if (hidden(event.targetCardId)) break;
        visible.push(event);
        break;
      }
      case "BASE_DEPLOYED":
        visible.push(event.actor === seat ? event : publicDeployment(event));
        break;
      case "SUMMON_PAYMENT_REQUESTED":
      case "SUMMON_DESTINATION_REQUESTED":
      case "SUMMON_PAYMENT_CANCELLED":
      case "TRIGGER_ORDER_REQUESTED":
      case "TRIGGERS_ORDERED":
      case "OPTIONAL_EFFECT_REQUESTED":
      case "OPTIONAL_EFFECT_CHOSEN":
      case "EFFECT_TARGETS_REQUESTED":
      case "EFFECT_TARGETS_CANCELLED":
      case "DECK_CARDS_REORDERED":
      case "CARD_MOVED_TO_DECK_TOP":
      case "CARD_MOVED_TO_DECK_BOTTOM":
        if (event.actor === seat) visible.push(event);
        break;
      case "EFFECT_TARGETS_SELECTED":
        visible.push({ ...event, targetCardIds: [] });
        break;
      case "CARDS_PLACED_IN_BASE":
        if (event.face === "up" || event.actor === seat) visible.push(maskReferences(event, hidden));
        else visible.push({ type: event.type, actor: event.actor, face: "down", cardIds: event.cardIds.map(() => "") });
        break;
      case "CARDS_COVERED":
        visible.push({ ...event, cardIds: event.cardIds.map(id => state.players[seat].baseCovered.includes(id) ? id : "") });
        break;
      case "CARDS_RETURNED_TO_HAND":
        visible.push({ ...event, cardIds: event.cardIds.map(id => state.cards[id]?.owner === seat ? id : "") });
        break;
      // Grant keys embed source/target instance IDs. Clients only display
      // the resulting keyword or copied effect, never the bookkeeping key.
      case "KEYWORD_REMOVED":
        visible.push({ ...event, grantId: "" });
        break;
      case "KEYWORD_GRANTED":
        if (!hidden(event.targetCardId)) visible.push({ ...event, grantId: "" });
        break;
      case "CARD_EFFECTS_COPIED":
        if (!hidden(event.targetCardId)) visible.push({
          ...event, grantId: "", copiedFromCardId: hidden(event.copiedFromCardId) ? "" : event.copiedFromCardId,
        });
        break;
      // The presentation event is sufficient for both clients. Keep internal
      // queue IDs and usage bookkeeping in the authoritative record only.
      case "EFFECT_QUEUED":
      case "EFFECT_RESOLVED":
      case "END_TRIGGERS_PROCESSED":
      case "EFFECT_USE_MARKED":
        break;
      default:
        visible.push(maskReferences(event, hidden));
    }
  }
  // An otherwise public event (including selected targets, draws and movement)
  // can point back to the same hidden source as the presentation.
  return visible.map(event => {
    if (!("sourceCardId" in event) || !event.sourceCardId || !hidden(event.sourceCardId)) return event;
    const { sourceCardId, ...redacted } = event;
    return redacted;
  });
}
