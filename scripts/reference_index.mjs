import { readFile, writeFile } from "node:fs/promises";
import { compareOfficialCatalogs } from "./compare_official_catalogs.mjs";
import { compareEnglishCatalog } from "./english_catalog_gaps.mjs";
import { readEnglishMetadata, readSimplifiedMetadata } from "./english_catalog_cache.mjs";
import { reviewPrintExceptions } from "./english_print_review.mjs";

// This small lookup index never gets merged into the deck or rules database.
const { cards } = JSON.parse(await readFile(new URL("../public/cards.json", import.meta.url), "utf8"));
const en = await readEnglishMetadata({ offline: true });
const zh = await readSimplifiedMetadata({ offline: true });
const review = reviewPrintExceptions(en.upstream);
if (review.length) throw Error("Review changed English prints: " + review.join(", "));
const report = compareOfficialCatalogs(en, zh);
const { missing, catalogIds, covered } = compareEnglishCatalog(cards, en);
if (report.ids.common !== catalogIds || report.ids.zh !== catalogIds) throw Error("Catalog identities differ");
const issues = new Map(report.exceptions.map(entry => [entry.id, entry.issues]));
const impacts = new Set(zh.prints.filter(row => row[3] === "impact").map(row => row[0]));
const index = {};
for (const row of missing) {
  const problem = issues.get(row.id) ?? [];
  const review = row.kind === "review" || problem.some(p => !["repeatedPath", "rarity"].includes(p));
  const stats = !review && row.kind === "characters" ? en.upstream.get(row.id)[0].row.slice(0, 4) : [];
  const english = en.prints.filter(item => item[0] === row.id);
  const chinese = zh.prints.filter(item => item[0] === row.id);
  // Narrow exception: the EN type says character but all its character fields
  // are absent. Stop applying this decision once either source changes.
  const starterImpact = /^SD0[56]-019$/.test(row.id) && english.length === 1 && chinese.length === 1
    && english[0][1] === "C" && chinese[0][1] === "C" && chinese[0][3] === "impact"
    && JSON.stringify(english[0][4]) === JSON.stringify([null, -1, null, null, ""])
    && english[0][3] === "3973e022e93220f9212c18d0";
  const type = starterImpact ? "impact-zh" : stats.length ? "character" : !review && impacts.has(row.id) ? "impact" : "review";
  index[row.id] = [type, row.rarities.join("/"), ...stats];
}
const path = new URL("../src/features/catalog/referenceIndex.json", import.meta.url);
const text = JSON.stringify(index, null, 0) + "\n";
if (process.argv.includes("--write")) await writeFile(path, text);
else if ((await readFile(path, "utf8")).trim() !== text.trim()) throw Error("Rebuild and review referenceIndex.json");
console.log("Reference index:", covered, "local,", missing.length, "lookup only,", catalogIds, "total.");
