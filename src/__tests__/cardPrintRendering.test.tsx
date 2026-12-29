import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import CardDetailModal from "../components/CardDetailModal";
import CardDetailSidebar from "../components/CardDetailSidebar";
import CardVariantImage from "../components/CardVariantImage";
import CompactCard from "../components/CompactCard";
import { cardTextFor } from "../i18n/cardText";
import { LocaleProvider } from "../i18n/locale";
import { cachedCardAssets, loadCardAssetManifest, resetCardAssetManifestForTests } from "../lib/cardAssets";
import type { Card, CardDatabase } from "@hero-rush/game-core/card";
import { detailVariants, displayedVariant, groupCardVariants } from "../utils/cardVariants";

const low = {
  id: "TEST-001-L", card_no: "TEST-001", name: "Test", card_type: 1, card_type_name: "Test",
  cost: 1, cost_name: "1", attribute: 1, attribute_name: "Test", attribute_color: "#000",
  pp_value: 1, dp_value: 2, power: "1000", signal_color: null, signal_color_text: null,
  feature: null, feature_text: null, effect: "", package: "TEST", package_short: "T",
  rarity: 1, rarity_code: "L", rarity_cn: "L", rarity_color: "#000", image_url: "/legacy/L.png", r: 1,
} satisfies Card;
const high = { ...low, id: "TEST-001-H", rarity: 2, rarity_code: "H", image_url: "/legacy/H.png" };
const other = { ...low, id: "OTHER-L", card_no: "OTHER" };
const db: CardDatabase = {
  cards: [high, low, other], card_groups: { [low.card_no]: [high.id, low.id], [other.card_no]: [other.id] },
  total_cards: 2, total_variants: 3, attributes: {}, rarities: {}, packages: [],
};

function sources(language: string) {
  return { thumbWebp: language + "/thumb.webp", boardWebp: language + "/board.webp", detailWebp: language + "/detail.webp" };
}

function stubManifest() {
  const request = vi.fn(async () => ({
    ok: true, json: async () => ({
      schemaVersion: 1, assetVersion: "test", basePath: "/test",
      cards: {
        [low.id]: { cardId: low.id, variants: sources("zh/L") },
        [high.id]: { cardId: high.id, variants: sources("zh/H"), localized: { en: sources("en/H") } },
      },
    }),
  }));
  vi.stubGlobal("fetch", request);
  return request;
}

afterEach(() => {
  vi.unstubAllGlobals();
  resetCardAssetManifestForTests();
});

describe("print-specific card images", () => {
  it("keeps the exact selection when print order changes and discards absent or unrelated prints", () => {
    const group = groupCardVariants([high, low])[0];
    expect(displayedVariant(group, high)).toBe(high);
    expect(displayedVariant(group, other)).toBe(low);
    expect(displayedVariant(groupCardVariants([low])[0], high)).toBe(low);
    const stale = { ...db, card_groups: { [low.card_no]: ["missing", other.id, low.id, low.id] } };
    expect(detailVariants(stale, high)).toEqual([low, high]);
    const fresh = { ...low, image_url: "/new/L.png" };
    expect(detailVariants({ ...db, cards: [fresh, high] }, high)[0]).toBe(fresh);
  });

  it.each(["zh", "en", "th"] as const)("renders the requested print on the first warm %s render at each size", async locale => {
    vi.stubGlobal("localStorage", { getItem: (key: string) => key === "hero-rush:locale" ? locale : "true" });
    const request = stubManifest();
    await loadCardAssetManifest();
    const face = locale === "zh" ? "zh" : "en";
    const render = (child: React.ReactNode) => renderToStaticMarkup(<LocaleProvider>{child}</LocaleProvider>);
    const group = groupCardVariants([low, high])[0];
    const card = displayedVariant(group, high);
    const thumb = render(<CardVariantImage variants={group.variants} selectedId={card.id} />);
    expect(thumb).toContain(`src="/test/${face}/H/thumb.webp"`);
    expect(thumb).toContain('loading="lazy"');
    const sidebar = render(<CardDetailSidebar card={card} db={db} />);
    expect(sidebar).toContain('loading="lazy"');
    for (const html of [
      sidebar, render(<CardDetailSidebar compact card={card} db={db} />),
      render(<CardDetailModal card={card} db={db} onClose={vi.fn()} />),
    ]) {
      expect(html).toContain(`src="/test/${face}/H/detail.webp"`);
      expect(html).toContain(`data-face-language="${face}"`);
      expect(html).not.toContain("data-print-language");
      expect(html).toContain(`data-full-card="${high.id}"`);
      expect(html).not.toMatch(/hr-compact-card|data-face-pending|\/legacy\/|\/L\//);
    }
    expect(render(<CardDetailSidebar card={low} db={db} />)).not.toContain("data-print-language");
    const compact = render(<CompactCard card={card} intent="board" />);
    expect(compact.split(`src="/test/${face}/H/board.webp"`)).toHaveLength(3);
    const fallback = render(<CardVariantImage variants={[low]} intent="detail" />);
    expect(fallback).toContain('src="/test/zh/L/detail.webp"');
    expect(fallback).not.toContain("/en/H/");
    expect(fallback.includes("data-art-only")).toBe(locale !== "zh");
    if (locale !== "zh") expect(fallback).not.toContain('data-face-language="zh"');
    expect(request).toHaveBeenCalledOnce();
  });

  it.each(["zh", "en", "th"] as const)("shows the current effect without editorial notices in %s", locale => {
    vi.stubGlobal("localStorage", { getItem: (key: string) => key === "hero-rush:locale" ? locale : null });
    const card = { ...low, id: "SD01-005-SR", card_no: "SD01-005", effect: "触发【场上】：此卡因号召放置进场时" };
    const catalog = { ...db, cards: [card], card_groups: { [card.card_no]: [card.id] } };
    for (const view of [
      <CardDetailSidebar compact card={card} db={catalog} />,
      <CardDetailSidebar card={card} db={catalog} />,
      <CardDetailModal card={card} db={catalog} onClose={vi.fn()} />,
    ]) {
      const html = renderToStaticMarkup(<LocaleProvider>{view}</LocaleProvider>);
      expect(html).toContain(cardTextFor(locale, card).effect);
      expect(html).not.toMatch(/旧版卡面|旧版中文数据|Unofficial summary|สรุปอย่างไม่เป็นทางการ/);
    }
  });

  it("does not fetch or show the legacy PNG during a cold render", () => {
    const request = stubManifest();
    const html = renderToStaticMarkup(<LocaleProvider><CardVariantImage variants={[high]} /></LocaleProvider>);
    expect(html).toContain("data-face-pending");
    expect(html).not.toContain(high.image_url);
    expect(request).not.toHaveBeenCalled();
    expect(cachedCardAssets(high.id, high.image_url, "thumb", "en")).toBeUndefined();
  });
});
