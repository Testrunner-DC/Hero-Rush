import { pathToFileURL } from "node:url";
import { fetchEffectSignals } from "./english_catalog_cache.mjs";
import { effectFingerprint } from "./english_print_review.mjs";

// Triage, not translation. Keep every distinct print reading, including outliers.
const signals = {
  turn: [/本回合|这个回合|当前回合/g, /\bthis turn\b/gi],
  once: [/回合1次/g, /once per turn/gi],
  optional: [/可以/g, /\bmay\b/gi],
  then: [/如此做后/g, /\bif (?:you|they|your opponent) do\b/gi],
  upTo: [/最多/g, /\bup to\b/gi],
  random: [/随机/g, /\brandom(?:ly)?\b/gi],
  original: [/原本/g, /\boriginal\b/gi],
  move: [/战基移动/g, /battle[- ]base move/gi],
  unique: [/唯一/g, /\bunique\b/gi],
  featureSource: [/因特征含有【[^】]+】的角色效果/g, /effect of a character with\s*【/gi],
  preAttachment: [/即将被结附/g, /would have a card attached/gi],
  placeInBattle: [/放置进我方战区/g, /(?:on|in)to (?:your )?battle\b/gi],
  baseCard: [/我方基地1张卡(?!组)/g, /1 of your cards in base\b/gi],
};

export function projectPrint({ language, card_no: id, rarity, card_type: type, effect }) {
  const text = (effect ?? "").normalize("NFKC").replace(/\s+/g, " ").trim().replace(/^(?:无效果|-)$/, "");
  const counts = {};
  for (const [name, pair] of Object.entries(signals)) {
    counts[name] = text.match(pair[language === "en" ? 1 : 0])?.length ?? 0;
  }
  // Ignore reminder numbering and the many implicit singulars in translations.
  counts.numbers = (text.replace(/【[^】]*】/g, "").replace(/\bsecond\b/gi, "2").match(/\d+/g) ?? []).filter(n => n !== "1").sort().join(",");
  return { id, rarity, type, counts, fingerprint: effectFingerprint(text) };
}

function group(rows) {
  const groups = new Map();
  for (const row of rows) {
    if (!groups.has(row.id)) groups.set(row.id, []);
    groups.get(row.id).push(row);
  }
  return groups;
}

export function compareSignals(zh, en) {
  const left = group(zh), right = group(en);
  const result = { rows: [zh.length, en.length], characters: 0, missing: [], types: [], variants: [], flags: {} };
  for (const id of [...new Set([...left.keys(), ...right.keys()])].sort()) {
    const a = left.get(id), b = right.get(id);
    if (!a || !b) { result.missing.push(id); continue; }
    const readings = (rows, value) => JSON.stringify([...new Set(rows.map(value))].sort());
    if (readings(a, r => r.type) !== readings(b, r => r.type)) result.types.push(id);
    if (!a.some(r => r.type === "character")) continue;
    result.characters++;
    if ([a, b].some(rows => new Set(rows.map(r => r.fingerprint)).size > 1)) result.variants.push(id);
    for (const key of Object.keys(a[0].counts)) {
      const value = r => r.counts[key];
      if (readings(a, value) !== readings(b, value)) (result.flags[key] ??= []).push(id);
    }
  }
  return result;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (!process.argv.includes("--online")) throw Error("Manual check only. Pass --online to read both catalogs.");
  const zh = await fetchEffectSignals("zh-CN", projectPrint);
  const en = await fetchEffectSignals("en", projectPrint);
  console.log(JSON.stringify(compareSignals(zh.prints, en.prints), null, 2));
}
