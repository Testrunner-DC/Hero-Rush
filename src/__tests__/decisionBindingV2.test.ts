import { describe, expect, it } from "vitest";
import type { BattleViewV2 } from "@hero-rush/game-core";
import { canSendDecision, decisionAnswer, decisionDraftKey } from "../features/battle/presentation/decisionBindingV2";
import { decisionDestinations, destinationIntent, effectSelectionAnswer, toggleEffectSelection } from "../features/battle/presentation/decisionPresentationV2";

type Decision = NonNullable<BattleViewV2["pendingDecision"]>;
const mixed: Extract<Decision, { kind: "EFFECT_TARGETS" }> = {
  kind: "EFFECT_TARGETS", actor: 1, id: "choice", min: 2, max: 2, prompt: "",
  choiceKind: "mixed", choices: ["hawk", "second", "zone:base", "zone:rear"],
  continuation: { kind: "RESUME_EFFECT_TARGETS", sourceCardId: "source", effectId: "move", activationFlow: "action" },
};
const card = {
  instanceId: "hawk", definitionId: "example", level: 3, effectiveLevel: 3, power: 1, effectivePower: 1,
  range: 1, effectiveRange: 1, keywords: [], gainedKeywords: [], effectIds: [],
};
const view = {
  matchId: "m1", revision: 3, stateHash: "hash", viewer: 1 as const, availableActions: ["ANSWER_DECISION"],
  pendingDecision: mixed, decisionCards: [{ ...card, destinationChoices: ["zone:base"] },
    { ...card, instanceId: "second", destinationChoices: ["zone:rear"] }],
};
const first = new Set(["hawk"]);

describe("decision drafts across authoritative projections", () => {
  it("preserves a draft across retransmission, candidate enumeration and translation", () => {
    const key = decisionDraftKey(view);
    const copy = structuredClone(view);
    copy.pendingDecision.choices.reverse();
    copy.pendingDecision.prompt = "选择角色";
    copy.decisionCards.reverse();
    expect(decisionDraftKey(copy)).toBe(key);
    expect(view.pendingDecision.choices[0]).toBe("hawk");
    expect(copy.pendingDecision.choices[0]).toBe("zone:rear");
  });

  it("resets on a new seat, position, step, constraint, payment or destination", () => {
    const key = decisionDraftKey(view);
    for (const update of [
      { matchId: "m2" }, { revision: 4 }, { viewer: 0 as const }, { stateHash: "rewound" },
      { pendingDecision: null }, { pendingDecision: { ...mixed, actor: 0 as const } },
      { pendingDecision: { ...mixed, min: 1 } }, { pendingDecision: { ...mixed, choices: ["hawk", "zone:base"] } },
      { pendingDecision: { ...mixed, choiceKind: "field_location" as const } },
      { decisionCards: [{ ...card, destinationChoices: ["zone:rear"] }, view.decisionCards[1]] },
      { decisionCards: [{ ...view.decisionCards[0], paymentValue: 2 }, view.decisionCards[1]] },
    ]) expect(decisionDraftKey({ ...view, ...update })).not.toBe(key);
  });

  it("retains deck order and split as distinct from an unordered choice set", () => {
    const d = { ...mixed, choiceKind: "deck_reorder" as const, min: 3, max: 3,
      choices: ["hawk", "second", "split:0", "split:1", "split:2"] };
    const next = { ...view, pendingDecision: d };
    expect(decisionDraftKey(next)).not.toBe(decisionDraftKey({ ...view,
      pendingDecision: { ...d, choices: ["second", "hawk", ...d.choices.slice(2)] } }));
    const ids = ["second", "hawk", "split:1"];
    const command = decisionAnswer(d, ids);
    ids.reverse();
    expect(command.cardIds).toEqual(["second", "hawk", "split:1"]);
    expect(canSendDecision(next, command, false)).toBe(true);
  });
});

describe("projected destination routing", () => {
  it("keeps mixed choices editable and offers only the selected card's own destinations", () => {
    expect(decisionDestinations(view, new Set())).toEqual([]);
    expect(decisionDestinations(view, first)).toEqual(["base"]);
    expect(destinationIntent(view, first, "rear")).toBeNull();
    const choice = destinationIntent(view, first, "base");
    expect(choice).toEqual({ type: "TOGGLE_CHOICE", choice: "zone:base" });
    if (choice?.type !== "TOGGLE_CHOICE") throw Error("Missing destination toggle");
    const selection = toggleEffectSelection(view, first, choice.choice);
    const answer = effectSelectionAnswer(view, selection);
    expect(answer).toEqual({ type: "ANSWER_DECISION", decisionId: mixed.id, cardIds: ["hawk", "zone:base"] });
    const changed = toggleEffectSelection(view, selection, "second");
    expect(effectSelectionAnswer(view, changed)).toBeNull();
    expect(decisionDestinations(view, changed)).toEqual(["rear"]);
  });

  it("answers a standalone effect location and a post-payment summon exactly once per intent", () => {
    const location = { ...mixed, choiceKind: "field_location" as const, min: 1, max: 1, choices: ["zone:rear"] };
    const summon: Decision = { kind: "SUMMON_DESTINATION", id: "summon", actor: 1, min: 1, max: 1,
      choices: ["zone:rear"], prompt: "", continuation: { kind: "RESUME_SUMMON_DESTINATION",
        cardId: "called", paymentCardIds: ["paid"], retreatedCardIds: ["paid"], summonKind: "action" } };
    for (const pendingDecision of [location, summon]) {
      const next = { ...view, pendingDecision };
      expect(destinationIntent(next, new Set(), "base")).toBeNull();
      expect(destinationIntent(next, new Set(), "rear")).toEqual({
        type: "ANSWER_DECISION", decisionId: pendingDecision.id, cardIds: ["zone:rear"],
      });
    }
  });

  it("blocks stale, foreign, duplicate and in-flight answers and respects cancellation permissions", () => {
    const command = decisionAnswer(mixed, ["hawk", "zone:base"]);
    expect(canSendDecision(view, command, false)).toBe(true);
    expect(canSendDecision(view, command, true)).toBe(false);
    expect(canSendDecision({ ...view, viewer: 0 }, command, false)).toBe(false);
    expect(canSendDecision({ ...view, availableActions: [] }, command, false)).toBe(false);
    expect(canSendDecision({ ...view, pendingDecision: null }, command, false)).toBe(false);
    expect(canSendDecision(view, { ...command, decisionId: "old" }, false)).toBe(false);
    for (const ids of [["hawk"], ["hawk", "hawk"], ["retired", "zone:base"]]) {
      expect(canSendDecision(view, decisionAnswer(mixed, ids), false)).toBe(false);
    }
    const cancel = { type: "CANCEL_EFFECT_TARGETS" as const, decisionId: mixed.id };
    expect(canSendDecision(view, cancel, false)).toBe(false);
    expect(canSendDecision({ ...view, availableActions: [cancel.type] }, cancel, false)).toBe(true);
  });
});
