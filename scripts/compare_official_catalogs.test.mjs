import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { expect, it, vi } from "vitest";
import { readSimplifiedMetadata, readEnglishMetadata } from "./english_catalog_cache.mjs";
import { compareOfficialCatalogs } from "./compare_official_catalogs.mjs";

const card = {
  card_no: "XX01-001", language: "zh-CN", rarity: "C", card_type: "character",
  level: 2, attribute: "紫色", power: 3000, attack_range: 0,
  image: "https://example.invalid/foo.png?signature=secret", name: "private", effect: "secret",
};
const page = data => Response.json({ current_page: 1, page_count: 1, total: 1, list: [data] });

it("isolates simplified and English caches, does not retain artwork or prose and refuses mixed languages", async () => {
  const folder = await mkdtemp(join(tmpdir(), "hra-bilingual-"));
  const dir = pathToFileURL(folder + sep);
  try {
    const request = vi.fn().mockResolvedValueOnce(page({ ...card, language: "en" })).mockResolvedValueOnce(page(card));
    await expect(readSimplifiedMetadata({ dir, request })).rejects.toThrow("identity");
    const snapshot = await readSimplifiedMetadata({ dir, request });
    expect(request.mock.calls[1][0]).toContain("language=zh-CN");
    expect(await readSimplifiedMetadata({ dir, request, offline: true })).toEqual(snapshot);
    expect(request).toHaveBeenCalledTimes(2);
    expect(snapshot.prints[0].slice(3)).toEqual(["character", 2, "紫色", 3000, 0]);
    expect(await readFile(new URL("zh-CN-v1.json", dir), "utf8")).not.toMatch(/private|secret|https|png|signature/);
    await expect(readEnglishMetadata({ dir, request, offline: true })).rejects.toThrow("No complete");
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

it("compares unordered rarity groups, incomplete types, missing rows, zero range and color mismatches", () => {
  const snapshot = prints => ({ time: 1, count: prints.length, prints });
  const en = (id, rarity) => [id, rarity, "en", "fingerprint", [2, 5, 3000, 0, ""]];
  const cn = (id, rarity) => [id, rarity, "zh", "character", 2, "紫色", 3000, 0];
  const report = compareOfficialCatalogs(snapshot([
    en("A", "R"), en("B", "MR"), [...en("B", "SR").slice(0, 2), "en2", ...en("B", "SR").slice(3)],
    ["C", "C", "en", "fp", [null, -1, null, null, ""]], ["D", "R", "en"], en("E", "R"), en("F", "R"),
  ]), snapshot([
    ["D", "R", "zh", "impact", null, "", null, null],
    ["C", "C", "zh", "impact", null, "橙色", null, null],
    cn("B", "SR"), cn("B", "SR"), cn("A", "R"),
    ["E", "R", "zh", "character", 2, "橙色", 3000, 0],
  ]));
  expect(report.consistentCharacters).toBe(2);
  expect(report.uniqueStatPairs).toBe(1);
  expect(report.otherWithChineseImpact).toBe(1);
  expect(report.ambiguousGroups).toEqual([{ id: "B", rarity: "SR", en: 1, zh: 2 }]);
  expect(report.exceptions.map(x => x.issues)).toEqual([["rarity", "repeatedPath"], ["type"], ["stats"], ["missingChinese"]]);
});
