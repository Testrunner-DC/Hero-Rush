import type { EffectDefinitionV2 } from "../../effects/registry";
import { bpSecondBase } from "./secondBase";
import { bpSecondLegion } from "./secondLegion";
import { bpSecondCombat } from "./secondCombat";

export const bpSecond: EffectDefinitionV2[] = [...bpSecondBase, ...bpSecondLegion, ...bpSecondCombat];
