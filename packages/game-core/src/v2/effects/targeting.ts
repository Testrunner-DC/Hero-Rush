import type { GameStateV2, PlayerIndex } from "../model";
import type { EffectContextV2, EffectDefinitionV2 } from "./registry";
import { effectiveValueV2 } from "./effectiveValues";
import { isCardProtectedFromCharacterEffectV2 } from "./suppression";

type Targets = ReturnType<NonNullable<EffectDefinitionV2["targeting"]>>;

/** Apply 301.39.a before advertising a target. The acting source may have changed level. */
export function effectTargetFilter(state: GameStateV2, source: string) {
  const level = effectiveValueV2(state, source, "level");
  return (id: string) => !isCardProtectedFromCharacterEffectV2(state, id, source, level);
}

/** Shared by activation, trigger collection and rechecking a queued decision. */
export function normalizeEffectTargetsV2(
  state: GameStateV2, actor: PlayerIndex, source: string, definition: EffectDefinitionV2,
  requested: Targets, context?: EffectContextV2,
): Targets | null {
  const { min, max, choiceKind } = requested;
  const distinct = [...new Set(requested.choices)].filter(id => (choiceKind && choiceKind !== "card") || state.cards[id]);
  if (!Number.isInteger(min) || !Number.isInteger(max) || min < 0 || max < min || min > distinct.length) return null;
  // A conditional second choice is not required for every valid first choice.
  const capped = Math.min(max, distinct.length);
  if (definition.referenceOnly || !max || choiceKind === "deck_reorder" || choiceKind === "field_location") {
    return { ...requested, choices: distinct, max: capped };
  }
  const allowed = effectTargetFilter(state, source);
  const choices = distinct.filter(id => !state.cards[id] || allowed(id));
  if (choices.length === distinct.length && capped === max) return { ...requested, choices };
  if (!choices.length && definition.allowNoTargets) return { ...requested, choices, min: 0, max: 0 };
  if (choices.length < min) return null;
  const limit = Math.min(max, choices.length);
  // Removing one side of a pair can leave several choices but no legal answer
  // (two free zones and no movable role, for example). Check only changed sets.
  const validate = definition.validateTargets;
  if (validate) {
    if (limit === 2) {
      const usable = new Set<string>();
      let hasPair = false;
      for (const [index, id] of choices.entries()) {
        if (min <= 1 && !validate(state, actor, source, [id], context)) usable.add(id);
        for (const other of choices.slice(index + 1)) {
          if (!validate(state, actor, source, [id, other], context)) {
            usable.add(id);
            usable.add(other);
            hasPair = true;
          }
        }
      }
      if (usable.size < min) return null;
      return { ...requested, choices: choices.filter(id => usable.has(id)), max: hasPair ? 2 : Math.min(1, usable.size) };
    }
    const selection: string[] = [];
    const hasAnswer = (start: number): boolean => {
      if (selection.length >= min && !validate(state, actor, source, selection, context)) return true;
      if (selection.length === limit) return false;
      for (let i = start; i < choices.length; i++) {
        selection.push(choices[i]);
        if (hasAnswer(i + 1)) return true;
        selection.pop();
      }
      return false;
    };
    if (!hasAnswer(0)) return null;
  }
  return { ...requested, choices, max: limit };
}
