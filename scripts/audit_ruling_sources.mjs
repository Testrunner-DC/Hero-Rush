// Metadata only. A catalog match requests review, never automatic publication.
import { readFile } from "node:fs/promises";
import { fetchEffectSignals } from "./english_catalog_cache.mjs";

const read = async path => JSON.parse(await readFile(new URL("../" + path, import.meta.url), "utf8"));
const local = new Set((await read("public/cards.json")).cards.map(c => c.card_no));
const series = (key, size) => Array.from({ length: size }, (_, i) => key + "-" + String(i + 1).padStart(3, "0"));
const candidates = [...series("TB02", 4), ...series("PB03", 14), ...series("EB02", 6)];
const corrections = "SD01-006 BP01-061 SD02-006 BP01-032 SD02-001 SD02-002 PB01-003 SD03-006 SP01-026 SP01-043 TB02-004 PB02-015 BP01-101 BP01-054".split(" ");
const online = process.argv.includes("--online");
const indexes = {};
for (const [lang, key] of [["en", "en-v3"], ["zh-CN", "zh-CN-v1"]]) {
  const data = online
    ? await fetchEffectSignals(lang, c => [c.card_no, c.rarity])
    : await read(".tmp/print-audit/" + key + ".json");
  if (!data.count || data.prints.length !== data.count || !data.prints.every(r => typeof r[0] === "string" && r[0])) {
    throw Error("Incomplete catalog " + lang);
  }
  indexes[lang] = new Set(data.prints.map(r => r[0]));
  console.log(lang, online ? "live" : "cache", new Date(data.time).toISOString(), data.count);
}
const presence = no => ({ no, local: local.has(no), en: indexes.en.has(no), zh: indexes["zh-CN"].has(no) });
console.table(corrections.map(presence));
console.log("Candidate matches", candidates.length, candidates.map(presence).filter(r => r.local || r.en || r.zh));
