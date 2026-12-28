import type { AtomicOperationV2, GameStateV2, PlayerIndex } from "../model";
import type { EffectDefinitionV2 } from "./registry";
import { effectTargetFilter } from "./targeting";
import { battleBaseDestinations, battleRoles, faceUpRoles, parseZone, zoneChoice } from "./selectors";

// The target may be on the other side. Always test the controller's base and field.
export function movableToBase(state: GameStateV2, controller: PlayerIndex) {
  return battleRoles(state, controller).filter(id => battleBaseDestinations(state, controller, id).includes("base"));
}

export function hasEffectMoveTarget(state: GameStateV2, actor: PlayerIndex, source: string) {
  const eligible = effectTargetFilter(state, source);
  return faceUpRoles(state, actor).some(id => battleBaseDestinations(state, actor, id).length > 0 && eligible(id));
}

export function movementTargeting(
  prompt = "选择 1 张角色及其战基移动目的地",
  invalid = "该角色不能向所选位置进行战基移动",
): Pick<EffectDefinitionV2, "destinationHint" | "targeting" | "validateTargets"> {
  return {
    destinationHint: "battle-base",
    targeting(state, actor) {
      const cards: string[] = [];
      const zones = new Set<string>();
      for (const id of faceUpRoles(state, actor)) {
        const destinations = battleBaseDestinations(state, actor, id);
        if (!destinations.length) continue;
        cards.push(id);
        for (const zone of destinations) zones.add(zoneChoice(zone));
      }
      return { choices: [...cards, ...zones], min: 2, max: 2, prompt, choiceKind: "mixed" };
    },
    validateTargets(state, actor, _source, selected) {
      const card = selected.find(id => !id.startsWith("zone:"));
      const zone = selected.find(id => id.startsWith("zone:"));
      if (selected.length !== 2 || !card || !zone) return "必须选择 1 张角色和 1 个目的地";
      return battleBaseDestinations(state, actor, card).includes(parseZone(zone)) ? null : invalid;
    },
  };
}

export function movementOperation(selected: readonly string[]): AtomicOperationV2 {
  return {
    kind: "MOVE_BATTLE_BASE", cardId: selected.find(id => !id.startsWith("zone:"))!,
    destination: parseZone(selected.find(id => id.startsWith("zone:"))!),
  };
}
