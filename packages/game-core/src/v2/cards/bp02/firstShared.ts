import type { AtomicOperationV2, GameStateV2, PlayerIndex } from "../../model";
import type { EffectDefinitionV2 } from "../../effects/registry";
import { eventOf, useKey } from "../../effects/selectors";
import { effectiveValueV2 } from "../../effects/effectiveValues";
import { ready } from "./shared";

export function description(cardNo: string, effectId: string, label: string,
  sourceZones: EffectDefinitionV2["sourceZones"], cost: string, target: string, duration = "instant") {
  return { cardNo, effectId, label, sourceZones, ruleRefs: ["301.38", "304.1", "304.2"],
    contract: { cost, target, resolution: effectId, duration } };
}

export const level = (s: GameStateV2, card: string) => effectiveValueV2(s, card, "level");
export const wings = (s: GameStateV2, a: PlayerIndex) => [...s.players[a].field.flankLeft, ...s.players[a].field.flankRight];
export const called: EffectDefinitionV2["eventFilter"] = (_s, a, id, c) => {
  const e = eventOf(c, "CHARACTER_PLACED");
  return e?.actor === a && e.cardId === id && e.placementKind === "summon";
};
export const timeline: EffectDefinitionV2["eventFilter"] = (_s, a, _id, c) => eventOf(c, "BREACH_HIT")?.attacker === a;

export function activation(effect: string, mode: "action" | "response" = "action") {
  return { activation: mode, usage: "turn_once" as const,
    canActivate: (s: GameStateV2, _a: PlayerIndex, id: string) => ready(s, id, effect) };
}

// Numbered slots allow an additional activation to reopen one of the two uses.
export function twice(effect: string) {
  function slot(s: GameStateV2, id: string) {
    return [1, 2].find(i => !s.usage.effectUseKeysThisTurn.includes(useKey(id, effect, i)));
  }
  return {
    canActivate: (s: GameStateV2, _a: PlayerIndex, id: string) => !!slot(s, id),
    mark: (s: GameStateV2, id: string): AtomicOperationV2 => ({ kind:"MARK_EFFECT_USED", key:useKey(id, effect, slot(s, id)) }),
  };
}
