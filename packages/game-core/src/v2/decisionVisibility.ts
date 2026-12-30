import { getEffectForCardInstanceV2 } from "./effects/registry";
import type { GameStateV2, PendingDecisionV2, PlayerIndex, QueuedEffectV2 } from "./model";

type EffectPreview = Pick<QueuedEffectV2, "id" | "sourceCardId" | "effectId"> & {
  /** Only the deciding seat needs to know this prompt continues a clause it already saw. */
  selectionOnly?: true;
  precedingEffectId?: string;
  noLegalTarget?: true;
};
type WithContinuation<K extends PendingDecisionV2["kind"], C> =
  Omit<Extract<PendingDecisionV2, { kind: K }>, "continuation"> & { continuation: C };
type DirectTargets = Extract<Extract<PendingDecisionV2, { kind: "EFFECT_TARGETS" }>["continuation"], { kind: "RESUME_EFFECT_TARGETS" }>;

// Players never need another effect's queued operations, trigger payload, or future choices.
export type PlayerDecisionV2 =
  | Exclude<PendingDecisionV2, { kind: "ORDER_TRIGGERS" | "OPTIONAL_EFFECT" | "EFFECT_TARGETS" }>
  | WithContinuation<"ORDER_TRIGGERS", { kind: "RESUME_TRIGGER_ORDER"; currentEffects: (EffectPreview & { optional?: true })[] }>
  | WithContinuation<"OPTIONAL_EFFECT", { kind: "RESUME_OPTIONAL_EFFECT"; effect: EffectPreview }>
  | WithContinuation<"EFFECT_TARGETS", DirectTargets | { kind: "RESUME_TRIGGER_EFFECT_TARGETS"; effect: EffectPreview }>;

export function opposingCovers(state: GameStateV2, actor: PlayerIndex) {
  return state.players[actor === 0 ? 1 : 0].baseCovered;
}

function preview({ id, sourceCardId, effectId }: QueuedEffectV2): EffectPreview {
  return { id, sourceCardId, effectId };
}

function currentStep(state: GameStateV2, actor: PlayerIndex, effect: QueuedEffectV2): EffectPreview {
  const step = preview(effect);
  if (actor !== effect.controller) return step;
  const def = getEffectForCardInstanceV2(state, effect.sourceCardId, effect.effectId);
  // A legal first operation can resolve on its own (304.1.d). Only the
  // controller sees whether the engine retained a target choice at this point.
  if (effect.optional && def?.targeting && !effect.targeting && def.targetingActor !== "opponent") {
    step.noLegalTarget = true;
  }
  if (def?.follows) step.precedingEffectId = def.follows;
  if (def?.follows || def?.continuation || (def?.optional && !effect.optional)) step.selectionOnly = true;
  return step;
}

export function playerDecision(state: GameStateV2, decision: PendingDecisionV2): PlayerDecisionV2 {
  switch (decision.kind) {
    case "ORDER_TRIGGERS":
      return { ...decision, choices: [...decision.choices], continuation: {
        kind: "RESUME_TRIGGER_ORDER", currentEffects: decision.continuation.currentEffects.map(effect =>
          effect.optional ? { ...preview(effect), optional: true as const } : preview(effect)),
      } };
    case "OPTIONAL_EFFECT":
      return { ...decision, choices: ["resolve", "skip"], continuation: {
        kind: "RESUME_OPTIONAL_EFFECT", effect: currentStep(state, decision.actor, decision.continuation.effect),
      } };
    case "EFFECT_TARGETS": {
      const covers = opposingCovers(state, decision.actor);
      const choices = decision.choices.map(id => {
        const index = covers.indexOf(id);
        return index < 0 ? id : "hidden:base:" + (index + 1);
      });
      const resume = decision.continuation;
      return { ...decision, choices, continuation: resume.kind === "RESUME_EFFECT_TARGETS"
        ? { ...resume } : { kind: resume.kind, effect: currentStep(state, decision.actor, resume.effect) } };
    }
    default: return structuredClone(decision);
  }
}

// Validate counts and duplicates on public tokens before resolving them.
// A hidden entity and any other unavailable ID must yield the same error.
export function resolvePlayerChoices(state: GameStateV2, actor: PlayerIndex, choices: string[]): string[] | null {
  const covers = opposingCovers(state, actor);
  const resolved: string[] = [];
  for (const choice of choices) {
    if (covers.includes(choice)) return null;
    if (!choice.startsWith("hidden:")) {
      resolved.push(choice);
      continue;
    }
    const match = /^hidden:base:([1-6])$/.exec(choice);
    const id = match && covers[Number(match[1]) - 1];
    if (!id) return null;
    resolved.push(id);
  }
  return resolved;
}
