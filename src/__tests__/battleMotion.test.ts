import type { BattleViewV2 } from "@hero-rush/game-core";
import { describe, expect, it } from "vitest";
import { battleCue } from "../features/battle/presentation/battleCues";
import { allowBoardMotion, cardFrames, durationMs, locateMotion, type BoardMotion } from "../features/battle/presentation/battleMotion";

const before = {
  status: "playing", viewer: 1, winner: null,
  combat: {
    attacker: { seat: 1, cardId: "a", zone: "vanguard" },
    target: { kind: "character", cardId: "t", zone: "rear", seat: 0 },
  },
  players: [
    { field: { rear: [{ instanceId: "t" }] } },
    { field: { vanguard: [{ instanceId: "a" }] } },
  ],
} as BattleViewV2;
const after = { ...before, combat: null };
const cue = (...events: unknown[]) => battleCue(events, before, after, false);

describe("projected combat motion", () => {
  it("keeps device limits separate from settings and supports browsers without memory hints", () => {
    expect(allowBoardMotion(true, {})).toBe(true);
    expect(allowBoardMotion(true, { hardwareConcurrency: 2 })).toBe(false);
    expect(allowBoardMotion(true, { hardwareConcurrency: 8, deviceMemory: 2 })).toBe(false);
    expect(allowBoardMotion(true, { hardwareConcurrency: 4, deviceMemory: 4 })).toBe(true);
    expect(allowBoardMotion(false, { hardwareConcurrency: 8, deviceMemory: 8 })).toBe(false);
  });

  it("only animates the card face, preserving the button's hit area", () => {
    const face = {};
    const rect = () => ({ width: 200, height: 100, top: 0, left: 0 });
    const button = {
      dataset: { cardInstance: "card" }, getBoundingClientRect: rect,
      querySelector: (selector: string) => selector === "[data-card-face]" ? face : null,
    };
    const board = {
      getBoundingClientRect: rect, querySelector: () => ({ querySelectorAll: () => [] }),
      querySelectorAll: () => [button],
    } as unknown as HTMLElement;
    const result = locateMotion(board, { kind: "attack", seat: 0, card: "card" }, true);
    expect(result?.face).toBe(face);
    expect(result?.mark).toMatchObject({ x: 50, y: 50 });
  });

  it("uses only a local audio cue for projected choices and gives committed actions priority", () => {
    const request = { type: "SUMMON_PAYMENT_REQUESTED", actor: 1, cardId: "private" };
    expect(cue(request)).toEqual({ kind: "choice", seat: 1 });
    expect(cue({ ...request, actor: 0 })).toBeUndefined();
    expect(battleCue([request], before, after, true)).toBeUndefined();
    expect(cue(request, { type: "CHARACTER_SUMMONED", actor: 1 })?.kind).toBe("summon");
    expect(locateMotion({} as HTMLElement, cue(request)!, true)).toBeUndefined();
  });

  it("tracks the defeated attacker when the defender prevails", () => {
    expect(cue({ type: "CHARACTER_BATTLE_RESOLVED", targetId: "t", defeatedCardIds: ["a"] }))
      .toEqual({ kind: "hit", seat: 1, zone: "vanguard", card: "a" });
  });

  it("only shows both impact sites for two actual defeats", () => {
    const tie = { type: "CHARACTER_BATTLE_RESOLVED", targetId: "t", tied: true };
    expect(cue({ ...tie, defeatedCardIds: ["t", "a"] })).toMatchObject({
      seat: 1, card: "a", pairedHit: { seat: 0, card: "t", zone: "rear" },
    });
    expect(cue({ ...tie, defeatedCardIds: ["t"] })).toEqual({ kind: "hit", seat: 0, zone: "rear", card: "t" });
  });

  it("links only a projected stat change from the active source", () => {
    const effect = { type: "EFFECT_PRESENTED", actor: 1, sourceCardId: "a" };
    const change = { type: "CARD_VALUE_CHANGED", targetCardId: "t" };
    expect(cue(effect, change)).not.toHaveProperty("target");
    expect(cue(effect, { ...change, sourceCardId: "b" })).not.toHaveProperty("target");
    expect(cue({ ...change, sourceCardId: "a" }, effect)).toMatchObject({ kind: "effect", target: "t" });
  });

  it("targets the previous field slot for a retreat and never follows covered or paid cards", () => {
    const retreat = { type: "CARDS_RETREATED", reason: "effect", cardIds: ["t"] };
    expect(cue(retreat)).toEqual({ kind: "retreat", seat: 0, zone: "rear" });
    expect(cue({ ...retreat, reason: "summon_payment" })).toBeUndefined();
    expect(cue({ ...retreat, cardIds: ["private"] })).toBeUndefined();
  });

  it("reserves the barrier for a committed intercept and keeps resolution priority", () => {
    const block = { type: "KEYWORD_ACTIVATED", keyword: "intercept", sourceCardId: "t", actor: 0 };
    expect(cue({ ...block, keyword: "combo" })).toBeUndefined();
    expect(cue(block)).toEqual({ kind: "intercept", seat: 0, card: "t" });
    expect(cue(block, { type: "BREACH_HIT", defender: 0 })?.kind).toBe("breach");
  });

  it("separates attack preparation and impact, mirrors motion and returns to rest", () => {
    const frames = (kind: BoardMotion, self = true) => cardFrames({ kind, x: 0, y: 0, rotation: self ? 0 : 180 }, self)!;
    expect(frames("attack")[1].translate).toBe("0px 3px");
    expect(frames("attack")[2].translate).toBe("0px -6px");
    expect(frames("attack", false)[2].translate).toBe("0px 6px");
    const hit = frames("hit");
    expect(hit[1].translate).toBe(hit[2].translate);
    expect(Math.round((Number(hit[2].offset) - Number(hit[1].offset)) * durationMs.hit)).toBe(45);
    for (const kind of ["attack", "intercept", "hit", "summon", "deploy"] as const) {
      expect(frames(kind).slice(-1)[0]).toEqual({ translate: "0px 0px", scale: "1", offset: 1 });
    }
    expect(Math.max(...Object.values(durationMs))).toBeLessThanOrEqual(400);
  });
});
