import { describe, expect, it } from "vitest";
import { effectRegistrySnapshotV2, type VisibleCardV2 } from "@hero-rush/game-core";
import { translator } from "../i18n/locale";
import { abilityCaption } from "../features/battle/presentation/abilityCaption";
import { effectBeats, openPrints, pendingEffect, statTrace } from "../features/battle/presentation/effectHistory";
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
