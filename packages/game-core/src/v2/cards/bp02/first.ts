import type { EffectDefinitionV2 } from "../../effects/registry";
import { firstRed } from "./firstRed";
import { firstYellow } from "./firstYellow";
import { firstBlue } from "./firstBlue";
import { firstGreen } from "./firstGreen";

export const bpFirst: EffectDefinitionV2[] = [...firstRed, ...firstYellow, ...firstBlue, ...firstGreen];
