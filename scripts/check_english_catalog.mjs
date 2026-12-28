import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { reviewPrintExceptions } from "./english_print_review.mjs";
import { readEnglishMetadata } from "./english_catalog_cache.mjs";

// Compare fields, headings and reviewed fingerprints. Never fetch art or retain rule paragraphs.
const { cards } = JSON.parse(await readFile(new URL("../public/cards.json", import.meta.url), "utf8"));
const expectedDigest = "b6e549c7d3bc6692498e843e66aacb6ca7a3384e8e87a11944d2d085b7d83ba9";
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
    // Legacy v3 metadata omitted leading bracketed keywords on these reviewed prints.
    const legacy = {
      "SD05-001": ["TRIG", "UNIQUE", "43663730b80d11f718e3f417"],
      "SD05-002": ["COUNTER·ACTI", "UNIQUE", "b29c29c1d41bd4d4147c5010"],
      "SD05-003": ["TRIG", "UNIQUE,QUICK ATTACK", "c16b7e3c2976b1ab23a129cc"],
      "SD05-004": ["TRIG", "UNIQUE", "146c9eced2632de3c0a0f300"],
      "SD05-005": ["TRIG", "UNIQUE", "e7ae862369807d4f0e14fc85"],
      "SD05-011": ["TRIG", "COUNTER", "ad765df21d68ec8606839704"],
      "SD05-012": ["AUTO,ACTI", "BLOCK", "f8a97f13a466ffa9bd1c4d92"],
      "SD06-001": ["TRIG", "UNIQUE,ONSLAUGHT", "8a2a304ebaff5340ddbbdb55"],
      "CB01-005": ["TRIG,COUNTER·ACTI", "BLOCK", "351ed04e1916a731f0ed7d6f"],
      "CB01-007": ["AUTO,ACTI", "UNIQUE,COUNTER", "e8f7260a0f0d93145cdfac40"],
      "PB02-021": ["AUTO,ACTI", "UNIQUE,COUNTER", "e8f7260a0f0d93145cdfac40"],
      "BP02-067": ["AUTO", "UNIQUE,DOUBLE ATTACK", "eea6a27971add02aa0f7e901"],
    }[id];
    const same = (row, fingerprint) => JSON.stringify(legacy && fingerprint === legacy[2] && row[4] === legacy[0]
      ? [...row.slice(0, 4), legacy[1] + "," + row[4]] : row) === JSON.stringify(local);
    // SP01-009 MR currently lacks the SR's TRIG line. Check the precise exception, not a blanket skip.
    if (!variants.some(v => same(v.row, v.fingerprint))) conflicts.push(id);
    for (const { rarity, row, fingerprint } of variants) {
      if (same(row, fingerprint)) continue;
      if (id === "SP01-009" && rarity === "MR" && row[4] === "ACTI" && local[4] === "ACTI,TRIG"
          && same([...row.slice(0, 4), local[4]]) && variants.some(v => v.rarity === "SR" && same(v.row, v.fingerprint))) {
        console.warn("SP01-009 MR lacks TRIG, using the English SR for both prints pending clarification.");
      } else conflicts.push(`${id} ${rarity}`);
    }
  }
  if (conflicts.length) throw Error("Review English differences: " + conflicts.join(", "));
  console.log(`English comparison passed for ${rules.size} local characters against ${count} English print records.`);
}
if (digest !== expectedDigest) throw Error(`English reference fields changed. Review the online comparison before updating the baseline (${digest}).`);
console.log(`English stat and heading baseline passed for ${rules.size} character IDs.`);
