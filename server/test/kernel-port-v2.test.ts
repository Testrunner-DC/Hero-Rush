import { describe, expect, it } from "vitest";
import {
  createGameV2,
  executeAuthoritativeCommandV2,
  hashStateV2,
  projectBattleViewV2,
  type Card,
  type CreateGameInputV2,
} from "@hero-rush/game-core";
import { GameCoreKernelPortV2 } from "../src/ports/kernelPortV2.js";

function card(id: string, cardType: 1 | 2): Card {
  return {
    id,
    card_no: id,
    name: id,
    card_type: cardType,
    card_type_name: cardType === 1 ? "角色卡" : "冲击卡",
    cost: 1,
    cost_name: "1",
    attribute: 1,
    attribute_name: "测试",
    attribute_color: "#000000",
    pp_value: cardType === 1 ? 1000 : null,
    dp_value: cardType === 1 ? 1000 : null,
    power: cardType === 1 ? "1000" : null,
    signal_color: null,
    signal_color_text: null,
    feature: null,
    feature_text: null,
    effect: "",
    package: "TEST",
    package_short: "T",
    rarity: 1,
    rarity_code: "C",
    rarity_cn: "普通",
    rarity_color: "#000000",
    image_url: `/cards/${id}.png`,
  };
}

function input(): CreateGameInputV2 {
  const main = (seat: number) => Array.from({ length: 50 }, (_, index) => `P${seat}-M-${index}`);
  const rush = (seat: number) => Array.from({ length: 9 }, (_, index) => `P${seat}-R-${index}`);
  const main0 = main(0);
  const main1 = main(1);
  const rush0 = rush(0);
  const rush1 = rush(1);
  return {
    matchId: "kernel-port-equivalence",
    seed: "kernel-port-fixed-seed",
    cardDataVersion: "test-cards",
    engineVersion: "test-engine",
    cardDefinitions: [
      ...main0.map((id) => card(id, 1)),
      ...main1.map((id) => card(id, 1)),
      ...rush0.map((id) => card(id, 2)),
      ...rush1.map((id) => card(id, 2)),
    ],
    players: [
      { name: "P0", mainDeck: main0, rushDeck: rush0 },
      { name: "P1", mainDeck: main1, rushDeck: rush1 },
    ],
  };
}

describe("GameCoreKernelPortV2 equivalence", () => {
  it("keeps create, execute, hash, projection and checkpoint equivalent to the P1 core", () => {
    const adapter = new GameCoreKernelPortV2();
    const setup = input();
    const directState = createGameV2(setup);
    const portState = adapter.create(setup);
    expect(portState).toEqual(directState);

    const actor = directState.firstPlayer;
    const envelope = {
      actor,
      commandId: "equivalent-mulligan",
      expectedRevision: 0,
      command: { type: "SUBMIT_MULLIGAN" as const, cardIds: [] },
    };
    const directResult = executeAuthoritativeCommandV2(directState, envelope);
    const portResult = adapter.execute(portState, envelope);
    expect(portResult).toEqual(directResult);
    expect(portResult.ok).toBe(true);
    if (!portResult.ok || !directResult.ok) return;

    const directHash = hashStateV2(directResult.state);
    expect(adapter.hash(portResult.state)).toBe(directHash);
    expect(adapter.project(portResult.state, 0, directHash)).toEqual(
      projectBattleViewV2(directResult.state, 0, directHash),
    );
    expect(adapter.checkpoint(portResult.state)).toEqual(portResult.state);
    expect(adapter.checkpoint(portResult.state)).not.toBe(portResult.state);
  });
});
