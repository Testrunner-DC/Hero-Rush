import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import type { CardDatabase } from "@hero-rush/game-core/card";
import { LocaleProvider } from "../i18n/locale";
import { deckLabel } from "../i18n/deck";
import CardDetailSidebar from "../components/CardDetailSidebar";
import { rulingsFor } from "../components/CardRulings";
import { impact, indexEffects, matches } from "../components/review/effectIndex";

const db = JSON.parse(readFileSync(new URL("../../public/cards.json", import.meta.url), "utf8")) as CardDatabase;
it("links a reprint to the observed operation on its own trigger, not another activation", () => {
  const base = { cardNo: "BP01-001", label: "裁剪", activation: null, trigger: "CHARACTER_PLACED", ruleRefs: [], requiresTargeting: true };
  const index = indexEffects({ atoms: [], implementedCards: [], registeredEffects: [
    { ...base, effectId: "antimatter-iron-man-banish" },
    { ...base, effectId: "unobserved", activation: "action", trigger: null },
  ] }, db.cards);
  const iron = index.find(row => row.base === "BP01-001")!;
  expect(matches(iron, "bp01-001 钢铁侠", "触发", "BANISH")).toBe(true);
  expect(matches(iron, "钢铁侠", "行动起动", "BANISH")).toBe(false);
  const spider = index.find(row => row.card.card_no === "SP01-065")!;
  expect(impact(index, spider).shared.map(r => r.card.card_no)).toContain("EB01-014");
  expect(rulingsFor("SP01-064")).toEqual([]);
  expect(deckLabel("SD05 灵魂", "zh")).toContain("练习构筑");
  expect(deckLabel("SD06 力量", "en")).toContain("Practice");
});
it.each(["SP01-015","LP01-056","BP02-052"])("renders the same ruling in both views: %s", no => {
  const card = db.cards.find(c => c.card_no === no)!;
  for (const compact of [true,false]) {
    const html = renderToStaticMarkup(<LocaleProvider><CardDetailSidebar card={card} db={db} compact={compact}/></LocaleProvider>);
    expect(html).toContain(rulingsFor(no)[0].source);
    expect(html).toContain("1.04");
  }
});
