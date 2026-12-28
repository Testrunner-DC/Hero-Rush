import { registerEffectV2, type EffectDefinitionV2 } from "../effects/registry";

import { redEffects } from "./bp01/red";
import { yellowEffects } from "./bp01/yellow";
import { blueEffects } from "./bp01/blue";
import { greenEffects } from "./bp01/green";

// Registry order determines trigger and replay order. Keep printed card order.
const definitions: EffectDefinitionV2[] = [...redEffects, ...yellowEffects, ...blueEffects, ...greenEffects];


export function registerPromoEffectsBp01V2(): void { for (const definition of definitions) registerEffectV2(definition); }
export const PROMO_EFFECT_DEFINITIONS_BP01_V2: readonly EffectDefinitionV2[] = definitions;
