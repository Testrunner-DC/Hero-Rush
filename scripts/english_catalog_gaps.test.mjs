import { expect, it } from "vitest";
import { indexEnglishMetadata } from "./english_catalog_cache.mjs";
import { catalogCsv, compareEnglishCatalog, missingCsv } from "./english_catalog_gaps.mjs";

const a = "a".repeat(24);
const b = "b".repeat(24);
const character = [3, 1, 2000, 2, "ACTI"];
const fixture = (cards, prints) => compareEnglishCatalog(
  cards.map(([id, rarity_code], i) => ({ id: String(i), card_no: id, rarity_code })),
  indexEnglishMetadata({ time: 1, count: prints.length, prints }),
);

it("counts prints and normalized rule numbers independently and preserves ambiguity", () => {
  const report = fixture([
    ["TT01-001", "TR"], ["TT01-001（金）", "TR"], ["TT01-001（银）", "TR"],
    ["TT01-002", "PR"], ["TT01-003", "R"], ["TT01-004", "C"],
  ], [
    ["TT01-001", "TR", a, a, character], ["TT01-001", "TR", b, a, character],
    ["TT01-002", "ER", b], ["TT01-003", "R", a, a, character],
    ["TT02-001", "SEC", a], ["TT02-001", "SEC", a],
  ]);
  expect(report.localIds).toBe(4);
  expect(report.localOnly).toEqual(["TT01-004"]);
  expect(report.covered).toBe(3);
  expect(report.matches).toEqual({ exact: 1, ambiguous: 2, differentRarity: 1, absentNumber: 2 });
  expect(report.missing).toMatchObject([{ id: "TT02-001", kind: "other", prints: 2, ambiguous: true, repeatedPath: true }]);
  expect(missingCsv(report.missing).trim().split("\r\n")).toHaveLength(2);
  expect(report.catalog.map(item => item.localId)).toEqual(["", "", "", "4", "", ""]);
  expect(report.catalog.map(item => item.pathNumber)).toEqual([1, 2, 1, 1, 1, 1]);
  expect(catalogCsv(report.catalog).trim().split("\r\n")).toHaveLength(7);
});

it("retains source order, escapes headings, and never assigns an ambiguous local ID", () => {
  const report = fixture([["TT01-002", "R"], ["TT01-002（金）", "R"]], [
    ["TT01-002", "R", a, b, [3, 5, 2000, 0, "ACTI,TRIG"]],
    ["TT01-001", "C", null],
  ]);
  const lines = catalogCsv(report.catalog).split("\r\n");
  expect(lines[1]).toBe('1,TT01-002,R,1,1,同号同罕贵待核,,角色,紫,3,2000,0,"ACTI,TRIG"');
  expect(lines[2]).toBe("2,TT01-001,C,1,,缺卡号,,非角色,,,,,");
});

it("only suggests review when both numbers have stable text, non-empty headings and identical stats", () => {
  const empty = [3, 1, 2000, 2, ""];
  const report = fixture([["ZZ01-001", "R"], ["ZZ01-002", "R"], ["ZZ01-003", "R"]], [
    ["ZZ01-001", "R", a, a, character], ["ZZ01-002", "R", a, a, empty],
    ["ZZ01-003", "R", a, b, character], ["ZZ01-003", "MR", b, a, character],
    ["AA01-001", "U", b, a, character], ["AA01-001", "MR", a, a, character],
    ["AA01-002", "U", a, a, empty], ["AA01-003", "U", a, b, character],
    ["AA01-004", "R", a, a, character], ["AA01-004", "MR", b, b, character],
    ["AA01-005", "U", a, a, [4, 1, 2000, 2, "ACTI"]],
  ]);
  expect(report.candidateCount).toBe(1);
  expect(report.missing.map(item => item.reviewCandidates)).toEqual([["ZZ01-001"], [], [], [], []]);
});

it("flags special rows and compares wording, headings and numbers separately", () => {
  const report = fixture([], [
    ["TT01-001", "R", a, a, character], ["TT01-001", "MR", b, b, character],
    ["TT01-002", "C", b, b, [null, -1, null, null, ""]],
    ["TT01-003", "R", a, a, character], ["TT01-003", "MR", b, b, [4, 1, 2000, 2, "TRIG"]],
    ["TT01-004", "U", a, b, [5, 6, 1000, 1, "AUTO"]],
  ]);
  expect(report.uncertain).toEqual(["TT01-002", "TT01-003"]);
  expect(report.series.TT01).toMatchObject({ ids: 4, prints: 6, missing: 4, characters: 2, review: 2 });
  expect(report.differences).toMatchObject([
    { id: "TT01-001", changed: true, statDifference: false, headingDifference: false },
    { id: "TT01-003", changed: true, statDifference: true, headingDifference: true },
  ]);
  expect(missingCsv(report.missing)).toContain("TT01-004,角色,橙");
});
