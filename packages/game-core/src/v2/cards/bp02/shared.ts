import type { AtomicOperationV2, GameStateV2, PlayerIndex } from "../../model";
import type { EffectDefinitionV2 } from "../../effects/registry";
import { battleRoles, eventOf, opponentOf, useKey } from "../../effects/selectors";
import { turnModifier } from "../../effects/combinations";

export const field: EffectDefinitionV2["sourceZones"] = ["field", "base"];
export const enemyBattle = (s: GameStateV2, a: PlayerIndex) => battleRoles(s, opponentOf(a));
export const ready = (s: GameStateV2, id: string, effect: string) => !s.usage.effectUseKeysThisTurn.includes(useKey(id, effect));
export const mark = (id: string, effect: string): AtomicOperationV2 => ({ kind: "MARK_EFFECT_USED", key: useKey(id, effect) });
export const entry: NonNullable<EffectDefinitionV2["eventFilter"]> = (_s, a, id, c) => {
  const event = eventOf(c, "CHARACTER_PLACED");
  return event?.actor === a && event.cardId === id;
};
export const alliedEntry: EffectDefinitionV2["eventFilter"] = (_s, a, _id, c) => eventOf(c, "CHARACTER_PLACED")?.actor === a;

// Multiple placements or attacks may resolve during the same turn.
export const delta = (s: GameStateV2) => turnModifier("bp02:" + s.effects.resolvedEffectIds.length, "delta");
