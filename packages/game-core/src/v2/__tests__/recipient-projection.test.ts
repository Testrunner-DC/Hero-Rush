import { describe, expect, it } from "vitest";
import type { Card, CardDatabase } from "../../types/card";
import { createGameV2, hashStateV2, projectObserverBattleViewV2 } from "../index";

function card(id: string, type: 1 | 2): Card {
  return {
    id, card_no: id, name: id, card_type: type,
    card_type_name: type === 1 ? "角色卡" : "冲击卡",
    cost: 1, cost_name: "1", attribute: 1, attribute_name: "测试", attribute_color: "#000",
    pp_value: type === 1 ? 1000 : null, dp_value: type === 1 ? 1000 : null,
    power: type === 1 ? "1000" : null, signal_color: null, signal_color_text: null,
    feature: null, feature_text: null, effect: "", package: "TEST", package_short: "T",
    rarity: 1, rarity_code: "C", rarity_cn: "普通", rarity_color: "#000", image_url: "",
  };
}

describe("P11 recipient projections", () => {
  it("public observers receive neither player's hidden zones while referees receive both", () => {
    const main0 = Array.from({ length: 50 }, (_, index) => `OBS-P0-M-${index}`);
    const main1 = Array.from({ length: 50 }, (_, index) => `OBS-P1-M-${index}`);
    const rush0 = Array.from({ length: 9 }, (_, index) => `OBS-P0-R-${index}`);
    const rush1 = Array.from({ length: 9 }, (_, index) => `OBS-P1-R-${index}`);
    const cards = [...main0, ...main1].map((id) => card(id, 1)).concat([...rush0, ...rush1].map((id) => card(id, 2)));
    const catalog: CardDatabase = { total_cards: cards.length, total_variants: cards.length, packages: ["TEST"], attributes: {}, rarities: {}, cards, card_groups: {} };
    const state = createGameV2({
      matchId: "observer-projection",
      seed: "observer-seed",
      cardDefinitions: catalog.cards,
      cardDataVersion: "test",
      engineVersion: "test",
      players: [
        { name: "Alpha", mainDeck: main0, rushDeck: rush0 },
        { name: "Beta", mainDeck: main1, rushDeck: rush1 },
      ],
    });
    const hash = hashStateV2(state);
    const publicView = projectObserverBattleViewV2(state, "public", hash);
    const refereeView = projectObserverBattleViewV2(state, "referee", hash);

    expect(publicView.players[0].hand).toEqual([]);
    expect(publicView.players[1].hand).toEqual([]);
    expect(publicView.players[0].baseCovered).toEqual([]);
    expect(publicView.players[1].baseCovered).toEqual([]);
    expect(publicView.pendingDecision).toBeNull();
    expect(publicView.availableActions).toEqual([]);
    expect(publicView.legalActions).toEqual([]);
    expect(refereeView.players[0].hand).toHaveLength(state.players[0].hand.length);
    expect(refereeView.players[1].hand).toHaveLength(state.players[1].hand.length);
  });
});
