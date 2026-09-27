import { describe, expect, it } from "vitest";
import {
  authoritativeEffectNameV2,
  buildAuthoritativeEffectLabelsV2,
} from "../features/battle/presentation/authoritativeEffectPresentationV2";

describe("authoritative effect presentation", () => {
  it("uses labels carried by confirmed server events", () => {
    const labels = buildAuthoritativeEffectLabelsV2([
      { type: "EFFECT_PRESENTED", sourceCardId: "card-1", effectId: "effect-1", effectLabel: "权威标签" },
      { type: "EFFECT_QUEUED", sourceCardId: "card-1", effectId: "effect-1" },
    ]);
    expect(authoritativeEffectNameV2(labels, "card-1", "effect-1", "测试卡")).toBe("「权威标签」");
  });

  it("does not infer rule labels when the authoritative event is absent", () => {
    expect(authoritativeEffectNameV2(new Map(), "card-1", "effect-1", "测试卡")).toBe("测试卡的效果");
  });
});
