import { readFileSync } from "node:fs";
import { it, expect } from "vitest";
import { effectRegistrySnapshotV2, type CardDatabase } from "@hero-rush/game-core";
import { translator } from "../i18n/locale";
import { cardTextFor } from "../i18n/cardText";
import { effectExcerpt } from "../features/battle/presentation/effectExcerpt";

const db: CardDatabase = JSON.parse(readFileSync(new URL("../../public/cards.json", import.meta.url), "utf8"));
const registered = effectRegistrySnapshotV2();
for (const locale of ["zh","en","th"] as const) {
  it(locale + " presents one printed effect per registration, without passive reminders", () => {
    const t = translator(locale);
    const excerpts = new Map<string, Set<string>>();
    for (const {cardNo, effectId} of registered) {
      const card = db.cards.find(c => c.card_no === cardNo)!;
      const text = cardTextFor(locale, card).effect;
      const body = effectExcerpt(text, effectId, t);
      expect(body, cardNo + " " + effectId).toBeTruthy();
      expect(body, cardNo).toMatch(/^[【（\[]/);
      expect(body, cardNo).not.toMatch(/(?:常驻|触发|起动)【|(?:AUTO|ACTI|TRIG)\s*\[/);
      const seen = excerpts.get(cardNo) ?? new Set<string>();
      seen.add(body!);
      excerpts.set(cardNo, seen);
    }
    for (const [cardNo, seen] of excerpts) {
      const kinds = db.cards.find(c => c.card_no === cardNo)?.abilityKinds ?? "";
      expect(seen.size, cardNo).toBe(kinds.match(/TRIG|ACTI/g)?.length);
    }
  });
}

it("selects the printed clause, independent of alphabetical ID and legal action order", () => {
  const read = (no: string, id: string) => effectExcerpt(db.cards.find(c=>c.card_no===no)!.effect, id, translator("zh"));
  expect(read("SD03-006","grappling-arrow")).toBe("【战区/回合1次】：舍弃我方卡组顶2张卡。如此做后，我方抽1张卡。");
  expect(read("BP02-047","base-discovery")).toContain("展示");
  expect(read("BP02-047","mutant-link")).not.toContain("展示");
  expect(read("BP02-021","move-reinforcement")).toContain("【手牌】");
  expect(read("SP01-004","top-assassin-elektra-legacy")).toContain("【撤退】");
});
