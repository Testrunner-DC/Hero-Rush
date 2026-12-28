import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, it, vi } from "vitest";
import { fetchEnglishMetadata, indexEnglishMetadata, printPathFingerprint, readEnglishMetadata } from "./english_catalog_cache.mjs";

const card = {
  card_no: "T-001", rarity: "U", language: "en", card_type: "character",
  level: 2, attribute: "Green", power: 1000, attack_range: 1,
  effect: "ACTI [test] synthetic private sentence", name: "Discarded name",
  image: { url: "https://example.invalid/card-game-public/a.jpg?signature=discarded" },
};
const page = (n, overrides = {}) => Response.json({
  current_page: n, page_count: 2, total: 2,
  list: [{ ...card, rarity: n === 1 ? "U" : "R" }], ...overrides,
});
const wait = async () => {};

it("keeps grouped printed keywords separate from zone and reminder text", async () => {
  const request = vi.fn()
    .mockResolvedValueOnce(page(1, { list: [{ ...card, effect: "【UNIQUE】【DOUBLE ATTACK】\nAUTO【BATTLE】：synthetic" }] }))
    .mockResolvedValueOnce(page(2, { list: [{ ...card, effect: "【BLOCK】(test)\nCOUNTER·ACTI【FIELD】：synthetic【UNIQUE】" }] }));
  const { upstream } = indexEnglishMetadata(await fetchEnglishMetadata({ request, wait }));
  expect(upstream.get("T-001").map(item => item.row[4])).toEqual(["UNIQUE,DOUBLE ATTACK,AUTO", "BLOCK,COUNTER·ACTI"]);
});

it("retains only comparison fields, including separate signatures for ambiguous prints", async () => {
  const request = vi.fn().mockResolvedValueOnce(page(1)).mockResolvedValueOnce(page(2, {
    list: [{ ...card, image: "/b.jpg", effect: "ACTI [test] edited" }],
  }));
  const delay = vi.fn(wait);
  const records = await fetchEnglishMetadata({ request, wait: delay });
  expect(delay).toHaveBeenCalledExactlyOnceWith(1800);
  expect(request).toHaveBeenCalledTimes(2);
  expect(JSON.stringify(records)).not.toMatch(/private|edited|jpg|signature|Discarded|https/);
  const { index, upstream } = indexEnglishMetadata(records);
  expect(index["T-001:U"]).toEqual([printPathFingerprint("/a.jpg"), printPathFingerprint("/b.jpg")]);
  const [first, second] = upstream.get("T-001");
  expect(first.row).toEqual([2, 4, 1000, 1, "ACTI"]);
  expect(first.fingerprint).not.toBe(second.fingerprint);
});

it("preserves the distinction between special stats and zero on non-local prints", async () => {
  const request = vi.fn().mockResolvedValueOnce(page(1, { list: [{ ...card, power: "-", attack_range: 0 }] }))
    .mockResolvedValueOnce(page(2));
  const result = indexEnglishMetadata(await fetchEnglishMetadata({ request, wait }));
  expect(result.upstream.get("T-001")[0].row).toEqual([2, 4, null, 0, "ACTI"]);
});

it.each([
  ["rate limit", () => new Response("", { status: 429 })],
  ["repeated page", () => page(2, { list: [card] })],
  ["mixed languages", () => page(2, { list: [{ ...card, language: "th" }] })],
  ["changed total", () => page(2, { total: 3 })],
  ["redirected HTML", () => new Response("<html>")],
])("stops on %s without retries or a partial index", async (_, fail) => {
  const request = vi.fn().mockResolvedValueOnce(page(1)).mockResolvedValueOnce(fail());
  await expect(fetchEnglishMetadata({ request, wait })).rejects.toThrow();
  expect(request).toHaveBeenCalledTimes(2);
});

it("continues at the interrupted page on a later manual run without exposing partial rows", async () => {
  const folder = await mkdtemp(join(tmpdir(), "hra-resume-"));
  const dir = pathToFileURL(folder + sep);
  const partial = new URL("en-v3.partial.json", dir);
  const request = vi.fn().mockResolvedValueOnce(page(1, { list: [{ ...card, attribute: "Purple" }] }))
    .mockRejectedValueOnce(new DOMException("timeout", "TimeoutError"))
    .mockResolvedValueOnce(page(2, { list: [{ ...card, attribute: "Orange", rarity: "R" }] }));
  try {
    await expect(readEnglishMetadata({ dir, request, wait })).rejects.toThrow("page 2 (TimeoutError)");
    expect(await readFile(partial, "utf8")).not.toMatch(/private|signature|jpg|https/);
    await expect(readEnglishMetadata({ dir, offline: true, request })).rejects.toThrow("No complete");
    const result = await readEnglishMetadata({ dir, request, wait });
    expect(result.upstream.get("T-001").map(item => item.row[1])).toEqual([5, 6]);
    expect(request.mock.calls.map(([url]) => new URL(url).searchParams.get("page"))).toEqual(["1", "2", "2"]);
    await expect(readFile(partial)).rejects.toMatchObject({ code: "ENOENT" });
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

it("shares one complete snapshot and keeps the prior copy when refresh fails", async () => {
  const folder = await mkdtemp(join(tmpdir(), "hra-en-test-"));
  const dir = pathToFileURL(folder + sep);
  const file = new URL("en-v3.json", dir);
  const request = vi.fn().mockResolvedValueOnce(page(1)).mockResolvedValueOnce(page(2));
  try {
    await expect(readEnglishMetadata({ dir, offline: true, request })).rejects.toThrow("No complete");
    expect(request).not.toHaveBeenCalled();
    const fresh = await readEnglishMetadata({ dir, request, wait });
    expect(await readEnglishMetadata({ dir, request })).toEqual(fresh);
    expect(request).toHaveBeenCalledTimes(2);
    const cached = JSON.parse(await readFile(file, "utf8"));
    const stale = JSON.stringify({ ...cached, time: 1 });
    await writeFile(file, stale);
    request.mockResolvedValueOnce(new Response("", { status: 503 }));
    await expect(readEnglishMetadata({ dir, request })).rejects.toThrow("503");
    expect(await readFile(file, "utf8")).toBe(stale);
    const offline = await readEnglishMetadata({ dir, offline: true, request });
    expect(offline.index).toEqual(fresh.index);
    expect(request).toHaveBeenCalledTimes(3);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});
