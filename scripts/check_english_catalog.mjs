import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { reviewPrintExceptions } from "./english_print_review.mjs";
import { readEnglishMetadata } from "./english_catalog_cache.mjs";

// Compare fields, headings and reviewed fingerprints. Never fetch art or retain rule paragraphs.
const { cards } = JSON.parse(await readFile(new URL("../public/cards.json", import.meta.url), "utf8"));
const expectedDigest = "42d88590957a5e8a71af62dcda2f808b8cf1201d37bc59e537da8e02097d09cf";
const rules = new Map();
for (const card of cards.filter(item => item.card_type === 1)) {
  const row = [card.cost, card.attribute, Number(card.power), card.r, card.abilityKinds];
  if (typeof card.abilityKinds !== "string" || card.dp_value * 500 !== row[2] || card.pp_value !== row[3] + 1) {
    throw Error(`Invalid derived English fields for ${card.id}`);
  }
  if (rules.has(card.card_no) && JSON.stringify(rules.get(card.card_no)) !== JSON.stringify(row)) {
    throw Error(`Inconsistent prints for ${card.card_no}`);
  }
  rules.set(card.card_no, row);
}
const sorted = [...rules].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
const digest = createHash("sha256").update(JSON.stringify(sorted)).digest("hex");
if (process.argv.includes("--online") || process.argv.includes("--offline")) {
  const { upstream, count, time } = await readEnglishMetadata({
    offline: process.argv.includes("--offline"),
    progress: (page, pages) => console.log("English metadata page", page, "/", pages ?? "?"),
  });
  console.log("English metadata collected at", new Date(time).toISOString());
  const conflicts = reviewPrintExceptions(upstream);
  for (const [id, local] of sorted) {
    const variants = upstream.get(id.replace(/（[金银]）$/, "")) ?? [];
    // The cached scraper did not recognize the bracketed BLOCK on CB01-005.
    const same = row => JSON.stringify(id === "CB01-005" && row[4] === "TRIG,COUNTER·ACTI"
      ? [...row.slice(0, 4), "BLOCK," + row[4]] : row) === JSON.stringify(local);
    // SP01-009 MR currently lacks the SR's TRIG line. Check the precise exception, not a blanket skip.
    if (!variants.some(v => same(v.row))) conflicts.push(id);
    for (const { rarity, row } of variants) {
      if (same(row)) continue;
      if (id === "SP01-009" && rarity === "MR" && row[4] === "ACTI" && local[4] === "ACTI,TRIG"
          && same([...row.slice(0, 4), local[4]]) && variants.some(v => v.rarity === "SR" && same(v.row))) {
        console.warn("SP01-009 MR lacks TRIG, using the English SR for both prints pending clarification.");
      } else conflicts.push(`${id} ${rarity}`);
    }
  }
  if (conflicts.length) throw Error("Review English differences: " + conflicts.join(", "));
  console.log(`English comparison passed for ${rules.size} local characters against ${count} English print records.`);
}
if (digest !== expectedDigest) throw Error(`English reference fields changed. Review the online comparison before updating the baseline (${digest}).`);
console.log(`English stat and heading baseline passed for ${rules.size} character IDs.`);
