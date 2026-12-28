import { afterEach, describe, expect, it, vi } from "vitest";
import { resetCardAssetManifestForTests } from "../lib/cardAssets";
import { createDeckImageBlob } from "../utils/deckImage";
import type { Card, Deck } from "@hero-rush/game-core/card";

const card = {
  card_no: "BP01-001", id: "BP01-001-MR", name: "钢铁侠", card_type: 1,
  cost: 6, r: 0, power: "6500", image_url: "/cards/legacy.png",
} as Card;
const deck: Deck = { name: "", created_at: "", main_deck: [{ card_no: card.card_no, count: 3 }], rush_deck: [] };
const cards = new Map([[card.card_no, card]]);

function setup(englishPrint = false, basePath = "/card-assets", logo = false) {
  const prints: Record<string, { variants: { thumbWebp: string }; localized?: { en: { thumbWebp: string; boardWebp?: string } } }> = {
    [card.id]: {
      variants: { thumbWebp: "zh.webp" },
      localized: englishPrint ? { en: { thumbWebp: "en.webp" } } : undefined,
    },
  };
  const failed = new Set<string>();
  const ctx = {
    scale: vi.fn(), fillRect: vi.fn(), fillText: vi.fn(), drawImage: vi.fn(),
    beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), closePath: vi.fn(), fill: vi.fn(),
    createLinearGradient: () => ({ addColorStop: vi.fn() }),
    measureText: (text: string) => ({ width: text.length * 3 }),
  };
  const canvas = { height: 0, getContext: () => ctx, toBlob: (cb: BlobCallback) => cb(new Blob()) };
  const images: string[] = [];
  vi.stubGlobal("document", { createElement: () => canvas });
  vi.stubGlobal("location", new URL("https://local.test/"));
  vi.stubGlobal("Image", class {
    width = 240;
    height = 335;
    onload!: () => void;
    onerror!: () => void;
    set src(value: string) {
      if (value === "/hra.svg" && !logo) { this.onerror(); return; }
      images.push(value);
      if (failed.has(value)) this.onerror();
      else this.onload();
    }
  });
  vi.stubGlobal("fetch", async () => ({
    ok: true,
    json: async () => ({
      schemaVersion: 1, assetVersion: "test", basePath, cdnBaseUrl: "https://cdn.test/",
      cards: prints,
    }),
  }));
  return { ctx, canvas, images, prints, failed, labels: () => ctx.fillText.mock.calls.map(([label]) => label).join(" ") };
}

