import type { AtomicOperationV2, GameStateV2, PlayerIndex } from "../model";
import type { EffectDefinitionV2 } from "./registry";
import { effectTargetFilter } from "./targeting";
import { pairedTargets } from "./combinations";

type Candidates = (s: GameStateV2, actor: PlayerIndex, source: string) => string[];
export const one = (choices: string[], prompt: string) => ({ choices, min: 1, max: 1, prompt });

// 304.1.d / 304.2.c. Where a second instruction has no legal target,
// the first can still resolve. Immunity counts as unavailability.
export function followUp(candidates: Candidates, prompt: string) {
  return (s: GameStateV2, a: PlayerIndex, source: string) => {
    const choices = candidates(s, a, source).filter(effectTargetFilter(s, source));
    return choices.length ? one(choices, prompt) : { choices, min: 0, max: 0, prompt };
  };
}

// Only use for disjoint groups when the first instruction cannot change
// the second group's eligibility. Otherwise reselect via a continuation.
export function costAndTarget(
  costs: Candidates, candidates: Candidates, costPrompt: string, prompt: string,
  operations: (s: GameStateV2, a: PlayerIndex, source: string, cost: string, target?: string) => AtomicOperationV2[],
): Required<Pick<EffectDefinitionV2, "condition" | "targeting" | "validateTargets" | "buildOperations">> {
  const available = (s: GameStateV2, a: PlayerIndex, source: string) =>
    candidates(s, a, source).filter(effectTargetFilter(s, source));
  const pair = pairedTargets((s, a, id) => [costs(s, a, id), available(s, a, id)], prompt, operations);
  return {
    condition: (s, a, id) => costs(s, a, id).length > 0,
    targeting: (s, a, id) => available(s, a, id).length
      ? pair.targeting(s, a, id) : one(costs(s, a, id), costPrompt),
    validateTargets: (s, a, id, ids) => available(s, a, id).length
      ? pair.validateTargets(s, a, id, ids) : ids.length === 1 && costs(s, a, id).includes(ids[0]) ? null : prompt,
    buildOperations: (s, a, id, ids) => ids.length === 1
      ? operations(s, a, id, ids[0]) : pair.buildOperations(s, a, id, ids),
  };
}
