import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { cardTextFor } from "../i18n/cardText";
import { matchesCardSearch, traitLabel } from "../i18n/deck";
import type { CardDatabase } from "@hero-rush/game-core/card";

const { cards } = JSON.parse(readFileSync(new URL("../../public/cards.json", import.meta.url), "utf8")) as CardDatabase;
const expansion = new Map(cards.filter(c => c.card_type === 1 && /^SD0[56]-/.test(c.card_no))
  .map(c => [c.card_no, c]));
const locales = ["zh", "en", "th"] as const;

describe("Soul and Power display conditions", () => {
  it("keeps CALL-only entries distinct from other ways to enter the field", () => {
    const onlyCall = ["001", "002", "003", "004", "005", "006", "007", "009", "010"].map(n => "SD06-" + n);
    expect(expansion.size).toBe(36);
    for (const [index, lang] of locales.entries()) {
      const marker = ["因号召放置进场", "by CALL", "เข้าสนามด้วยการเรียก"][index];
      const entries = Array.from(expansion.values()).filter(c => cardTextFor(lang, c).effect.includes(marker));
      expect(entries.map(c => c.card_no).sort()).toEqual(onlyCall);
    }
  });

  it("shows both decisions on SD06-017 and just one on SD06-018", () => {
    for (const [index, lang] of locales.entries()) {
      const optional = ["可以", "you may", "คุณอาจ"][index];
      const choiceCount = (no: string) => cardTextFor(lang, expansion.get(no)!).effect.split(optional).length - 1;
      expect(choiceCount("SD06-017")).toBe(2);
      expect(choiceCount("SD06-018")).toBe(1);
    }
  });

  it("distinguishes The Cabal from Black Order in search, cards and requirements", () => {
    const cabal = expansion.get("SD06-013")!;
    const order = expansion.get("SD06-010")!;
    expect(cabal.feature_text).toBe("齐塔瑞/秘密内阁");
    expect(order.feature_text).toBe("黑暗教团");
    for (const lang of locales) {
      const from = traitLabel("秘密内阁", lang);
      const to = traitLabel("黑暗教团", lang);
      expect(from).not.toBe(to);
      expect(matchesCardSearch(cabal, cardTextFor(lang, cabal), from.toLocaleLowerCase(lang), lang)).toBe(true);
      const text = cardTextFor(lang, order).effect;
      expect(text).toContain(from);
      expect(text.indexOf(to)).toBeGreaterThan(text.indexOf(from));
    }
  });

  it("distinguishes Hela's name condition from the Asgard trait and effect discards from ordinary discards", () => {
    for (const [index, lang] of locales.entries()) {
      const name = ["海拉", "Hela", "เฮลา"][index];
      const discard = ["因效果被舍弃", "an effect discarded it", "ถูกทิ้งด้วยเอฟเฟกต์"][index];
      for (const no of ["SD05-016", "SD05-017", "SD05-018"]) {
        expect(cardTextFor(lang, expansion.get(no)!).name).toContain(name);
      }
      const byName = cardTextFor(lang, expansion.get("SD05-017")!).effect;
      const byTrait = cardTextFor(lang, expansion.get("SD05-018")!).effect;
      expect(byName).toContain(discard);
      expect(byName).toContain(name);
      expect(byTrait).toContain(discard);
      expect(byTrait).toContain(traitLabel("阿斯加德", lang));
      expect(byTrait).not.toContain(name);
    }
  });
});
