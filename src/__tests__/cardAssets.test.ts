import { loadCardCatalogResource, resetCardCatalogResourceForTests } from "../features/cards/cardCatalogResource";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CARD_IMAGE_PLACEHOLDER,
  cachedCardAssets,
  fallbackCardAssets,
  faceLanguageFor,
  loadCardAssetManifest,
  markCardAssetFailed,
  markCardAssetLoaded,
  nextCardAssets,
  resetCardAssetManifestForTests,
  resolveCardAssets,
  resolveCardAssetsForDisplay,
} from "../lib/cardAssets";

const manifest = {
  schemaVersion: 1,
  catalogVersion: "20260829",
  assetVersion: "a".repeat(64),
  basePath: "/card-assets",
  cdnBaseUrl: "",
  cards: {
    "SP01-001-MR": {
      cardId: "SP01-001-MR",
      contentHash: "b".repeat(64),
      variants: {
        thumbWebp: "objects/bb/hash/thumb-240.webp",
        boardWebp: "objects/bb/hash/board-480.webp",
        detailWebp: "objects/bb/hash/detail-960.webp",
      },
    },
  },
};

describe("card asset resolver", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  beforeEach(() => {
    resetCardCatalogResourceForTests();
    resetCardAssetManifestForTests();
    vi.restoreAllMocks();
  });

  it("shares the catalog while images are pending, then upgrades only mounted faces", async () => {
    const cards = [{ id: "SP01-001-MR" }];
    let release!: (response: Response) => void;
    const pending = new Promise<Response>(done => { release = done; });
    const fetch = vi.fn((path: string) => path === "/cards.json" ? Promise.resolve(Response.json({ cards })) : pending);
    vi.stubGlobal("fetch", fetch);
    const catalog = loadCardCatalogResource();
    expect(loadCardCatalogResource()).toBe(catalog);
    await expect(catalog).resolves.toEqual({ cards });
    const display = vi.fn(), stale = vi.fn();
    const dispose = resolveCardAssetsForDisplay(cards[0].id, undefined, "thumb", "zh", display);
    resolveCardAssetsForDisplay(cards[0].id, undefined, "thumb", "zh", stale)();
    expect(display).not.toHaveBeenCalled();
    release(Response.json(manifest));
    await loadCardAssetManifest();
    expect(display).toHaveBeenCalledTimes(1);
    expect(display.mock.calls[0][0][0].url).toBe("/card-assets/objects/bb/hash/thumb-240.webp");
    expect(stale).not.toHaveBeenCalled();
    expect(fetch).toHaveBeenCalledTimes(2);
    dispose();
  });

  it("allows another catalog load after an invalid response without refetching the image index", async () => {
    let reads = 0;
    const fetch = vi.fn(async (path: string) => path === "/cards.json"
      ? Response.json({ cards: ++reads > 2 ? [{ id: "recovered" }] : [] })
      : Response.json(manifest));
    vi.stubGlobal("fetch", fetch);
    await expect(loadCardCatalogResource()).rejects.toThrow("卡牌目录");
    await expect(loadCardCatalogResource()).resolves.toEqual({ cards: [{ id: "recovered" }] });
    expect(fetch).toHaveBeenCalledTimes(4);
  });

  it("isolates illustration-only sources when the print lacks Chinese art", async () => {
    const entry = manifest.cards["SP01-001-MR"];
    const id = "LP01-042-SR";
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({
      ...manifest, cards: { [id]: { ...entry, cardId: id, primaryLanguage: "en" } },
    }) })));
    for (const locale of ["zh", "en", "th"] as const) {
      const list = await resolveCardAssets(id, "", "detail", faceLanguageFor(locale));
      expect(list[0].url).toBe("/card-assets/" + entry.variants.detailWebp);
      expect(list[0].artOnly).toBe(locale === "zh" || undefined);
      expect(list[0].faceLanguage).toBe(locale === "zh" ? undefined : "en");
      expect(list.filter(x => x.faceLanguage === "zh" && x.url.includes("objects/"))).toEqual([]);
      expect(new Set(list.map(x => x.url)).size).toBe(list.length);
    }
  });

  it("routes Thai and English to one English print with Chinese art as fallback", async () => {
    const entry = manifest.cards["SP01-001-MR"];
    const fetchManifest = vi.fn(async () => ({ ok: true, json: async () => ({
      ...manifest, cards: { [entry.cardId]: { ...entry, localized: { en: { detailWebp: "objects/en/face.webp" } } } },
    }) }));
    vi.stubGlobal("fetch", fetchManifest);
    const [zh, en, th] = await Promise.all((["zh", "en", "th"] as const).map(locale =>
      resolveCardAssets(entry.cardId, undefined, "detail", faceLanguageFor(locale))));
    expect(zh[0].faceLanguage).toBe("zh");
    expect(zh[zh.length - 2]).toMatchObject({ url: en[0].url, artOnly: true });
    expect(th).toEqual(en);
    expect(en[0]).toMatchObject({ faceLanguage: "en", url: "/card-assets/objects/en/face.webp" });
    expect(en.slice(1, -1)).toEqual(zh.slice(0, -2).map(({ url, kind }) => ({ url, kind, artOnly: true })));
    for (const item of zh.slice(0, -2)) markCardAssetFailed(item);
    expect(cachedCardAssets(entry.cardId, undefined, "detail", "zh")?.[0]).toMatchObject({ url: en[0].url, artOnly: true });
    expect(fetchManifest).toHaveBeenCalledOnce();
  });

  it.each(["thumb", "board", "detail"] as const)("selects an exact print before falling back to any Chinese size for %s", async intent => {
    const print = manifest.cards["SP01-001-MR"];
    const id = "SP01-001-SR";
    const cards = {
      [print.cardId]: { ...print, localized: { en: { boardWebp: "english/board.webp", detailWebp: "english/detail.webp" } } },
      [id]: { ...print, cardId: id },
    };
    vi.stubGlobal("fetch", async () => ({ ok: true, json: async () => ({ ...manifest, cards, cdnBaseUrl: "https://cdn.test" }) }));
    const list = await resolveCardAssets(print.cardId, undefined, intent, "en");
    expect(list.slice(0, 4).map(x => x.faceLanguage)).toEqual(["en", "en", "en", "en"]);
    expect(list[0].url).toBe("https://cdn.test/english/" + (intent === "detail" ? "detail" : "board") + ".webp");
    expect(list[4].artOnly).toBe(true);
    expect((await resolveCardAssets(id, undefined, intent, "en")).some(x => x.faceLanguage === "en")).toBe(false);
  });

  it("uses local preview on this origin as a last resort for Chinese lookups", async () => {
    const base = manifest.cards["SP01-001-MR"];
    const id = "TB01-001（金）-TR";
    const path = "local-en/" + encodeURIComponent(id) + ".JpEg";
    const cards = {
      [id]: { ...base, cardId: id, localEnglishOriginal: path },
      [base.cardId]: { ...base, localEnglishOriginal: path },
    };
    vi.stubGlobal("fetch", async () => ({ ok: true, json: async () => ({ ...manifest, cards, cdnBaseUrl: "https://cdn.test" }) }));
    const candidates = await resolveCardAssets(id, undefined, "detail", "en");
    expect(candidates[0]).toEqual({ kind: "same-origin", url: "/card-assets/" + path, faceLanguage: "en" });
    const zh = await resolveCardAssets(id, undefined, "detail", "zh");
    expect(candidates.slice(1, -1)).toEqual(zh.slice(0, -2).map(({ url, kind }) => ({ url, kind, artOnly: true })));
    expect(zh[zh.length - 2]).toMatchObject({ url: candidates[0].url, artOnly: true });
    expect((await resolveCardAssets(base.cardId, undefined, "detail", "en"))[0].artOnly).toBe(true);
  });

  it("preserves legacy and placeholder candidates if the manifest is unavailable", () => {
    expect(fallbackCardAssets("/cards/SP01-001-MR.png")).toEqual([
      { kind: "legacy", url: "/cards/SP01-001-MR.png" },
      { kind: "placeholder", url: CARD_IMAGE_PLACEHOLDER },
    ]);
  });

  it("does not send local preview variants to a CDN or label them as Chinese", async () => {
    const entry = manifest.cards["SP01-001-MR"];
    const path = "local-en/" + entry.cardId + ".png";
    const cards = {
      [entry.cardId]: { ...entry, localized: { en: { thumbWebp: path }, zh: { thumbWebp: path } } },
    };
    vi.stubGlobal("fetch", async () => ({ ok: true, json: async () => ({ ...manifest, cards, cdnBaseUrl: "https://cdn.test" }) }));
    const en = await resolveCardAssets(entry.cardId, undefined, "thumb", "en");
    const zh = await resolveCardAssets(entry.cardId, undefined, "thumb", "zh");
    expect(en.filter(item => item.url.includes("local-en/"))).toEqual([
      { kind: "same-origin", faceLanguage: "en", url: "/card-assets/" + path },
    ]);
    expect(zh.filter(item => item.url.includes("local-en/"))).toEqual([{ kind: "same-origin", url: en[0].url, artOnly: true }]);
    expect(zh[0].url).toBe("https://cdn.test/" + entry.variants.thumbWebp);
  });

  it("does not cache an offline fallback beyond the manifest retry cooldown", async () => {
    vi.useFakeTimers();
    const request = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue({ ok: true, json: async () => manifest });
    vi.stubGlobal("fetch", request);
    const resolve = () => resolveCardAssets("SP01-001-MR", "/legacy.png", "thumb");
    expect(await resolve()).toEqual(fallbackCardAssets("/legacy.png"));
    await resolve();
    expect(request).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(15_001);
    const recovered = await Promise.all([resolve(), resolve()]);
    expect(request).toHaveBeenCalledTimes(2);
    expect(recovered[0]).toBe(recovered[1]);
    expect(recovered[0][0].url).toContain("thumb-240.webp");
  });

  it("recovers mounted legacy images with one delayed manifest request and detaches old prints", async () => {
    vi.useFakeTimers();
    const request = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue({ ok: true, json: async () => manifest });
    vi.stubGlobal("fetch", request);
    await loadCardAssetManifest(); // Catalog preload failed before the images mounted.
    const viewers = Array.from({ length: 24 }, () => vi.fn());
    const stop = viewers.map(publish => resolveCardAssetsForDisplay("SP01-001-MR", "/legacy.png", "board", "en", publish));
    await vi.advanceTimersByTimeAsync(0);
    expect(viewers[0]).toHaveBeenCalledWith(fallbackCardAssets("/legacy.png", "en"));
    expect(vi.getTimerCount()).toBe(1);
    stop[0]();
    await vi.advanceTimersByTimeAsync(15_000);
    expect(request).toHaveBeenCalledTimes(2);
    expect(viewers[0]).toHaveBeenCalledOnce();
    const recovered = cachedCardAssets("SP01-001-MR", "/legacy.png", "board", "en");
    expect(recovered?.[0].url).toContain("board-480.webp");
    for (const viewer of viewers.slice(1)) expect(viewer.mock.lastCall?.[0]).toBe(recovered);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("backs off repeated failures and stops retrying when the last image unmounts", async () => {
    vi.useFakeTimers();
    const request = vi.fn().mockResolvedValue({ ok: false, status: 404 });
    vi.stubGlobal("fetch", request);
    const publish = vi.fn();
    const stop = resolveCardAssetsForDisplay("A", undefined, "board", "zh", publish);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(request).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(29_999);
    expect(request).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(request).toHaveBeenCalledTimes(3);
    expect(publish).toHaveBeenCalledOnce();
    stop();
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(180_000);
    expect(request).toHaveBeenCalledTimes(3);
  });

  it("aborts a stalled manifest before the catalog timeout and permits a later retry", async () => {
    vi.useFakeTimers();
    const request = vi.fn().mockImplementationOnce((_path: string, { signal }: { signal: AbortSignal }) =>
      new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(signal.reason))))
      .mockResolvedValue({ ok: true, json: async () => manifest });
    vi.stubGlobal("fetch", request);
    const stalled = loadCardAssetManifest();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(request.mock.calls[0][1].signal.aborted).toBe(true);
    expect(await stalled).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(await loadCardAssetManifest()).toEqual(manifest);
  });

  it("skips failed URLs briefly across languages and intents without suppressing other English sizes", async () => {
    vi.useFakeTimers();
    const entry = manifest.cards["SP01-001-MR"];
    const cards = { [entry.cardId]: { ...entry, localized: { en: { thumbWebp: "en-thumb.webp", boardWebp: "en-board.webp" } } } };
    vi.stubGlobal("fetch", async () => ({ ok: true, json: async () => ({ ...manifest, cards }) }));
    const resolve = (intent: "thumb" | "board", locale: "en" | "th") => resolveCardAssets(entry.cardId, undefined, intent, faceLanguageFor(locale));
    const initial = await resolve("thumb", "en");
    markCardAssetFailed(initial[0]);
    expect((await resolve("thumb", "th"))[0].url).toBe("/card-assets/en-board.webp");
    expect((await resolve("board", "en")).some(image => image.url === initial[0].url)).toBe(false);
    markCardAssetFailed(initial[1]);
    expect((await resolve("thumb", "en"))[0].artOnly).toBe(true);
    markCardAssetLoaded(initial[0]);
    expect((await resolve("thumb", "en"))[0]).toBe(initial[0]);
    vi.advanceTimersByTime(15_000);
    expect(await resolve("thumb", "th")).toBe(initial);
  });

  it("bounds the failure cache and always preserves the final placeholder", () => {
    vi.useFakeTimers();
    const [legacy, placeholder] = fallbackCardAssets("/first.png");
    markCardAssetFailed(placeholder);
    markCardAssetFailed(legacy);
    expect(fallbackCardAssets("/first.png")).toEqual([placeholder]);
    for (let i = 0; i < 256; i++) markCardAssetFailed({ kind: "legacy", url: "/" + i + ".png" });
    expect(fallbackCardAssets("/first.png")[0]).toEqual(legacy);
    expect(fallbackCardAssets("/255.png")).toEqual([placeholder]);
  });

  it("keeps the second short-card slice from retrying a broken fallback from an older list", async () => {
    vi.stubGlobal("fetch", async () => ({ ok: true, json: async () => manifest }));
    const slices = await resolveCardAssets("SP01-001-MR", "/legacy.png", "board");
    const first = nextCardAssets(nextCardAssets(slices));
    const second = nextCardAssets(slices);
    expect(first[0].url).toContain("detail-960.webp");
    expect(second).toEqual(first);
    expect(slices[0].url).toContain("board-480.webp");
    const placeholder = nextCardAssets(nextCardAssets(first));
    expect(placeholder[0].kind).toBe("placeholder");
    expect(nextCardAssets(placeholder)).toBe(placeholder);
  });

  it("rejects the other rarity's local English preview even in a legacy localized variant", async () => {
    const entry = manifest.cards["SP01-001-MR"];
    const cards = { [entry.cardId]: { ...entry, localized: { en: { thumbWebp: "local-en/SP01-001-SR.png" } } } };
    vi.stubGlobal("fetch", async () => ({ ok: true, json: async () => ({ ...manifest, cards }) }));
    const list = await resolveCardAssets(entry.cardId, undefined, "thumb", "en");
    expect(list.every(item => item.artOnly || item.kind === "placeholder")).toBe(true);
    expect(list.some(item => item.url.includes("local-en/"))).toBe(false);
  });

  it("shares recent lists by exact face and size while bounding retained URL metadata", async () => {
    const cards = Object.fromEntries(Array.from({ length: 128 }, (_, i) => [
      String(i), { cardId: String(i), variants: { boardWebp: i + ".webp" } },
    ]));
    vi.stubGlobal("fetch", async () => ({ ok: true, json: async () => ({ ...manifest, cards }) }));
    const initial = await resolveCardAssets("0", undefined, "board", "en");
    expect(cachedCardAssets("0", undefined, "board", faceLanguageFor("th"))).toBe(initial);
    expect(cachedCardAssets("0", undefined, "board", "zh")).not.toBe(initial);
    expect(cachedCardAssets("0", "/legacy.png", "board", "en")).not.toBe(initial);
    expect(cachedCardAssets("0", undefined, "thumb", "en")).not.toBe(initial);
    for (let i = 1; i < 128; i++) cachedCardAssets(String(i), undefined, "board", "en");
    const rebuilt = cachedCardAssets("0", undefined, "board", "en");
    expect(rebuilt).not.toBe(initial);
    expect(rebuilt).toEqual(initial);
    resetCardAssetManifestForTests();
    expect(cachedCardAssets("0", undefined, "board", "en")).toBeUndefined();
  });

  it("rejects a mismatched manifest entry and falls through invalid sizes without borrowing another print", async () => {
    const cards = {
      A: { cardId: "B", variants: { thumbWebp: "B.webp" } },
      B: { cardId: "B", legacyUrl: "/B.png", variants: { thumbWebp: "B.webp" }, localized: { en: { thumbWebp: 7 } } },
    };
    vi.stubGlobal("fetch", async () => ({ ok: true, json: async () => ({ ...manifest, cards }) }));
    expect(await resolveCardAssets("A", "/A.png", "thumb", "en")).toEqual(fallbackCardAssets("/A.png", "en"));
    expect(await resolveCardAssets("B", undefined, "thumb", "en")).toEqual([
      { kind: "same-origin", artOnly: true, url: "/card-assets/B.webp" }, ...fallbackCardAssets("/B.png", "en"),
    ]);
  });

  it("selects detail, board and thumb objects before the legacy image", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      json: async () => manifest,
    })));

    const resolved = await resolveCardAssets(
      "SP01-001-MR",
      "/cards/SP01-001-MR.png",
      "detail",
    );
    expect(resolved.map((item) => item.kind)).toEqual([
      "same-origin",
      "same-origin",
      "same-origin",
      "legacy",
      "placeholder",
    ]);
    expect(resolved.slice(0, 3).map((item) => item.url)).toEqual([
      "/card-assets/objects/bb/hash/detail-960.webp",
      "/card-assets/objects/bb/hash/board-480.webp",
      "/card-assets/objects/bb/hash/thumb-240.webp",
    ]);
  });

  it("falls back safely when the manifest cannot be loaded", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => {
      throw new Error("offline");
    }));
    await expect(
      resolveCardAssets("UNKNOWN", "/cards/UNKNOWN.png", "thumb"),
    ).resolves.toEqual([
      { kind: "legacy", url: "/cards/UNKNOWN.png" },
      { kind: "placeholder", url: CARD_IMAGE_PLACEHOLDER },
    ]);
  });
});
