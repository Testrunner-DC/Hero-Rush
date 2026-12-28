import { expect, it } from "vitest";
import { nearestOpponentV2, type MatchCriteriaV2 } from "../src/matchmaking/opponentSelectionV2.js";

const ranked = (rating: number, since = 0): MatchCriteriaV2 => ({ mode: "ranked", rating, since });
const available = () => true;

it("uses the longer wait, widening every ten seconds and removing the cap at one minute", () => {
  for (const [time, gap, index] of [
    [0, 150, 0], [9999, 151, -1], [10000, 250, 0], [10000, 251, -1],
    [59999, 651, -1], [60000, 1000, 0],
  ]) {
    const earlier = ranked(1000), later = ranked(1000 + gap, time);
    expect(nearestOpponentV2([earlier], later, time, available)).toBe(index);
    expect(nearestOpponentV2([later], earlier, time, available)).toBe(index);
  }
});

it("skips unavailable or mismatched sessions, preserving the earliest equal-distance opponent", () => {
  const queue = [{ mode: "casual" } as const, ranked(1000), ranked(880), ranked(1100), ranked(900)];
  expect(nearestOpponentV2(queue, ranked(1000), 0, other => other !== queue[1])).toBe(3);
  expect(nearestOpponentV2(queue, ranked(1000), 0, available)).toBe(1);
  expect(nearestOpponentV2(queue, { mode: "casual" }, 0, available)).toBe(0);
});
