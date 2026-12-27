import { expect, it } from "vitest";
import { effectFingerprint, reviewPrintExceptions } from "./english_print_review.mjs";

function example() {
  const pair = () => ["MR", "GR"].map(rarity => ({ rarity, fingerprint: "3c35d42820a99b76c1884aca" }));
  return new Map([
    ["SP01-009", [
      { rarity: "MR", fingerprint: "1a9b568c9997a060f6126266" },
      { rarity: "SR", fingerprint: "4fd8971642af1a6534b51233" },
    ]],
    ["SP01-064", pair()], ["SP01-065", pair()],
  ]);
}

it("ignores spacing and canonical Unicode variations but catches changed quantities", () => {
  expect(effectFingerprint("  café\n1  ")).toBe(effectFingerprint("cafe\u0301 1"));
  expect(effectFingerprint("A 1")).not.toBe(effectFingerprint("A 2"));
});

it("requires review when an exception is corrected, removed, added or duplicated", () => {
  const prints = example();
  const expected = new Map([...prints].flatMap(([id, rows]) => rows.map(({ rarity, fingerprint }) => [id + ":" + rarity, fingerprint])));
  expect(reviewPrintExceptions(prints, expected)).toEqual([]);
  const [mr, sr] = prints.get("SP01-009");
  mr.fingerprint = sr.fingerprint;
  prints.get("SP01-065").pop();
  prints.get("SP01-064").push({ rarity: "R" }, { rarity: "MR" });
  expect(reviewPrintExceptions(prints, expected)).toEqual([
    "changed effect SP01-009:MR", "new print SP01-064:R", "duplicate print SP01-064:MR", "missing print SP01-065:GR",
  ]);
});

it("tracks the reviewed FIELD and BATTLE placements independently", () => {
  const errors = reviewPrintExceptions(new Map([
    ["SP01-035", [{ rarity: "R", fingerprint: "ff3b1f5b756c452febee908c" }]],
    ["SP01-039", [{ rarity: "R", fingerprint: "ff3b1f5b756c452febee908c" }]],
  ]));
  expect(errors.filter(message => !message.startsWith("missing print "))).toEqual(["changed effect SP01-039:R"]);
  expect(errors.filter(message => message.startsWith("missing print "))).toHaveLength(20);
});
