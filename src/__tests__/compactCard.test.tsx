import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import CompactCard from "../components/CompactCard";
import CardGrid from "../components/CardGrid";
import CardVariantImage from "../components/CardVariantImage";
import { LocaleProvider } from "../i18n/locale";
import type { CardDatabase } from "@hero-rush/game-core/card";

// The real resolver shows a placeholder until mounted. Verify which art each slice requests.
vi.mock("../components/CardImage", () => ({
  default: ({ cardId, legacyUrl, intent, className }: { cardId: string; legacyUrl: string; intent: string; className?: string }) =>
    <img alt="" src={legacyUrl} data-id={cardId} data-intent={intent} className={className} loading="lazy" />,
}));

const db = JSON.parse(readFileSync(new URL("../../public/cards.json", import.meta.url), "utf8")) as CardDatabase;
const example = db.cards.find((card) => card.id === "BP01-050-R")!;

describe("compact card presentation", () => {
  it("uses the original art and the catalog stats at the supplied compact proportions", () => {
    const html = renderToStaticMarkup(<CompactCard card={example} intent="board" alt="Thor" />);
    expect(html).toContain('viewBox="0 0 746 759"');
    expect(html.split(example.image_url)).toHaveLength(3);
    expect(html.match(/data-id="BP01-050-R" data-intent="board"/g)).toHaveLength(2);
    expect(html).toContain('aria-label="Thor · Lv3 · R-1 / 3500"');
    expect(html).toContain(">3500</text>");
    expect(html).toContain(">R-1</text>");
  });

  it("respects effective zero values and changed levels without changing the catalog", () => {
    const html = renderToStaticMarkup(<CompactCard card={example} intent="board" effectiveRange={0} effectivePower={0} level={5} />);
    expect(html).toContain("Lv5 · R-0 / 0");
    expect(html).toContain(">5</text>");
    expect(html).toContain(">R-0</text>");
    expect(html).toContain(">0</text>");
    expect(example.power).toBe("3500");
  });

  it("keeps the board level readable even when the printed value is unchanged", () => {
    const html = renderToStaticMarkup(<CompactCard card={example} intent="board" />);
    expect(html).toContain("hr-compact-card__battle");
    expect(html).toContain(">3</text>");
    expect(html).not.toContain("hr-compact-card__badge");
  });

  it("never crops Rush Point art on the board", () => {
    const rush = db.cards.find((card) => card.card_type === 2)!;
    const rushHtml = renderToStaticMarkup(<LocaleProvider><CompactCard card={rush} intent="board" /></LocaleProvider>);
    expect(rushHtml).toContain("hr-rush-art");
    expect(rushHtml).not.toContain("hr-compact-card__stats");
  });
});

describe("full cards outside battle", () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it.each([
    ["en", "Thor", "cannot move"],
    ["zh", "雷神", "不能移动"],
    ["th", "Thor", "cannot move"],
  ])("keeps %s thumbnails and previews full even with compact battle cards enabled", (locale, name, effect) => {
    const storage = new Map([
      ["hero-rush:locale", locale],
      ["hero-rush:card-layout", "compact"],
      ["hero-rush:battle-compact-cards", "true"],
    ]);
    vi.stubGlobal("localStorage", { getItem: (key: string) => storage.get(key) ?? null });
    for (const intent of ["thumb", "detail"] as const) {
      const html = renderToStaticMarkup(
        <LocaleProvider><CardVariantImage variants={[example]} intent={intent} /></LocaleProvider>,
      );
      expect(html).toContain(`data-full-card="${example.id}"`);
      expect(html).toContain(`data-intent="${intent}"`);
      expect(html).toContain(`lang="${locale === "zh" ? "zh" : "en"}"`);
      expect(html).toContain(name);
      expect(html).toContain(effect);
      expect(html).not.toContain("hr-compact-card");
    }
  });

  it("keeps the entire localized card in the shared grid", () => {
    const html = renderToStaticMarkup(
      <LocaleProvider><CardGrid cards={[example]} onHover={vi.fn()} onSelect={vi.fn()} /></LocaleProvider>,
    );
    expect(html).toContain("aspect-[746/1041]");
    expect(html).toContain(`data-full-card="${example.id}"`);
    expect(html).toContain('data-intent="thumb"');
    expect(html).not.toContain("hr-compact-card");
  });
});
