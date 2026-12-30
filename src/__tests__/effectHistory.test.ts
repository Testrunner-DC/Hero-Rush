import { describe, expect, it } from "vitest";
import { effectRegistrySnapshotV2, type VisibleCardV2 } from "@hero-rush/game-core";
import { translator } from "../i18n/locale";
import { abilityCaption } from "../features/battle/presentation/abilityCaption";
import { effectBeats, openPrints, selectionOnly, pendingEffect, presentationEvents, statTrace } from "../features/battle/presentation/effectHistory";
import { effectView } from "./battleFixture";

const card: VisibleCardV2 = { instanceId: "role", definitionId: "A", power: 3500, effectivePower: 2500,
  level: 1, effectiveLevel: 1, range: 1, effectiveRange: 1, keywords: [], gainedKeywords: [], effectIds: [] };
const source = { ...card, instanceId: "source", definitionId: "B" };
const change = { type: "CARD_VALUE_CHANGED", sourceCardId: "source", valueType: "power", delta: -1000, targetCardId: "role" };
const presentation = { type: "EFFECT_PRESENTED", definitionId: "B", effectId: "flash-arrow", activation: "response", actor: 0 };

describe("public effect display", () => {
  it("uses a localized verb for each registered activation and distinguishes branches", () => {
    const actions = effectRegistrySnapshotV2().filter(def => def.activation);
    expect(actions.length).toBeGreaterThan(0);
    for (const locale of ["zh", "en", "th"] as const) {
      const t = translator(locale);
      for (const { effectId } of actions) expect(abilityCaption(effectId, t), effectId).toBeTruthy();
      expect(abilityCaption("base-discovery", t)).not.toEqual(abilityCaption("mutant-link", t));
      expect(abilityCaption("unknown", t)).toBeUndefined();
    }
  });

  it("retains all committed effects in order including those with masked source IDs", () => {
    const beats = effectBeats([{ type: "EFFECT_QUEUED", sourceCardId: "secret" },
      presentation, change, ...Array.from({ length: 7 }, (_, i) => ({
        ...presentation, sourceCardId: "source", effectId: "trigger" + i,
      })), change, { ...change, sourceCardId: "another" }]);
    expect(beats).toHaveLength(8);
    expect(beats[0].results).toEqual([]);
    expect(beats[7].effectId).toBe("trigger6");
    expect(beats[7].results).toEqual([change]);
    expect(JSON.stringify(beats)).not.toContain("secret");
  });

  it("uses only the current player's pending public source, never private choices", () => {
    const view = effectView({ id: "id", kind: "EFFECT_TARGETS", actor: 0, prompt: "", min: 1, max: 1,
      choices: ["role"], continuation: { kind: "RESUME_EFFECT_TARGETS", activationFlow: "turn_response",
      sourceCardId: "source", effectId: "flash-arrow" } });
    view.decisionCards = [source];
    view.players[0].hand = [source];
    view.players[1].baseCovered = [card];
    expect(openPrints(view).size).toBe(0);
    expect(pendingEffect(view)).toBeUndefined();
    view.players[0].hand = [];
    view.players[0].field.rear = [source];
    expect(pendingEffect(view)).toMatchObject({ definitionId: "B", activation: "response" });
    expect(pendingEffect({ ...view, viewer: 1 })).toBeUndefined();
  });

  it("suppresses only the latest matching step, even with intervening outcomes or another trigger", () => {
    const step = { id: "step", sourceCardId: "source", effectId: "pick", selectionOnly: true as const,
      precedingEffectId: "lead" };
    const view = effectView({ id: "pick", kind: "EFFECT_TARGETS", actor: 0, choices: ["role"], prompt: "", min: 1, max: 1,
      continuation: { kind: "RESUME_TRIGGER_EFFECT_TARGETS", effect: step } });
    const lead = { ...presentation, effectId: "lead", activation: "trigger", sourceCardId: "source" };
    const other = { ...lead, effectId: "another" };
    const events = [lead, lead, change, other];
    expect(selectionOnly(view)).toBe(true);
    expect(presentationEvents(events, view, false)).toEqual([lead, change, other]);
    expect(presentationEvents(events, view, true)).toEqual(events);
    expect(presentationEvents(events, { ...view, viewer: 1 }, false)).toEqual(events);
    for (const distinct of [{ ...lead, sourceCardId: "unrelated" }, { ...lead, sourceCardId: undefined }, { ...lead, actor: 1 }]) {
      expect(presentationEvents([distinct], view, false)).toEqual([distinct]);
    }
    const optional = effectView({ id: "offer", kind: "OPTIONAL_EFFECT", actor: 0, choices: ["resolve","skip"],
      min: 1, max: 1, prompt: "", continuation: { kind: "RESUME_OPTIONAL_EFFECT", effect: step } });
    expect(selectionOnly(optional)).toBe(false);
    expect(presentationEvents(events, optional, false)).toEqual([lead, change, other]);
    expect(presentationEvents([{ ...lead, confirmed: true }, other], view, false)).toEqual([other]);
  });

  it("does not guess a relationship from a nearby draw or a hand selection", () => {
    const view = effectView({ id: "pick", kind: "EFFECT_TARGETS", actor: 0, choices: ["role"], prompt: "", min: 1, max: 1,
      continuation: { kind: "RESUME_TRIGGER_EFFECT_TARGETS", effect: { id: "step", sourceCardId: "source", effectId: "pick" } } });
    view.players[0].hand = [card];
    const lead = { ...presentation, activation: "trigger", sourceCardId: "source" };
    const events = [lead, { type: "TURN_CARDS_DRAWN", actor: 0, count: 1, sourceCardId: "source" }];
    expect(selectionOnly(view)).toBe(false);
    expect(presentationEvents(events, view, false)).toEqual(events);
  });

  it("takes totals from the live projection and cuts off prior incarnations and turns", () => {
    const view = effectView();
    view.players[0].field.vanguard = [card];
    for (const boundary of [{ type: "CHARACTER_PLACED", cardId: "role" }, { type: "TURN_STARTED" },
      { type: "CARDS_COVERED", cardIds: ["role"] }]) {
      expect(statTrace(card, view, [change, change, boundary, change])).toEqual({
        changed: [["power", 3500, 2500]], recent: [change],
      });
    }
    view.players[0].field.vanguard = [];
    view.players[0].baseCovered = [card];
    expect(statTrace(card, view, [change])).toBeUndefined();
  });
});