describe("deck image export", () => {
  afterEach(() => {
    resetCardAssetManifestForTests();
    vi.unstubAllGlobals();
  });

  it.each(["en", "th"] as const)("draws just the illustration with a localized text panel in %s", async (locale) => {
    const { images, labels } = setup();
    await createDeckImageBlob(deck, cards, locale);
    expect(images).toEqual(["https://local.test/card-assets/zh.webp"]);
    expect(labels()).toContain(locale === "th" ? "เด็คหลัก 3 ใบ" : "Main deck · 3 cards");
    expect(labels()).toContain("Iron Man");
    expect(labels()).not.toContain("钢铁侠");
  });

  it("crops English rules out if the Chinese image fails", async () => {
    const { images, ctx, failed } = setup(true);
    failed.add("https://local.test/card-assets/zh.webp");
    await createDeckImageBlob(deck, cards, "zh");
    expect(images).toEqual(["https://local.test/card-assets/zh.webp", "https://local.test/card-assets/en.webp"]);
    expect(ctx.drawImage).toHaveBeenCalledOnce();
    expect(ctx.drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 240, 335 * .55, 38, 304, 132, 102);
  });

  it.each(["zh", "th", "en"] as const)("keeps the matching portrait intact in %s", async (locale) => {
    const { images, labels, ctx } = setup(true);
    await createDeckImageBlob(deck, cards, locale);
    expect(images).toEqual([`https://local.test/card-assets/${locale === "zh" ? "zh" : "en"}.webp`]);
    expect(labels()).not.toContain("TRIG");
    expect(labels()).not.toContain("SAMPLE");
    expect(ctx.drawImage).toHaveBeenCalledWith(expect.anything(), 38, 304, 132, 184);
  });

  it.each(["th", "en"] as const)("tries the next local English size before Chinese in %s", async locale => {
    const { images, prints, failed, labels, ctx } = setup(true);
    prints[card.id].localized!.en.boardWebp = "en-large.webp";
    failed.add("https://local.test/card-assets/en.webp");
    await createDeckImageBlob(deck, cards, locale);
    expect(images).toEqual(["https://local.test/card-assets/en.webp", "https://local.test/card-assets/en-large.webp"]);
    expect(labels()).not.toContain("SAMPLE");
  });

  it.each(["PNG", "jpg", "JpEg", "WEBP"])("shares one local English .%s original across English and Thai without a summary panel", async extension => {
    const { prints, images, labels, ctx } = setup(true);
    const print = { ...card, id: "BP01-001 [MR]" };
    const path = `local-en/${encodeURIComponent(print.id)}.${extension}`;
    prints[print.id] = { variants: prints[card.id].variants, localized: { en: { thumbWebp: path } } };
    for (const locale of ["en", "th"] as const) await createDeckImageBlob(deck, new Map([[print.card_no, print]]), locale);
    expect(images).toEqual(Array(2).fill("https://local.test/card-assets/" + path));
    expect(ctx.drawImage).toHaveBeenCalledTimes(2);
    expect(labels()).toContain("Main deck · 3 cards");
    expect(labels()).toContain("เด็คหลัก 3 ใบ");
    expect(labels()).not.toContain("SAMPLE");
    expect(labels()).not.toContain("[Antimatter] Iron Man");
  });

  it.each(["th", "en"] as const)("falls back only for the failed card in a mixed %s deck", async locale => {
    const { images, prints, failed, labels, ctx } = setup(true);
    const second = { ...card, card_no: "BP01-002", id: "BP01-002-MR" };
    prints[second.id] = { variants: { thumbWebp: "zh2.webp" }, localized: { en: { thumbWebp: "en2.webp" } } };
    failed.add("https://local.test/card-assets/en2.webp");
    const main_deck = [...deck.main_deck, { card_no: second.card_no, count: 1 }];
    await createDeckImageBlob({ ...deck, main_deck }, new Map(cards).set(second.card_no, second), locale);
    expect([...images].sort()).toEqual(["en.webp", "en2.webp", "zh2.webp"].map(name => "https://local.test/card-assets/" + name));
    expect(ctx.drawImage).toHaveBeenCalledTimes(2);
    expect(labels()).not.toContain("[Antimatter]");
    expect(labels()).toContain("SAMPLE");
  });

  it("continues to the local fallback if the canvas rejects a loaded print", async () => {
    const { images, ctx, labels } = setup(true);
    ctx.drawImage.mockImplementationOnce(() => { throw new Error("image decoding failed"); });
    await createDeckImageBlob(deck, cards, "th");
    expect(images).toEqual(["https://local.test/card-assets/en.webp", "https://local.test/card-assets/zh.webp"]);
    expect(labels()).toContain("Iron Man");
  });

  it("keeps the card number and English summary when all local images fail", async () => {
    const { failed, ctx, labels } = setup(true);
    failed.add("https://local.test/card-assets/en.webp");
    failed.add("https://local.test/card-assets/zh.webp");
    await createDeckImageBlob(deck, cards, "th");
    expect(ctx.drawImage).not.toHaveBeenCalled();
    expect(labels()).toContain(card.card_no);
    expect(labels()).toContain("[Antimatter] Iron Man");
    expect(labels()).toContain("×3");
  });

  it("skips cross-origin image sources and legacy PNGs", async () => {
    const { prints, images, labels } = setup(true, "https://other.test");
    prints[card.id].localized!.en.thumbWebp = "local-en/print.png";
    await createDeckImageBlob(deck, cards, "th");
    expect(images).toEqual([]);
    expect(labels()).toContain("[Antimatter] Iron Man");
  });

  it("includes the full final row beyond 40 entries", async () => {
    const { ctx, canvas } = setup();
    const unique = Array.from({ length: 50 }, (_, index) => ({ ...card, card_no: String(index) }));
    const entries = unique.map(({ card_no }) => ({ card_no, count: 1 }));
    await createDeckImageBlob({ ...deck, main_deck: entries }, new Map(unique.map(value => [value.card_no, value])), "zh");
    expect(ctx.drawImage).toHaveBeenCalledTimes(50);
    for (const [, , y, , height] of ctx.drawImage.mock.calls) {
      expect((y + height) * 2).toBeLessThanOrEqual(canvas.height);
    }
  });

  it("draws one copy stack, a separate Rush section and a QR with a white quiet zone", async () => {
    const { ctx, labels, images } = setup(false, "/card-assets", true);
    await createDeckImageBlob({ ...deck,
      main_deck: [{ card_no: card.card_no, count: 2 }, { card_no: card.card_no, count: 1 }],
      rush_deck: [{ card_no: "SD01-019", count: 9 }],
    }, cards, "zh", "https://local.test/plaza/starter/SD01");
    expect(images).toContain("/hra.svg");
    expect(ctx.drawImage).toHaveBeenCalledTimes(2);
    expect(ctx.drawImage).toHaveBeenCalledWith(expect.anything(), 36, 12, 156, 69);
    expect(labels()).toContain("扫码查看卡组详情");
    expect(labels()).toContain("×3");
    expect(labels()).toContain("冲击卡 9 张");
    expect(labels()).toContain("×9");
    expect(ctx.fillRect).toHaveBeenCalledWith(736, 22, 164, 164);
  });
});
