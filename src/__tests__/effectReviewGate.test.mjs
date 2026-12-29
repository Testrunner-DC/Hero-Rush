import { expect, it } from "vitest";
import { checkLedger, validateDraft, checkReport, approvedVersion } from "../../scripts/review_card_effects.mjs";

const draft = { base:"old", version:"1.04", cardNo:"SD01-001", print:"SD01-001-UR", before:"原文",
  author:"maker", after:"新文", rule:"", reason:"卡面核对" };
const card = { card_no:draft.cardNo, id:draft.print, effect:draft.after };
it("blocks stale, empty, mismatched and unknown drafts", () => {
  const verify = patch => validateDraft({ ...draft,...patch }, "old", card, {});
  expect(() => verify({})).not.toThrow();
  for (const patch of [{ base:"stale" }, { print:"wrong" }, { reason:" " }, { after:"不匹配" }, { before:"新文" }]) {
    expect(() => verify(patch)).toThrow();
  }
});
it("requires a passed report for this draft and version, and an unbroken review chain", () => {
  const ledger = { initial:"old", current:"old", reviews:[] };
  expect(() => checkLedger(ledger,"new")).toThrow();
  const report = { draft, target:"new", passed:true, summary:"test" };
  const record = approvedVersion(report, "reviewer");
  expect(() => checkReport(record, "new", "reviewer")).not.toThrow();
  for (const patch of [{passed:false}, {target:"stale"}, {draft:{ ...draft, reason:"edited" }}]) {
    expect(() => checkReport({ ...record,...patch }, "new","reviewer")).toThrow();
  }
  const next = { ...ledger, current:"new", reviews:[record] };
  expect(() => checkLedger(next, "new")).not.toThrow();
  for (const patch of [{passed:false}, {reviewer:"other"}, {draft:{...draft,base:"invalid"}}]) {
    expect(() => checkLedger({...next, reviews:[{...record,...patch}]},"new")).toThrow();
  }
});
