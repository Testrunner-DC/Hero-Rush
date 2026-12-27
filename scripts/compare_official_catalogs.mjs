import { writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { readEnglishMetadata, readSimplifiedMetadata } from "./english_catalog_cache.mjs";

const colors = ["", "红色", "黄色", "蓝色", "绿色", "紫色", "橙色", "通用"];
const unique = values => [...new Set(values)].sort();

function groups(prints, language) {
  const byId = new Map();
  for (const [id, rarity, path, ...values] of prints) {
    const character = language === "en" ? values.length > 0 : values[0] === "character";
    const category = character ? "character" : language === "en" ? "other" : values[0];
    const stats = !character ? null : language === "en" ? values[1].slice(0, 4)
      : [values[1], colors.indexOf(values[2]), values[3], values[4]];
    if (!byId.has(id)) byId.set(id, []);
    byId.get(id).push({ rarity, path, category, stats });
  }
  return byId;
}

function statSignature(rows) {
  return unique(rows.filter(r => r.stats).map(r => JSON.stringify(r.stats)));
}

function summary(rows) {
  const paths = rows.map(r => r.path).filter(Boolean);
  return {
    rarity: rows.map(r => r.rarity).sort(),
    types: unique(rows.map(r => r.category)),
    repeatedPath: paths.length !== new Set(paths).size,
    missingPath: paths.length < rows.length,
    incomplete: rows.some(r => r.stats && (r.stats.includes(null) || r.stats[1] < 1)),
  };
}

// Catalog order and localized image paths do not establish cross-language
// print identity. Compare multisets per number, independent of either order.
export function compareOfficialCatalogs(english, simplified) {
  const en = groups(english.prints, "en");
  const zh = groups(simplified.prints, "zh-CN");
  const ids = unique([...en.keys(), ...zh.keys()]);
  const report = {
    captured: { en: english.time, zh: simplified.time },
    records: { en: english.count, zh: simplified.count },
    ids: { en: en.size, zh: zh.size, common: 0 },
    consistentCharacters: 0,
    otherWithChineseImpact: 0,
    uniqueStatPairs: 0,
    ambiguousGroups: [],
    exceptions: [],
  };
  for (const id of ids) {
    const a = en.get(id) ?? [];
    const b = zh.get(id) ?? [];
    const left = summary(a);
    const right = summary(b);
    const issues = [];
    if (!a.length || !b.length) issues.push(!a.length ? "missingEnglish" : "missingChinese");
    else {
      report.ids.common++;
      if (left.rarity.join() !== right.rarity.join()) issues.push("rarity");
      const characters = left.types.join() === "character" && right.types.join() === "character";
      if (characters) {
        const x = statSignature(a);
        const y = statSignature(b);
        if (left.incomplete || right.incomplete) issues.push("incomplete");
        else if (x.length !== 1 || y.length !== 1 || x[0] !== y[0]) issues.push("stats");
        else report.consistentCharacters++;
      } else if (left.types.join() === "other" && right.types.join() === "impact") {
        report.otherWithChineseImpact++;
      } else issues.push("type");
      for (const rarity of unique([...left.rarity, ...right.rarity])) {
        const x = a.filter(r => r.rarity === rarity);
        const y = b.filter(r => r.rarity === rarity);
        if (x.length > 1 || y.length > 1) report.ambiguousGroups.push({ id, rarity, en: x.length, zh: y.length });
        if (characters && x.length === 1 && y.length === 1 && !left.incomplete && !right.incomplete
          && statSignature(x)[0] === statSignature(y)[0]) report.uniqueStatPairs++;
      }
    }
    if (left.repeatedPath || right.repeatedPath) issues.push("repeatedPath");
    if (left.missingPath || right.missingPath) issues.push("missingPath");
    if (issues.length) report.exceptions.push({ id, issues, en: left, zh: right });
  }
  return report;
}

async function main() {
  const offline = !process.argv.includes("--online");
  const options = { offline, progress: page => console.log("Reading page", page) };
  const en = await readEnglishMetadata(options);
  const zh = await readSimplifiedMetadata(options);
  const report = compareOfficialCatalogs(en, zh);
  await writeFile(new URL("../.tmp/print-audit/official-comparison.json", import.meta.url), JSON.stringify(report, null, 2) + "\n");
  console.log("Common numbers", report.ids.common, "consistent characters", report.consistentCharacters,
    "non-characters listed as impact in Chinese", report.otherWithChineseImpact);
  console.log("Unique character stat pairs", report.uniqueStatPairs, "ambiguous groups", report.ambiguousGroups.length);
  console.table(report.exceptions.map(({ id, issues }) => ({ id, issues: issues.join(", ") })));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
