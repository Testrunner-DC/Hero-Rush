import { describe, expect, it } from "vitest";
import { boardInteraction, canAutoPass } from "../features/battle/presentation/boardInteractionV2";
import { dragMode, dropIntent } from "../features/battle/presentation/boardDrop";
import { effectView } from "./battleFixture";

describe("Board input boundaries", () => {
  it.each(["TURN_RESPONSE", "BATTLE_RESPONSE"] as const)("only offers an empty pass for our %s priority", kind => {
    const v = effectView();
    v.flow = { kind, actor: 1, priority: 0 };
    v.availableActions = ["PASS_PRIORITY"];
    expect(canAutoPass(v)).toBe(true);
    expect(canAutoPass({ ...v, viewer: 1 })).toBe(false);
    expect(canAutoPass({ ...v, status: "finished" })).toBe(false);
    expect(canAutoPass({ ...v, availableActions: [] })).toBe(false);
    expect(canAutoPass({ ...v, legalActions: [{ type: "SUMMON_CHARACTER", cardId: "a", destinations: ["rear"] }] })).toBe(false);
    expect(canAutoPass({ ...v, pendingDecision: { id: "d", actor: 0, kind: "MULLIGAN", min: 0, max: 6,
      choices: ["a"], continuation: { kind: "AFTER_MULLIGAN", nextActor: 1 } } })).toBe(false);
  });

  it("reserves only projected paid destinations and disambiguates a shared base", () => {
    const v = effectView();
    v.legalActions = [{ type: "DEPLOY_BASE", cardId: "a" },
      { type: "SUMMON_CHARACTER", cardId: "a", requiresPayment: true, destinations: ["base", "rear"] }];
    const board = boardInteraction(v);
    expect(dragMode(v, board, "a")).toBe("play");
    expect(dragMode(v, board, "unknown")).toBeUndefined();
    expect(dragMode({ ...v, status: "finished" }, board, "a")).toBeUndefined();
    const drop = (seat: 0 | 1, zone: "base" | "rear" | "vanguard") =>
      dropIntent(v, board, "play", "a", { seat, zone }, new Set(), false);
    expect(drop(0, "base")).toEqual({ kind: "reserve", zone: "base", choose: true });
    expect(drop(0, "rear")).toEqual({ kind: "reserve", zone: "rear", choose: false });
    expect(drop(0, "vanguard")).toBeNull();
    expect(drop(1, "rear")).toBeNull();
  });

  it("allows only an explicit breach hit and rejects friendly or unauthorized drops", () => {
    const v = effectView();
    v.legalActions = [{ type: "DECLARE_ATTACK", attackerId: "a", targets: [
      { kind: "breach", zone: "rear" }, { kind: "character", cardId: "b" },
    ] }];
    const drop = (seat: 0 | 1, breach: boolean, cardId?: string) =>
      dropIntent(v, boardInteraction(v), "attack", "a", { seat, zone: "rear", breach, cardId }, new Set(), false);
    expect(drop(1, false)).toBeNull();
    expect(drop(1, true)).toEqual({ kind: "breach", zone: "rear" });
    expect(drop(1, false, "b")).toEqual({ kind: "card", id: "b" });
    expect(drop(0, true, "b")).toBeNull();
    expect(drop(1, false, "c")).toBeNull();
  });
});
