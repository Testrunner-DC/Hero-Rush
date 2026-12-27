import { describe, expect, it } from "vitest";
import { reviewEffects } from "./catalog_effect_review.mjs";

const base = { tests: ["shared.test.ts"], ruleRefs: ["A", "B"] };
const manifest = ["A", "B"].map(cardNo => ({ ...base, cardNo, effectIds: ["shared"] }));
const capabilities = manifest.map(({ cardNo }) => ({
  ...base, ruleRefs: ["B", "A"], cardNo, identity: cardNo + ":shared", effectId: "shared", owner: "keyword-catalog",
}));
const item = { id: "X", code: "S", kind: "characters", reviewCandidates: ["A"] };
function run({ missing = [item], differences = [], exceptions = [], contracts = capabilities } = {}) {
  return reviewEffects({ missing, differences }, { exceptions, ambiguousGroups: [] }, manifest, { capabilities: contracts });
}

describe("offline catalog review", () => {
  it("keeps print warnings separate from effect ownership", () => {
    const result = run({ missing: [{ ...item, ambiguous: true }], exceptions: [{ id: "X", issues: ["rarity"] }] });
    expect(result.series.S).toMatchObject({ single: 1, printFlags: 1 });
    expect(result.rows[0].prints).toEqual(["ambiguous", "rarity"]);
    expect(result.rows[0].candidates[0].effects[0].owner).toBe("keyword-catalog");
  });

  it("keeps different reference numbers even when they share one ability", () => {
    const result = run({ missing: [{ ...item, reviewCandidates: ["B", "A"] }] });
    expect(result.rows[0].review).toBe("multiple");
    expect(result.rows[0].candidates.map(x => x.id)).toEqual(["A", "B"]);
  });

  it("blocks candidates with mismatched rules, missing tests, missing owners or conflicting sources", () => {
    for (const changes of [{ ruleRefs: ["A"] }, { tests: [] }, { owner: "unresolved" }]) {
      expect(run({ contracts: [{ ...capabilities[0], ...changes }] }).rows[0].review).toBe("blocked");
    }
    expect(run({ contracts: [] }).rows[0].review).toBe("blocked");
    expect(run({ exceptions: [{ id: "A", issues: ["stats"] }] }).rows[0].review).toBe("blocked");
    expect(() => run({ contracts: [...capabilities, capabilities[0]] })).toThrow(/Duplicate/);
  });

  it("prioritizes source conflicts and separates unmatched characters from other types", () => {
    const missing = [item, { ...item, id: "Y" }, { ...item, id: "Z", reviewCandidates: [] }, { ...item, id: "W", kind: "other", reviewCandidates: [] }];
    const result = run({ missing, differences: [{ id: "X" }], exceptions: [{ id: "Y", issues: ["type"] }] });
    expect(result.rows.map(x => x.review)).toEqual(["conflict", "conflict", "unmatched", "other"]);
  });
});
