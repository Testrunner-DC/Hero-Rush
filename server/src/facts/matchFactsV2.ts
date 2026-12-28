import { createHash } from "node:crypto";
import type {
  AcceptedJournalEntryV2,
  GameEventV2,
  GameStateV2,
  PlayerIndex,
} from "@hero-rush/game-core";

export const MATCH_FACT_SCHEMA_VERSION_V2 = 1 as const;
export const MATCH_OUTBOX_SCHEMA_VERSION_V2 = 1 as const;

export type MatchFinishReasonV2 =
  | "game_rule"
  | "surrender"
  | "disconnect_timeout"
  | "action_timeout"
  | "recovery_timeout";

export interface MatchFactPlayerV2 {
  seat: PlayerIndex;
  userId: string;
  displayName: string;
  firstPlayer: boolean;
  deckSnapshot: { mainDeck: string[]; rushDeck: string[] };
  deckHash: string;
}

export interface CardUsageFactV2 {
  seat: PlayerIndex;
  cardNo: string;
  action: "deploy" | "summon" | "move" | "attack" | "effect" | "keyword";
  count: number;
}

export interface MatchFactV2 {
  schemaVersion: typeof MATCH_FACT_SCHEMA_VERSION_V2;
  matchId: string;
  mode: "casual" | "ranked" | "private";
  rulesetVersion: string;
  engineVersion: string;
  cardDataVersion: string;
  players: [MatchFactPlayerV2, MatchFactPlayerV2];
  winnerSeat: PlayerIndex | null;
  finishReason: MatchFinishReasonV2;
  finalRevision: number;
  finalStateHash: string;
  turnCount: number;
  acceptedCommandCount: number;
  cardUsage: CardUsageFactV2[];
  finishedAt: string;
}

export interface MatchOutboxEventV2 {
  schemaVersion: typeof MATCH_OUTBOX_SCHEMA_VERSION_V2;
  eventId: string;
  topic: "match.finished.v2";
  aggregateId: string;
  fact: MatchFactV2;
  createdAt: string;
}

export interface FinalizeMatchRecordV2 {
  matchId: string;
  winnerSeat: PlayerIndex | null;
  reason: MatchFinishReasonV2;
  finalState: GameStateV2;
  finalStateHash: string;
  fact: MatchFactV2;
  outbox: MatchOutboxEventV2;
}

export interface MatchFactBuildInputV2 {
  matchId: string;
  mode: MatchFactV2["mode"];
  players: [
    { userId: string; name: string; mainDeck: string[]; rushDeck: string[] },
    { userId: string; name: string; mainDeck: string[]; rushDeck: string[] },
  ];
  state: GameStateV2;
  stateHash: string;
  journal: AcceptedJournalEntryV2[];
  winnerSeat: PlayerIndex | null;
  reason: MatchFinishReasonV2;
  finishedAt?: string;
}

export function buildMatchFactV2(input: MatchFactBuildInputV2): MatchFactV2 {
  const usage = new Map<string, CardUsageFactV2>();
  for (const entry of input.journal) {
    const reference = commandCardReference(entry.command);
    if (!reference) continue;
    const cardNo = input.state.cards[reference.cardId]?.cardNo;
    if (!cardNo) continue;
    const key = `${entry.actor}:${cardNo}:${reference.action}`;
    const current = usage.get(key);
    if (current) current.count += 1;
    else usage.set(key, { seat: entry.actor, cardNo, action: reference.action, count: 1 });
  }
  const finishedAt = input.finishedAt ?? new Date().toISOString();
  return {
    schemaVersion: MATCH_FACT_SCHEMA_VERSION_V2,
    matchId: input.matchId,
    mode: input.mode,
    rulesetVersion: input.state.match.rulesetVersion,
    engineVersion: input.state.match.engineVersion,
    cardDataVersion: input.state.match.cardDataVersion,
    players: input.players.map((player, seat) => ({
      seat: seat as PlayerIndex,
      userId: player.userId,
      displayName: player.name,
      firstPlayer: input.state.firstPlayer === seat,
      deckSnapshot: { mainDeck: [...player.mainDeck], rushDeck: [...player.rushDeck] },
      deckHash: stableDeckHash(player.mainDeck, player.rushDeck),
    })) as [MatchFactPlayerV2, MatchFactPlayerV2],
    winnerSeat: input.winnerSeat,
    finishReason: input.reason,
    finalRevision: input.state.revision,
    finalStateHash: input.stateHash,
    turnCount: input.state.turnNumber,
    acceptedCommandCount: input.journal.length,
    cardUsage: [...usage.values()].sort((left, right) =>
      left.seat - right.seat || left.cardNo.localeCompare(right.cardNo) || left.action.localeCompare(right.action)),
    finishedAt,
  };
}

