import { describe, expect, it } from "vitest";
import { checkEffectBaseline, countEmbeddedDimensions, structureHash } from "../../scripts/effect_contract_baseline.mjs";

const dimensions = ["condition", "cost", "target", "resolution", "duration", "visibility"];

function capability(effectId, overrides = {}) {
  const contract = {
    identity: `TEST-001:${effectId}`,
    cardNo: "TEST-001",
    effectId,
    owner: "effect-registry",
    ruleRefs: ["301.15"],
    tests: ["fixtures.test.ts"],
    ...Object.fromEntries(dimensions.map((key) => [key, "none"])),
    dimensionSources: { ...Object.fromEntries(dimensions.map((key) => [key, "declared"])), ...overrides },
  };
  return { ...contract, structureHash: structureHash(contract) };
}

function baseline(...capabilities) {
  return {
    contractVersion: 1,
    changeId: "TEST-001",
    rulesetVersion: "1.04",
    embeddedDimensionCounts: countEmbeddedDimensions(capabilities),
    capabilities,
  };
}

describe("effect contract baseline", () => {
  it("prevents removing an identity from the baseline to erase its remaining work", () => {
    const before = baseline(capability("a", { target: "embedded" }), capability("b"));
    expect(checkEffectBaseline(JSON.stringify(before), baseline(capability("b")), true)).toEqual([
      "能力契约身份从当前实现消失：TEST-001:a",
    ]);
  });

  it("checks the nested registry snapshot and rejects relabeled fallback values", () => {
    const before = baseline(capability("a"));
    const { structureHash: _hash, ...row } = capability("a");
    for (const data of [
      { ...row, cost: "embedded-in-resolution" },
      { ...row, runtime: { identity: row.identity, semanticContract: { ...row, sources: row.dimensionSources, cost: "discard" } } },
    ]) {
      const payload = baseline({ ...data, structureHash: structureHash(data) });
      expect(checkEffectBaseline(JSON.stringify(before), payload, true)).toEqual([expect.stringContaining("TEST-001:a (cost)")]);
    }
  });

  it.each(dimensions)("rejects moving %s debt between identities even when the total is unchanged", (key) => {
    const before = baseline(capability("a", { [key]: "embedded" }), capability("b", { [key]: "derived" }));
    const after = baseline(capability("b", { [key]: "embedded" }), capability("a"));
    expect(after.embeddedDimensionCounts).toEqual(before.embeddedDimensionCounts);
    expect(checkEffectBaseline(JSON.stringify(before), after, true)).toEqual([
      `能力维度不得退化：TEST-001:b (${key} derived -> embedded)`,
    ]);
  });

  it("protects declared dimensions even if the overall embedded count decreases", () => {
    const before = baseline(capability("a", { cost: "embedded" }));
    const after = baseline(capability("a", { duration: "derived" }));
    expect(checkEffectBaseline(JSON.stringify(before), after, true)).toEqual([
      "能力维度不得退化：TEST-001:a (duration declared -> derived)",
    ]);
  });

  it("accepts unchanged debts, repayments and new capabilities without embedded dimensions", () => {
    const before = baseline(capability("a", { cost: "embedded", target: "embedded", duration: "derived" }));
    const after = baseline(capability("a", { cost: "embedded", target: "derived" }), capability("b", { target: "derived" }));
    expect(checkEffectBaseline(JSON.stringify(before), after, true)).toEqual([]);
  });

  it("rejects new embedded capabilities even when another capability repays its debt", () => {
    const before = baseline(capability("a", { cost: "embedded" }));
    const after = baseline(capability("a"), capability("b", { cost: "embedded" }));
    expect(checkEffectBaseline(JSON.stringify(before), after, true)).toEqual([
      "新增能力不得包含内嵌维度：TEST-001:b (cost)",
    ]);
  });

  it.each([null, "", "   ", "--strict"])("requires a change ID for writes (%s)", (changeId) => {
    const current = baseline(capability("a"));
    expect(checkEffectBaseline(JSON.stringify(current), { ...current, changeId }, true)).toEqual([
      "写入能力契约基线必须提供 --change-id",
    ]);
  });

  it("rejects malformed JSON and invalid baseline contents before allowing updates", () => {
    const current = baseline(capability("a"));
    const stale = baseline(capability("a"));
    stale.capabilities[0].condition = "changed";
    const invalid = [
      "{",
      "{}",
      JSON.stringify(baseline()),
      JSON.stringify(baseline(capability("a"), capability("a"))),
      JSON.stringify(baseline(capability("a", { cost: "unknown" }))),
      JSON.stringify(baseline(capability("a", { duration: undefined }))),
      JSON.stringify({ ...current, embeddedDimensionCounts: { ...current.embeddedDimensionCounts, cost: 1 } }),
      JSON.stringify(stale),
    ];
    for (const text of invalid) {
      for (const write of [true, false]) {
        expect(checkEffectBaseline(text, current, write)).toEqual([expect.stringContaining("能力契约基线损坏")]);
      }
    }
  });

  it("keeps ordinary checks strict for identity and structure changes without a change ID", () => {
    const previous = baseline(capability("a", { cost: "embedded" }), capability("b"));
    const text = JSON.stringify(previous);
    expect(checkEffectBaseline(text, { ...previous, changeId: null }, false)).toEqual([]);
    expect(checkEffectBaseline(text, baseline(capability("a"), capability("c")), false)).toEqual([
      "能力契约结构发生变化：TEST-001:a",
      "能力契约基线缺少身份：TEST-001:c",
      "能力契约身份从当前实现消失：TEST-001:b",
    ]);
  });
});
