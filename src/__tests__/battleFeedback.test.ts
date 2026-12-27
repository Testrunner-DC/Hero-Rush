import { cuts } from "../features/battle/presentation/battleSound";
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { battleCue } from "../features/battle/presentation/battleCues";
import { feedbackDefaults, parseFeedback } from "../hooks/useBattleFeedback";
import type { BattleViewV2 } from "@hero-rush/game-core";

const frame = { combat: null, viewer: 1, status: "playing", winner: null } as const;
const cue = (...events: unknown[]) => battleCue(events, frame, frame, false);

describe("battle feedback", () => {
  it("uses only projected seats for closed deployment, even when a draw occurs", () => {
    expect(cue({ type: "BASE_DEPLOYED", actor: 0, cardId: "private" }, { type: "TURN_CARDS_DRAWN", count: 1, actor: 0 }))
      .toEqual({ kind: "deploy", seat: 0, zone: "base" });
    expect(cue({ type: "BASE_DEPLOYED", actor: 0, drawnCount: 1 })).toEqual({ kind: "deploy", seat: 0, zone: "base" });
    expect(cue(null, {}, { type: "PRIORITY_PASSED" }, { type: "TURN_CARDS_DRAWN", count: 0 })).toBeUndefined();
  });

  it("selects a single cue for a placement and its trigger chain", () => {
    expect(cue({ type: "CHARACTER_PLACED", cardId: "a", actor: 1, destination: "rear" },
      { type: "EFFECT_PRESENTED", actor: 1, sourceCardId: "b" }, { type: "TURN_ENDED", nextActor: 0 }))
      .toEqual({ kind: "summon", seat: 1, card: "a", zone: "rear" });
  });

  it("keeps the last combat zone for a defeated target and prioritizes a breach", () => {
    const before = { ...frame, combat: { target: { seat: 0, zone: "vanguard" } } } as BattleViewV2;
    const hit = { type: "CHARACTER_BATTLE_RESOLVED", targetId: "removed" };
    expect(battleCue([hit], before, frame, false)).toMatchObject({ kind: "hit", seat: 0, zone: "vanguard" });
    expect(battleCue([hit, { type: "BREACH_HIT", defender: 0 }], before, frame, false))
      .toEqual({ kind: "breach", seat: 0, zone: "vanguard" });
  });

  it("only marks the transition to finished, from the viewer's perspective", () => {
    const end = { ...frame, status: "finished" as const, winner: 0 as const };
    expect(battleCue([], frame, end, false)?.kind).toBe("loss");
    expect(battleCue([], frame, end, true)?.kind).toBe("win");
    expect(battleCue([], end, end, false)).toBeUndefined();
  });

  it("keeps local mute, reduced motion and zero volume, rejecting malformed settings", () => {
    expect(parseFeedback("{")).toEqual(feedbackDefaults);
    expect(parseFeedback('{"sound":"false","volume":101,"motion":1}')).toEqual(feedbackDefaults);
    const quiet = { sound: false, volume: 0, motion: false };
    expect(parseFeedback(JSON.stringify(quiet))).toEqual(quiet);
  });

  it("keeps a single small mono sprite with 24 fade-to-zero cuts", () => {
    const wav = readFileSync("src/features/battle/presentation/arena.wav");
    expect(wav.length).toBeLessThan(448 * 1024);
    expect(wav.readUInt16LE(22)).toBe(1);
    expect(wav.readUInt32LE(24)).toBe(24000);
    let offset = 0;
    expect(Object.keys(cuts)).toHaveLength(24);
    for (const [start, duration] of Object.values(cuts)) {
      expect(Math.round(start * 24000)).toBe(offset);
      expect(wav.readInt16LE(44 + offset * 2)).toBe(0);
      offset += Math.round(duration * 24000);
      expect(wav.readInt16LE(42 + offset * 2)).toBe(0);
    }
    expect(wav.length).toBe(44 + 2 * offset);
  });
});
