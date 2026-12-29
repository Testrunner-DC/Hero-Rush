import { ORDER_FLIP_MS } from "@hero-rush/protocol";
import type { BattleViewV2, GameEventV2 } from "@hero-rush/game-core";

export const MULLIGAN_REVIEW_MS = 1500;
export const OPENING_COLLECTION_MS = 600;

export function practiceStepDelay(view: BattleViewV2, events: readonly GameEventV2[]) {
  if (view.flow.kind === "SETUP_ORDER") return ORDER_FLIP_MS + 850;
  if (events.some(event => event.type === "MULLIGAN_SUBMITTED" && event.actor === view.viewer && event.replacedCount > 0)) {
    return MULLIGAN_REVIEW_MS + OPENING_COLLECTION_MS + 250;
  }
  if (view.flow.kind === "SETUP_MULLIGAN" && view.revision === 1) return 1750;
  if (events.some(event => event.type === "ATTACK_DECLARED" || event.type === "BREACH_HIT" || event.type === "EFFECT_PRESENTED"
    || event.type === "TURN_ENDED" || event.type === "CHARACTER_SUMMONED" || event.type === "BASE_DEPLOYED")) return 1250;
  return 1000;
}
