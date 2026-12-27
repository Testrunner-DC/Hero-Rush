import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { readEnglishMetadata, readSimplifiedMetadata } from "./english_catalog_cache.mjs";
import { compareEnglishCatalog } from "./english_catalog_gaps.mjs";
import { compareOfficialCatalogs } from "./compare_official_catalogs.mjs";

const printIssues = new Set(["rarity", "missingPath", "repeatedPath"]);
const sorted = values => [...new Set(values)].sort();
const matches = (a, b) => a?.length > 0 && b?.length > 0 && a.every(value => value.trim())
  && JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));
const read = async path => JSON.parse(await readFile(new URL(path, import.meta.url), "utf8"));

// Keep bilingual data conflicts, print ambiguity and implementation status
// separate. No result from this report is a runtime card or an asset alias.
export function reviewEffects(gaps, comparison, implementations, baseline) {
  const records = new Map(implementations.map(row => [row.cardNo, row]));
  const contracts = new Map(baseline.capabilities.map(row => [row.identity, row]));
  if (records.size !== implementations.length || contracts.size !== baseline.capabilities.length)
    throw Error("Duplicate implementation or capability identity");
  const issues = new Map(comparison.exceptions.map(row => [row.id, row.issues]));
  const ambiguous = new Set(comparison.ambiguousGroups.map(row => row.id));
  const variants = new Set(gaps.differences.map(row => row.id));
  const conflicts = id => [
    ...(issues.get(id) ?? []).filter(issue => !printIssues.has(issue)),
    ...(variants.has(id) ? ["variant"] : []),
  ];

  function inspect(id) {
    const record = records.get(id);
    const problems = conflicts(id);
    const effects = [];
    if (!record?.effectIds.length || !record.tests.length || !record.ruleRefs.length
      || sorted(record.effectIds).length !== record.effectIds.length) problems.push("manifest");
    for (const effectId of record?.effectIds ?? []) {
      const capability = contracts.get(id + ":" + effectId);
      if (capability?.cardNo !== id || capability.effectId !== effectId || !capability.owner
        || capability.owner === "unresolved" || !matches(capability.tests, record.tests)
        || !matches(capability.ruleRefs, record.ruleRefs)) {
        problems.push("contract:" + effectId);
        continue;
      }
      const { owner, runtime } = capability;
      effects.push({ effectId, owner, trigger: runtime?.trigger, activation: runtime?.activation });
    }
    return { id, problems, effects, ruleRefs: record?.ruleRefs, tests: record?.tests };
  }

  const series = {};
  const rows = gaps.missing.map(item => {
    const { id, code, kind } = item;
    const candidates = sorted(item.reviewCandidates).map(inspect);
    const problems = conflicts(id);
    const prints = sorted([
      ...(issues.get(id) ?? []).filter(issue => printIssues.has(issue)),
      ...(ambiguous.has(id) || item.ambiguous ? ["ambiguous"] : []),
      ...(item.repeatedPath ? ["repeatedPath"] : []),
    ]);
    const review = problems.length || kind === "review" ? "conflict"
      : kind === "other" ? "other"
      : !candidates.length ? "unmatched"
      : candidates.some(c => c.problems.length) ? "blocked"
      : candidates.length > 1 ? "multiple" : "single";
    const counts = series[code] ??= { single: 0, multiple: 0, unmatched: 0, other: 0, conflict: 0, blocked: 0, printFlags: 0 };
    counts[review]++;
    if (prints.length) counts.printFlags++;
    return { id, review, problems, prints, candidates };
  });
  return { captured: comparison.captured, ruleset: baseline.rulesetVersion, changeId: baseline.changeId, series, rows };
}

async function main() {
  const [cards, en, zh, implementations, baseline] = await Promise.all([
    read("../public/cards.json"), readEnglishMetadata({ offline: true }), readSimplifiedMetadata({ offline: true }),
    read("../packages/game-core/src/v2/cards/implementations.v2.json"),
    read("../packages/game-core/src/v2/contracts/capability-contracts.v2.json"),
  ]);
  const report = reviewEffects(compareEnglishCatalog(cards.cards, en), compareOfficialCatalogs(en, zh), implementations, baseline);
  await writeFile(new URL("../.tmp/print-audit/effect-review.json", import.meta.url), JSON.stringify(report, null, 2) + "\n");
  console.table(report.series);
  console.log(report.rows.length, "missing numbers. Manual review only. Print flags can overlap.");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
