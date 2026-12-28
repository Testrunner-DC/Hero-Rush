import { expect, it, vi } from "vitest";
import { compareSignals, projectPrint } from "./audit_bilingual_effects.mjs";
import { fetchEffectSignals } from "./english_catalog_cache.mjs";

const card = (language, effect, rarity = "R", id = "T01-001") =>
  ({ language, effect, rarity, card_no: id, card_type: "character" });

it("keeps a conflicting print even when another print agrees, ignoring duplicates", () => {
  const zh = projectPrint(card("zh-CN", "本回合战力+５００"));
  const en = projectPrint(card("en", "Power+500 this turn"));
  const other = projectPrint(card("en", "Power+500", "MR"));
  const result = compareSignals([zh], [en, en, other]);
  expect(result.variants).toEqual(["T01-001"]);
  expect(result.flags).toEqual({ turn: ["T01-001"] });
  expect(result.characters).toBe(1);
});

it("distinguishes the source type, timing, second choice and placement zone", () => {
  const report = compareSignals(
    [projectPrint(card("zh-CN", "被结附时，可以放置进我方战区。因特征含有【甲】的卡牌效果"))],
    [projectPrint(card("en", "would have a card attached, may place onto your field, may remove by the effect of a character with 【A】"))],
  );
  expect(Object.keys(report.flags).sort()).toEqual(["featureSource", "optional", "placeInBattle", "preAttachment"]);
});

it("does not silently drop unmatched numbers or a type mismatch", () => {
  const impact = { ...card("zh-CN", "", "C", "T01-002"), card_type: "impact" };
  const report = compareSignals([projectPrint(impact)], [
    projectPrint(card("en", "")), projectPrint(card("en", "-", "C", "T01-002")),
  ]);
  expect(report.missing).toEqual(["T01-001"]);
  expect(report.types).toEqual(["T01-002"]);
  expect(report.characters).toBe(0);
});

it("uses independent pagination without saving rules prose or using metadata checkpoints", async () => {
  const checkpoint = vi.fn();
  const request = vi.fn(async () => Response.json({
    current_page: 1, total: 1, page_count: 1, list: [card("en", "sample text this turn")],
  }));
  const result = await fetchEffectSignals("en", projectPrint, { request, checkpoint });
  expect(result.prints[0].counts.turn).toBe(1);
  expect(JSON.stringify(result)).not.toContain("sample text");
  expect(checkpoint).not.toHaveBeenCalled();
  await expect(fetchEffectSignals("zh-CN", projectPrint, { request })).rejects.toThrow("identity");
});
