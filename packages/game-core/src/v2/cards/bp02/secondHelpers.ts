import type { AtomicOperationV2, GameStateV2, PlayerIndex } from "../../model";
import type { EffectContextV2 } from "../../effects/registry";
import { openFieldZones, parseFieldZone, zoneChoice } from "../../effects/selectors";
import { ifSuccessful } from "../../effects/combinations";
import { costAndTarget } from "../../effects/conditionalTargets";
import { conflictsWithUniqueV2 } from "../../effects/keywords";

type Candidates = (s: GameStateV2, a: PlayerIndex, id: string, c?: EffectContextV2) => string[];
// Triggers may resolve their first clause even when every battle slot is full (304.1.d).
export function payToReturn(costs: Candidates, cost: "BANISH" | "RETREAT", prompt: string,
  after?: (s: GameStateV2, id: string) => AtomicOperationV2) {
  return costAndTarget(costs, (s, a, id) => conflictsWithUniqueV2(s, a, id) ? [] : openFieldZones(s, a).map(zoneChoice),
    prompt, prompt + "及1个空战区", (s, _a, id, payment, zone) => {
      const first: AtomicOperationV2 = { kind: cost, cardIds: [payment], sourceCardId: id };
      return zone ? ifSuccessful(first,
        { kind: "PLACE_FIELD", cardId: id, destination: parseFieldZone(zone), sourceCardId: id },
        ...(after ? [after(s, id)] : [])) : [first];
    });
}