export function buildFinalizeMatchRecordV2(input: MatchFactBuildInputV2): FinalizeMatchRecordV2 {
  const fact = buildMatchFactV2(input);
  return {
    matchId: input.matchId,
    winnerSeat: input.winnerSeat,
    reason: input.reason,
    finalState: structuredClone(input.state),
    finalStateHash: input.stateHash,
    fact,
    outbox: {
      schemaVersion: MATCH_OUTBOX_SCHEMA_VERSION_V2,
      eventId: `match.finished.v2:${input.matchId}`,
      topic: "match.finished.v2",
      aggregateId: input.matchId,
      fact: structuredClone(fact),
      createdAt: fact.finishedAt,
    },
  };
}

export function stableDeckHash(mainDeck: readonly string[], rushDeck: readonly string[]): string {
  return createHash("sha256")
    .update(JSON.stringify({ mainDeck: [...mainDeck].sort(), rushDeck: [...rushDeck].sort() }))
    .digest("hex");
}

function commandCardReference(command: AcceptedJournalEntryV2["command"]): {
  cardId: string;
  action: CardUsageFactV2["action"];
} | null {
  switch (command.type) {
    case "DEPLOY_BASE": return { cardId: command.cardId, action: "deploy" };
    case "SUMMON_CHARACTER": return { cardId: command.cardId, action: "summon" };
    case "MOVE_BATTLE_BASE": return { cardId: command.cardId, action: "move" };
    case "DECLARE_ATTACK": return { cardId: command.attackerId, action: "attack" };
    case "ACTIVATE_EFFECT": return { cardId: command.sourceCardId, action: "effect" };
    case "ACTIVATE_KEYWORD": return { cardId: command.sourceCardId, action: "keyword" };
    default: return null;
  }
}

const PUBLIC_REPLAY_EVENT_TYPES = new Set<GameEventV2["type"]>([
  "MULLIGAN_SUBMITTED",
  "BASE_DEPLOYED",
  "CHARACTER_SUMMONED",
  "CHARACTER_PLACED",
  "BATTLE_BASE_MOVED",
  "ACTION_PHASE_ENDED",
  "BATTLE_PHASE_STARTED",
  "BATTLE_LAYOUT_SUBMITTED",
  "ATTACK_DECLARED",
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
function facesOnly(event: Reveal): Faces {
  return {
    type: event.type, ...(event.presentationOnly ? { presentationOnly: true } : {}),
    cards: event.cards.map(({ definitionId }) => ({ definitionId })),
  };
}

function publicDeployment({ actor, drawnCount }: Deployment): Omit<Deployment, "cardId"> {
  return { type: "BASE_DEPLOYED", actor, drawnCount };
}

export function publicReplayEventsV2(events: readonly GameEventV2[]): ReceiverEventV2[] {
  return events.filter(event => PUBLIC_REPLAY_EVENT_TYPES.has(event.type)).map(event => {
    if (event.type === "BASE_DEPLOYED") return publicDeployment(event);
    if (event.type === "CARDS_REVEALED") return facesOnly(event);
    // Archived batches have no zone snapshot and older hand effects have
    // no preceding reveal. Do not infer source visibility from the final board.
    if ("sourceCardId" in event) {
      const { sourceCardId, ...presentation } = event;
      return structuredClone(presentation);
    }
    return structuredClone(event);
  });
}

// Keep authority, persistence and referee records intact. A hidden instance ID
// can link a face-down card to a previously revealed hand or deck position.
export function playerEventsV2(events: readonly GameEventV2[], seat: PlayerIndex, state: GameStateV2): ReceiverEventV2[] {
  const visible: ReceiverEventV2[] = [];
  const other = state.players[seat === 0 ? 1 : 0];
  const hidden = (id: string) => other.baseCovered.includes(id) || other.hand.includes(id)
    || other.deck.includes(id) || other.rushDeck.includes(id);
  for (const event of events) {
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
        if (event.face === "up" || event.actor === seat) visible.push(event);
        else visible.push({ type: event.type, actor: event.actor, face: "down", cardIds: event.cardIds.map(() => "") });
        break;
      case "CARDS_COVERED":
        visible.push({ ...event, cardIds: event.cardIds.map(id => state.players[seat].baseCovered.includes(id) ? id : "") });
        break;
      case "CARDS_RETURNED_TO_HAND":
        visible.push({ ...event, cardIds: event.cardIds.map(id => state.cards[id]?.owner === seat ? id : "") });
        break;
      case "CARD_DETACHED":
        visible.push(hidden(event.cardId) ? { ...event, cardId: "" } : event);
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
        visible.push(event);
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
