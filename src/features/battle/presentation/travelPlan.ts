import { publicPower } from "./impactProfile";
import type { BattleViewV2, GameEventV2, PlayerIndex } from "@hero-rush/game-core";

export const CARD_STAGGER_MS = 105;
export type Stop = { seat: PlayerIndex; area: string; id?: string; host?: string };
export type Flight = { from: Stop; to: Stop; back: boolean; delay: number; power?: number; via?: Stop };

function locations(view: BattleViewV2) {
  const result = new Map<string, Stop>();
  const hosts = new Map(Object.entries(view.attachments ?? {}).flatMap(([host, ids])=>ids.map(id=>[id,host] as const)));
  for (const seat of [0, 1] as const) {
    const player = view.players[seat];
    const areas = { hand: player.hand, base: [...player.baseCards, ...player.baseCovered],
      attached: player.attached ?? [], retreat: player.retreat, void: player.void, ...player.field };
    for (const [area, cards] of Object.entries(areas)) {
      for (const { instanceId: id } of cards) result.set(id, { area, seat, id, ...(area==="attached" && {host:hosts.get(id)}) });
    }
  }
  return result;
}

// Only match instances visible in both projections. When a hand is hidden,
// use the public pile counts and anonymous backs, never a positional hand ID.
export function travelPlan(before: BattleViewV2, after: BattleViewV2, events: readonly unknown[], sharedTable = false) {
  const flights: Flight[] = [];
  const shuffles: PlayerIndex[] = [];
  if (!before.players || !after.players || before.matchId !== after.matchId ||
    before.revision >= after.revision || (!sharedTable && before.viewer !== after.viewer && before.flow.kind !== "SETUP_MULLIGAN"))
    return { flights, shuffles };

  const prior = locations(before);
  const next = locations(after);
  const moved = new Set<string>();
  // Both hand and deck discards share a public event. Account for draws in
  // the same resolution before assigning anonymous backs to their origin.
  const deckLoss = before.players.map((player, seat) => player.deckCount - after.players[seat].deckCount);
  const discarded = new Set<string>();
  for (const e of events as readonly GameEventV2[]) {
    if (e?.type === "TURN_CARDS_DRAWN") deckLoss[e.actor] -= e.count;
    if (e?.type === "BASE_DEPLOYED") deckLoss[e.actor] -= e.drawnCount;
    if (e?.type === "CARDS_DISCARDED" || e?.type === "CARDS_DISCARDED_TO_LIMIT")
      for (const id of e.cardIds) discarded.add(id);
  }
  let drawDelay = 0;
  for (const [id, to] of next) {
    const from = prior.get(id);
    if (!from || from.area === to.area && from.seat === to.seat && from.host === to.host) continue;
    if (to.area === "retreat" && discarded.has(id)) continue;
    moved.add(id);
    const stack = to.area === "retreat" || to.area === "void" ? after.players[to.seat][to.area] : undefined;
    const buried = !!stack && stack[stack.length - 1]?.instanceId !== id;
    const decision = after.pendingDecision;
    const via = to.area==="retreat" && decision?.kind==="SUMMON_DESTINATION" &&
      decision.continuation.paymentCardIds?.includes(id) ? next.get(decision.continuation.cardId) : undefined;
    flights.push({ from, to, back: buried, delay: to.area === "retreat" ? 90 : 0, ...(via && {via}) });
  }

  for (const input of events) {
    const e = input as GameEventV2 | null;
    if (!e) continue;
    if (e.type === "CARDS_DISCARDED" || e.type === "CARDS_DISCARDED_TO_LIMIT") {
      for (const id of e.cardIds) {
        const to = next.get(id);
        if (!to || to.area !== "retreat" || moved.has(id)) continue;
        const seat = to.seat;
        const known = prior.get(id);
        const deck = e.type === "CARDS_DISCARDED" && !known && deckLoss[seat] > 0;
        if (deck) deckLoss[seat]--;
        const from = known ?? { seat, area: deck ? "deck" : "hand" };
        const pile = after.players[seat].retreat;
        flights.push({ from, to, back: !known || pile[pile.length - 1]?.instanceId !== id, delay: drawDelay });
        drawDelay = Math.min(600, drawDelay + CARD_STAGGER_MS);
        moved.add(id);
      }
      continue;
    }
    if (e.type === "CARD_MOVED_TO_DECK_TOP" || e.type === "CARD_MOVED_TO_DECK_BOTTOM") {
      const from = prior.get(e.cardId);
      if (from) flights.push({ from, to: { seat: e.actor, area: "deck" }, back: true, delay: 0 });
    }
    if ((e.type === "CHARACTER_SUMMONED" || (e.type === "CARD_PLACED_FIELD_BY_EFFECT" &&
      (e.fromZone === "deck" || e.fromZone === "hand"))) && !moved.has(e.cardId)) {
      const to = next.get(e.cardId);
      if (to) {
        const area = e.type === "CHARACTER_SUMMONED" ? "hand" : e.fromZone;
        flights.push({ from: { seat: e.actor, area }, to, back: true, delay: 0 });
        moved.add(e.cardId);
      }
    }
    if (e.type !== "TURN_CARDS_DRAWN" && e.type !== "BASE_DEPLOYED" && e.type !== "MULLIGAN_SUBMITTED") continue;
    const seat = e.actor;
    const deck = { seat, area: "deck" };
    const hand = { seat, area: "hand" };
    const player = after.players[seat];
    const count = e.type === "TURN_CARDS_DRAWN" ? e.count : e.type === "BASE_DEPLOYED" ? e.drawnCount : e.replacedCount;
    if (e.type === "MULLIGAN_SUBMITTED" && before.flow.kind === "SETUP_MULLIGAN") {
      if (count) shuffles.push(seat);
      const drawnAtStart = events.reduce<number>((total, event) => {
        const draw = event as GameEventV2 | null;
        return draw?.type === "TURN_CARDS_DRAWN" && draw.actor === seat ? total + draw.count : total;
      }, 0);
      const openingCount = Math.max(0, player.handCount - drawnAtStart);
      for (let i = 0; i < Math.min(openingCount, 6); i++) {
        const id = player.hand[i]?.instanceId;
        if (id) moved.add(id);
        flights.push({ from: { seat, area: "opening" }, to: id ? { ...hand, id } : hand, back: !id, delay: i * 45 });
      }
      continue;
    }
    if (e.type === "BASE_DEPLOYED" && !flights.some(f => f.from.area === "hand" && f.to.area === "base" && f.to.seat === seat)) {
      flights.push({ from: hand, to: { seat, area: "base" }, back: true, delay: 0 });
    }
    const exchange = e.type === "MULLIGAN_SUBMITTED" && count > 0;
    if (exchange) {
      shuffles.push(seat);
      flights.push({ from: hand, to: deck, back: true, delay: 0 });
    }
    const fresh = player.hand.filter(card => !prior.has(card.instanceId) && !moved.has(card.instanceId));
    for (let i = 0; i < Math.min(count, 6); i++) {
      const id = fresh[i]?.instanceId;
      if (id) moved.add(id);
      flights.push({ from: deck, to: id ? { ...hand, id } : hand, back: !id,
        delay: (exchange ? 300 : e.type === "BASE_DEPLOYED" ? 230 : before.flow.kind === "SETUP_MULLIGAN" ? 540 : drawDelay ? drawDelay + 180 : 0) + i * CARD_STAGGER_MS });
    }
  }
  // Use the destination projection for every public arrival, including the
  // opponent's summons whose flights start with an anonymous back.
  const batch = flights.slice(0, 10);
  for (const flight of batch) {
    const {area, seat, id} = flight.to;
    if (!id || !["hand","deck","void","retreat"].includes(flight.from.area)) continue;
    if (area !== "base" && !(area in after.players[seat].field)) continue;
    const power = publicPower(after, seat, id);
    if (power != null) flight.power = power;
  }
  return { flights: batch, shuffles };
}
