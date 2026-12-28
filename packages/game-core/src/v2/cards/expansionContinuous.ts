import { cardHasEffectIdentityV2 } from "../effects/copying";
import { fieldZones, hasFeature, opponentOf } from "../effects/selectors";
import { isCardEffectSuppressedV2, isCardProtectedFromLevelOneEffectV2 } from "../effects/suppression";
import type { GameStateV2, PlayerIndex } from "../model";

export function expansionPowerDelta(state: GameStateV2, target: string, actor: PlayerIndex, powerLoss: (n: number) => number) {
  const field = state.players[actor].field;
  const enemy = state.players[opponentOf(actor)];
  const live = (id: string | undefined, no: string) => id && cardHasEffectIdentityV2(state, id, no)
    && !isCardEffectSuppressedV2(state, id) && !isCardProtectedFromLevelOneEffectV2(state, target, id);
  let delta = 0;
  if (field.vanguard.includes(target)) {
    for (const wing of [field.flankLeft, field.flankRight]) if (live(wing[0], "BP02-037")) delta += 1000;
    if (state.activePlayer !== actor && live(field.rear[0], "PB02-021") && hasFeature(state, target, "蛛网")) delta += 1000;
  } else if (field.rear.includes(target)) {
    if (live(enemy.field.rear[0], "BP02-100")) {
      delta -= powerLoss(enemy.retreat.filter(id => hasFeature(state, id, "人类")).length * 500);
    }
  } else if (field.flankLeft.includes(target) || field.flankRight.includes(target)) {
    if (live(field.rear[0], "BP02-037")) delta += 500;
  } else return 0;
  if (live(target, "BP02-067") && fieldZones.some(zone => !enemy.field[zone].length)) delta += 2000;
  return delta;
}
