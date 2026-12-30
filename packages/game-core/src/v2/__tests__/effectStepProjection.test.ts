import { describe, expect, it } from "vitest";
import { implementedEffectDefinitionsV2, getEffectV2 } from "../effects/registry";
import { playerDecision } from "../decisionVisibility";
import { fixture } from "./expansionFixture";

describe("owner-only step previews", () => {
  it("links every registered continuation to its own clause without exposing future decisions", () => {
    const { state, own, actor } = fixture();
    const sourceCardId = own.deck[0];
    const definitions = implementedEffectDefinitionsV2();
    const steps = definitions.filter(d => d.continuation || d.follows);
    expect(steps.length).toBeGreaterThanOrEqual(60);
    for (const d of definitions) {
      state.cards[sourceCardId].cardNo = d.cardNo;
      if (d.follows) {
        expect(d.follows).not.toBe(d.effectId);
        expect(getEffectV2(d.cardNo, d.follows), d.effectId).toBeTruthy();
      }
      if (!d.trigger || !d.targeting) continue;
      const effect = { id: "step", sourceCardId, effectId: d.effectId, controller: actor,
        optional: false, trigger: d.trigger, operations: [] };
      for (const seat of [0, 1] as const) {
        const decision = playerDecision(state, {
          id: "targets", kind: "EFFECT_TARGETS", actor: seat, choices: ["one"], min: 1, max: 1, prompt: "",
          continuation: { kind: "RESUME_TRIGGER_EFFECT_TARGETS", effect, remainingEffects: [effect] },
        });
        if (decision.kind !== "EFFECT_TARGETS") throw Error("Expected targets");
        const continued = seat === actor && !!(d.follows || d.continuation || d.optional);
        expect(decision.continuation, d.effectId).toEqual({
          kind: "RESUME_TRIGGER_EFFECT_TARGETS",
          effect: { id: "step", sourceCardId, effectId: d.effectId,
            ...(continued ? { selectionOnly: true } : {}),
            ...(seat === actor && d.follows ? { precedingEffectId: d.follows } : {}) },
        });
      }
    }
  });
});
