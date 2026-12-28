import { registerEffectV2, type EffectDefinitionV2 } from "../effects/registry";

import { redEffects } from "./sp01/red";
import { yellowEffects } from "./sp01/yellow";
import { blueEffects } from "./sp01/blue";
import { greenEffects } from "./sp01/green";

// Registry order determines trigger and replay order. Keep printed card order.
const definitions: EffectDefinitionV2[] = [...redEffects, ...yellowEffects, ...blueEffects, ...greenEffects];


export function registerPromoEffectsSp01V2(): void {
  for (const definition of definitions) registerEffectV2(definition);
}

export const PROMO_EFFECT_DEFINITIONS_SP01_V2: readonly EffectDefinitionV2[] = definitions;
