import type { EffectDefinitionV2 } from "./registry";
import { eventOf } from "./selectors";

// Placement includes effects and summons. A summon-only filter must not match it.
export const sourcePlaced: NonNullable<EffectDefinitionV2["eventFilter"]> = (_state, _actor, source, context) =>
  eventOf(context, "CHARACTER_PLACED")?.cardId === source;
