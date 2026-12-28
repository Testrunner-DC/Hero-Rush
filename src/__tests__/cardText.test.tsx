import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cardTextFor, summaryRefs, useCardText } from "../i18n/cardText";
import { LocaleProvider, selectLocale } from "../i18n/locale";
import type { Card, CardDatabase } from "@hero-rush/game-core/card";

const raw = readFileSync(new URL("../../public/cards.json", import.meta.url), "utf8");
const catalog = JSON.parse(raw) as CardDatabase;
for (const card of catalog.cards) Object.freeze(card);
const characters = catalog.cards.filter((card) => card.card_type === 1);
const byNumber = new Map(characters.map((card) => [card.card_no, card]));
const locales = ["en", "zh", "th"] as const;

afterEach(() => vi.unstubAllGlobals());

describe("localized card text over one shared catalog", () => {
  it("covers all characters and prints without falling back to another language or changing the source", () => {
    expect(byNumber.size).toBe(531);
    expect(new Set(characters.map((card) => card.id)).size).toBe(611);
    for (const card of characters) {
      const en = cardTextFor("en", card);
      const zh = cardTextFor("zh", card);
      const th = cardTextFor("th", card);
      expect([en.language, zh.language, th.language], card.id).toEqual(locales);
      expect(en.name, card.id).toMatch(/[A-Za-z]/);
      expect(zh.name, card.id).toBe(card.name);
      expect(th.name, card.id).toMatch(/\p{Script=Thai}/u);
      expect(en.name + en.effect + th.name + th.effect, card.id).not.toMatch(/\p{Script=Han}/u);
      expect([en.englishEffect, zh.englishEffect, th.englishEffect], card.id).toEqual([en.effect, en.effect, en.effect]);
      if (card.abilityKinds === "") {
        expect([en.effect, zh.effect, th.effect], card.id).toEqual(["", "", ""]);
      } else {
        expect(en.effect, card.id).toMatch(/[A-Za-z]/);
        expect(zh.effect, card.id).toBe(card.effect);
        expect(th.effect, card.id).toMatch(/\p{Script=Thai}/u);
      }
      const original = byNumber.get(card.card_no)!;
      if (original.id !== card.id) {
        for (const locale of locales) expect(cardTextFor(locale, card), card.id).toEqual(cardTextFor(locale, original));
      }
    }
    expect(catalog).toEqual(JSON.parse(raw));
  });

  it.each([["SD04-002", "LP01-056"]])(
    "shows the same printed name but distinct effects on %s and %s", (first, second) => {
      for (const locale of locales) {
        const a = cardTextFor(locale, byNumber.get(first)!);
        const b = cardTextFor(locale, byNumber.get(second)!);
        expect(a.name, locale).toBe(b.name);
        expect(a.effect, locale).not.toBe(b.effect);
      }
    },
  );

  it("only shares summaries between equivalent reprints and retains each print's identity", () => {
    for (const [reprintNo, originalNo] of Object.entries(summaryRefs)) {
      const reprint = byNumber.get(reprintNo)!;
      const original = byNumber.get(originalNo)!;
      expect(reprint.id).not.toBe(original.id);
      expect(reprint.abilityKinds, reprintNo).toBe(original.abilityKinds);
      for (const locale of locales) {
        expect(cardTextFor(locale, reprint).effect, reprintNo).toBe(cardTextFor(locale, original).effect);
      }
      expect(reprint.card_no).toBe(reprintNo);
    }
    const starter = byNumber.get("SD03-014")!;
    expect(cardTextFor("en", starter).name).toBe("[Freedom Watcher] New Captain America");
    expect(starter.id).toBe("SD03-014-R");
  });

  it("does not add an AUTO heading to a standalone COUNTER keyword", () => {
    for (const card of characters.filter(c => /^COUNTER(?:,TRIG)?$/.test(c.abilityKinds ?? ""))) {
      for (const locale of ["en", "th"] as const) {
        const { effect } = cardTextFor(locale, card);
        expect(effect, card.id).toContain("COUNTER");
        expect(effect, card.id).not.toMatch(/\bAUTO\b/);
      }
    }
  });

  it("uses the printed Echo of Fate instructions for both numbers, distinct from Scarlet Spider", () => {
    const first = byNumber.get("SP01-064")!;
    const second = byNumber.get("SP01-065")!;
    for (const locale of locales) {
      const a = cardTextFor(locale, first);
      const b = cardTextFor(locale, second);
      expect(a.name).not.toBe(b.name);
      expect(a.effect).not.toBe(b.effect);
      expect(b).toEqual(cardTextFor(locale, byNumber.get("EB01-014")!));
      expect(b.englishEffect).toContain("prune 5 Web");
    }
  });

  it("shows a localized Rush Point label with no character effect on all Rush prints", () => {
    const rush = catalog.cards.filter((card) => card.card_type === 2);
    expect(rush).toHaveLength(144);
    for (const card of rush) {
      const display = locales.map((locale) => cardTextFor(locale, card));
      expect(display.map((row) => row.name)).toEqual(["Rush Point", "冲击卡", "รัชพอยต์"]);
      expect(display.every((row) => row.effect === "" && row.englishEffect === "")).toBe(true);
    }
  });

  it("matches regional preferences and separates cached display values for the same immutable card", () => {
    expect(selectLocale(["fr", "zh-CN", "en"])).toBe("zh");
    expect(selectLocale(["th_TH"])).toBe("th");
    expect(selectLocale(["fr"])).toBe("en");
    function Preview({ card }: { card: Card }) {
      const lookup = useCardText();
      const text = lookup(card);
      expect(lookup(card)).toBe(text);
      return <span lang={text.language}>{text.name}</span>;
    }
    const card = byNumber.get("TB01-001（金）")!;
    for (const locale of locales) {
      vi.stubGlobal("localStorage", { getItem: () => locale });
      const html = renderToStaticMarkup(<LocaleProvider><Preview card={card} /></LocaleProvider>);
      expect(html).toContain(`lang="${locale}"`);
      expect(html).toContain(cardTextFor(locale, card).name);
    }
  });
});
