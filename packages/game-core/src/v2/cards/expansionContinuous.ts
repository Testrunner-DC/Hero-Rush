import { baseCardCount } from "../effects/baseCards";
import { controlledFaceUpCardsV2 } from "../control";
import type { ContinuousGrant } from "../effects/continuousValues";
import { cardHasEffectIdentityV2 } from "../effects/copying";
import { battleFieldZonesV2 as fieldZones, hasFeature, opponentOf, zoneCardsV2 } from "../fieldSelectors";
import { isCardEffectSuppressedV2, isCardProtectedFromCharacterEffectV2 } from "../effects/suppression";
import type { GameStateV2, PlayerIndex } from "../model";

export function expansionPowerDelta(state: GameStateV2, target: string, actor: PlayerIndex, powerLoss: (n: number) => number, add: ContinuousGrant, effectiveLevel: (id: string) => number) {
  const field = state.players[actor].field;
  const enemy = state.players[opponentOf(actor)];
  const live = (id: string | undefined, no: string) => id && cardHasEffectIdentityV2(state, id, no)
    && !isCardEffectSuppressedV2(state, id) && !isCardProtectedFromCharacterEffectV2(state, target, id, effectiveLevel);
  if (field.vanguard.includes(target)) {
    // Ghost can be attached to an opposing host. Follow the host's controller.
    for (const source of controlledFaceUpCardsV2(state, opponentOf(actor))) {
      if (live(source, "BP02-034")) add(source, "BP02-034", 2000);
    }
    for (const source of zoneCardsV2(state, [...field.flankLeft, ...field.flankRight])) {
      if (live(source, "BP02-037")) add(source, "BP02-037", 1000);
    }
    if (state.activePlayer !== actor && hasFeature(state, target, "蛛网")) {
      for (const source of zoneCardsV2(state, field.rear)) if (live(source, "PB02-021")) add(source, "PB02-021", 1000);
    }
  } else if (field.rear.includes(target)) {
    for (const source of zoneCardsV2(state, enemy.field.rear)) {
      if (live(source, "BP02-100")) add(source, "BP02-100", -powerLoss(enemy.retreat.filter(id => hasFeature(state, id, "人类")).length * 500));
    }
  } else if (field.flankLeft.includes(target) || field.flankRight.includes(target)) {
    for (const source of zoneCardsV2(state, field.rear)) if (live(source, "BP02-037")) add(source, "BP02-037", 500);
  }
  // Caller checks the AUTO source is in battle. The following effects apply
  // to the card itself, even when it does not occupy a character slot.
  const { hand } = state.players[actor];
  if (actor !== state.activePlayer && hand.length <= 5 && live(target, "BP02-095")) add(target, "BP02-095", hand.length * 1000);
  if (live(target, "PB02-014")) {
    const count = baseCardCount(state, actor);
    if (count > 2) add(target, "PB02-014", count * 1000);
  }
  if (live(target, "BP02-067") && fieldZones.some(zone => !enemy.field[zone].length)) add(target, "BP02-067", 2000);
}
