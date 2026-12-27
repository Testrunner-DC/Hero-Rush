import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Card, CardDatabase } from "../../types/card";
import { cardCoverageReportV2, validateDeckCardPoolV2 } from "../index";

function card(id: string, cardNo: string): Card {
  return {
    id, card_no: cardNo, name: cardNo, card_type: 1, card_type_name: "角色卡", cost: 1, cost_name: "1",
    attribute: 1, attribute_name: "测试", attribute_color: "#000", pp_value: null, dp_value: null,
    power: "1000", signal_color: null, signal_color_text: null, feature: null, feature_text: null,
    effect: "测试效果", package: "TEST", package_short: "T", rarity: 1, rarity_code: "C",
    rarity_cn: "普通", rarity_color: "#000", image_url: `/cards/${id}.png`,
  };
}

describe("V2 M5 卡池准入", () => {
  it("英文能力标记优先于显示文案，空标记与缺少标记含义不同", () => {
    const cards: Card[] = [
      { ...card("A-C", "A"), abilityKinds: "TRIG", effect: "" },
      { ...card("A-UR", "A"), abilityKinds: "TRIG", effect: "   " },
      { ...card("B-C", "B"), abilityKinds: "", effect: "无效果" },
      { ...card("C-C", "C"), abilityKinds: "BLOCK", effect: "" },
      card("LEGACY", "LEGACY"),
      { ...card("OLD-BLANK", "OLD-BLANK"), effect: "   " },
      { ...card("RUSH", "RUSH"), card_type: 2, effect: " - " },
    ];
    const report = cardCoverageReportV2(cards, []);
    expect(report.totalCharacterCardNos).toBe(5);
    expect(report.effectCardNos).toBe(3);
    expect(report.missingCardNos).toEqual(["A", "C", "LEGACY"]);
    expect(report.admittedCardNos).toEqual(["B", "OLD-BLANK"]);
    expect(validateDeckCardPoolV2(cards.map(item => item.id), cards, [])).toEqual({
      ok: false, missingCardNos: ["A", "C", "LEGACY"],
    });
    expect(validateDeckCardPoolV2(["B-C", "OLD-BLANK", "RUSH"], cards, [])).toEqual({ ok: true });
  });

  it("现有角色卡按英文能力计数，切换或清空显示文案不改变覆盖和准入", () => {
    const { cards } = JSON.parse(readFileSync(new URL("../../../../../public/cards.json", import.meta.url), "utf8")) as CardDatabase;
    const ids = cards.filter(item => item.card_type === 1).map(item => item.id);
    const report = cardCoverageReportV2(cards);
    expect(report.totalCharacterCardNos).toBe(290);
    expect(report.effectCardNos).toBe(281);
    expect(report.implementedCardNos).toBe(281);
    expect(report.missingCardNos).toEqual([]);
    expect(report.admittedCardNos).toHaveLength(290);
    expect(validateDeckCardPoolV2(ids, cards)).toEqual({ ok: true });
    const translated = cards.map(item => item.card_type === 1
      ? { ...item, effect: item.abilityKinds === "" ? "No effect / ไม่มีเอฟเฟกต์" : "" }
      : item);
    expect(cardCoverageReportV2(translated)).toEqual(report);
    expect(validateDeckCardPoolV2(ids, translated, [])).toEqual(validateDeckCardPoolV2(ids, cards, []));
  });

  it("按 cardNo 合并不同稀有度变体统计覆盖，不把单个效果登记误判为整卡完成", () => {
    const cards = [card("A-C", "A"), card("A-UR", "A"), card("B-C", "B")];
    const report = cardCoverageReportV2(cards, [{
      cardNo: "A", ruleRefs: ["303.2.a.3"], effectIds: ["effect-a"], tests: ["a.test"],
    }]);
    expect(report.totalCharacterCardNos).toBe(2);
    expect(report.implementedCardNos).toBe(1);
    expect(report.missingCardNos).toEqual(["B"]);
  });

  it("缺少规则、效果或测试证据的登记仍被卡池门禁拒绝", () => {
    const cards = [card("A-C", "A"), card("A-UR", "A"), card("B-C", "B")];
    const result = validateDeckCardPoolV2(["A-C", "A-UR", "B-C"], cards, [{
      cardNo: "A", ruleRefs: [], effectIds: [], tests: [],
    }]);
    expect(result).toEqual({ ok: false, missingCardNos: ["A", "B"] });
  });

  it("完整登记才允许效果卡进入卡组", () => {
    const cards = [card("A-C", "A")];
    const result = validateDeckCardPoolV2(["A-C"], cards, [{
      cardNo: "A", ruleRefs: ["303.2.a.3"], effectIds: ["effect-a"], tests: ["a.test.ts"],
    }]);
    expect(result).toEqual({ ok: true });
  });
});
