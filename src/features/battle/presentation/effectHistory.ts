import type { BattleViewV2, GameEventV2, VisibleCardV2 } from "@hero-rush/game-core";

type Presented = Extract<GameEventV2, { type: "EFFECT_PRESENTED" }>;
export type EffectBeat = Omit<Presented, "sourceCardId"> & { sourceCardId?: string; results: Outcome[] };
type Change = Extract<GameEventV2, { type: "CARD_VALUE_CHANGED" }>;
type Outcome = Change | Extract<GameEventV2, {
  type: "KEYWORD_GRANTED" | "BATTLE_BASE_MOVED" | "TURN_CARDS_DRAWN" | "CARDS_RETREATED" | "CARDS_BANISHED"
}>;

// Closed hands and set cards must never become a reverse lookup for an
// historical ID. A committed hand effect gets its print from the event itself.
export function openPrints(view: BattleViewV2) {
  const prints = new Map<string, string>();
  for (const seat of view.players) {
    for (const cards of [...Object.values(seat.field), seat.baseCards, seat.attached, seat.retreat, seat.void]) {
      for (const card of cards) if (card.instanceId) prints.set(card.instanceId, card.definitionId);
    }
  }
  return prints;
}

// A player just confirmed this activation. Preserve the facts and resulting
// changes, but don't play the same source presentation back to that seat.
export function isOwnActivation(event: unknown, viewer: number): event is Presented {
  const e = event as Presented | undefined;
  return e?.type === "EFFECT_PRESENTED" && e.actor === viewer &&
    (e.activation === "action" || e.activation === "response" || e.confirmed === true);
}

// The receiver may strip sourceCardId and internal queue markers. Never infer
// future triggers or replay operations from EFFECT_QUEUED or surrounding text.
export function effectBeats(events: readonly unknown[]) {
  const beats: EffectBeat[] = [];
  let beat: EffectBeat | undefined;
  for (const input of events) {
    const event = input as GameEventV2;
    switch (event?.type) {
      case "EFFECT_PRESENTED":
        beat = undefined;
        if (event.definitionId && event.effectId && (event.actor === 0 || event.actor === 1)) {
          beat = { ...event, results: [] };
          beats.push(beat);
        }
        break;
      case "EFFECT_RESOLVED":
      case "TURN_ENDED":
      case "TURN_STARTED":
      case "ATTACK_DECLARED":
        beat = undefined;
        break;
      case "CARD_VALUE_CHANGED":
      case "KEYWORD_GRANTED":
      case "TURN_CARDS_DRAWN":
      case "BATTLE_BASE_MOVED":
      case "CARDS_RETREATED":
      case "CARDS_BANISHED":
        if (beat && event.sourceCardId && event.sourceCardId === beat.sourceCardId) beat.results.push(event);
    }
  }
  return beats;
}

export function pendingEffect(view: BattleViewV2) {
  const decision = view.pendingDecision;
  if (!decision || decision.actor !== view.viewer) return;
  if (decision.kind !== "EFFECT_TARGETS" && decision.kind !== "OPTIONAL_EFFECT") return;
  const c = decision.continuation;
  const active = c.kind === "RESUME_EFFECT_TARGETS" ? c : c.effect;
  const definitionId = openPrints(view).get(active.sourceCardId);
  if (!definitionId) return;
  const activation = c.kind !== "RESUME_EFFECT_TARGETS" ? "trigger" : c.activationFlow === "action" ? "action" : "response";
  const beat: EffectBeat = {
    type: "EFFECT_PRESENTED", activation, actor: decision.actor, definitionId, effectId: active.effectId,
    sourceCardId: active.sourceCardId, effectLabel: "", results: [],
  };
  return beat;
}

// Current totals always come from effective stats. The log may have rolled
// over, and some changes already expired or were replaced, so do not sum it.
export function statTrace(card: VisibleCardV2, view: BattleViewV2, events: readonly unknown[]) {
  const id = card.instanceId;
  if (!id || !view.players.some(p => [...Object.values(p.field), p.baseCards].some(cards =>
    cards.some(c => c.instanceId === id)))) return;
  const stats = [
    ["power", card.power, card.effectivePower],
    ["range", card.range, card.effectiveRange],
    ["level", card.level, card.effectiveLevel],
  ] as const;
  const changed = stats.filter(([, before, now]) => before !== now);
  const recent: Change[] = [];
  for (let i = events.length - 1; i >= 0 && recent.length < 3; i--) {
    const e = events[i] as GameEventV2;
    if (!e) continue;
    if (e.type === "TURN_STARTED" || e.type === "TURN_ENDED"
      || (e.type === "CHARACTER_PLACED" || e.type === "BASE_CARD_FLIPPED") && e.cardId === id
      || (e.type === "CARDS_COVERED" || e.type === "CARDS_RETREATED" || e.type === "CARDS_BANISHED"
        || e.type === "CARDS_RETURNED_TO_HAND") && e.cardIds.includes(id)) break;
    if (e.type === "CARD_VALUE_CHANGED" && e.targetCardId === id && e.delta) recent.push(e);
  }
  if (changed.length || recent.length || card.gainedKeywords.length) return { changed, recent };
}
