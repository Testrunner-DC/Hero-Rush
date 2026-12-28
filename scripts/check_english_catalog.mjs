import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { reviewPrintExceptions } from "./english_print_review.mjs";
import { readEnglishMetadata } from "./english_catalog_cache.mjs";

// Compare fields, headings and reviewed fingerprints. Never fetch art or retain rule paragraphs.
const { cards } = JSON.parse(await readFile(new URL("../public/cards.json", import.meta.url), "utf8"));
const expectedDigest = "abd6ad25aea538460b42c82ba17f84f3f06eedf36088f3a71cf277e933e6ec80";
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
      "BP02-001": ["TRIG", "UNIQUE", "6cb49ecd8ffc23e4d7d4d3ff"],
      "BP02-002": ["ACTI", "UNIQUE", "33e16fcc3ce39d5bf6fe1799"],
      "BP02-007": ["AUTO,ACTI", "UNIQUE", "1f10a0d68e6566f16489339b"],
      "BP02-010": ["AUTO,TRIG", "UNIQUE,BLOCK", "44997dd52c67676a072a8a04"],
      "BP02-011": ["AUTO,TRIG", "ASSAULT", "c04f1e3e01dac9f9aa490739"],
      "BP02-013": ["AUTO,ACTI", "UNIQUE", "97e0f7b86f9deb0bc53be689"],
      "BP02-015": ["TRIG,TRIG", "UNIQUE", "e95110ec5961e18c6bba7873"],
      "BP02-016": ["ACTI", "UNIQUE", "8e07a72e969ad5265200963f"],
      "BP02-017": ["ACTI", "UNIQUE", "40b56bb08bb9b14b85535563"],
      "BP02-021": ["TRIG,TRIG", "UNIQUE", "d60ac4ce9d31e087c2549a00"],
      "BP02-023": ["TRIG,TRIG", "UNIQUE", "3a8fcbe1e39f0513a2add5de"],
      "BP02-024": ["COUNTER·ACTI,TRIG", "UNIQUE", "eaf6baf91ae84184516ebc62"],
      "BP02-025": ["COUNTER·ACTI", "UNIQUE", "9b736d3fcf282808998adb42"],
      "BP02-029": ["ACTI", "UNIQUE", "5998fa541319e3d1aaf23d15"],
      "BP02-031": ["TRIG,TRIG", "UNIQUE", "70ed92689151bfa29154bdbe"],
      "BP02-043": ["TRIG", "UNIQUE", "d09b10c9f1f6dd29db7d7832"],
      "BP02-046": ["AUTO,AUTO", "UNIQUE", "4e805524b52070828b477534"],
      "BP02-047": ["ACTI,ACTI", "UNIQUE", "01fc33328934b3c8c5766b57"],
      "BP02-048": ["AUTO", "UNIQUE", "23f43373df5d75f3a442dca2"],
      "BP02-051": ["ACTI", "UNIQUE", "83036c860fcad35cb4c44a5d"],
      "BP02-052": ["AUTO,ACTI", "UNIQUE", "1bb6582f6c6ebcf94d620043"],
      "BP02-054": ["AUTO,TRIG", "UNIQUE", "dfc9a4601635dcead85de276"],
      "BP02-056": ["AUTO,TRIG", "UNIQUE,BLOCK", "9c96960e868fda9b3caacc3e"],
      "BP02-059": ["TRIG", "UNIQUE", "b56fdcbe6d3d2ad89ac5c6df"],
      "BP02-061": ["TRIG", "UNIQUE", "aab36ba3bab3ea9f6b8faa8c"],
      "BP02-063": ["TRIG", "UNIQUE", "cd92052ec0a7dfc519ef12c2"],
      "BP02-071": ["AUTO,COUNTER·ACTI", "UNIQUE", "cb3795307cdc0d6e97e97448"],
      "BP02-072": ["AUTO,ACTI", "UNIQUE", "f8f22f36597698238032cbbb"],
      "BP02-074": ["TRIG,TRIG", "UNIQUE", "8c55b17b8612cfdd91715642"],
      "BP02-081": ["ACTI,TRIG", "UNIQUE", "d1370276494cf9e2d5d4dd1c"],
      "BP02-086": ["AUTO,TRIG", "UNIQUE", "7fa4e8ff4c6fa6bc48687136"],
      "PB02-001": ["COUNTER·ACTI,TRIG", "UNIQUE", "1465ec33800407a8a140faa2"],
      "PB02-002": ["AUTO,TRIG", "UNIQUE", "b78d43c0e0883fcd653990c8"],
      "PB02-003": ["AUTO,TRIG", "UNIQUE", "5a29ada9efd7c7e4b2cea3a8"],
      "PB02-007": ["AUTO,AUTO", "UNIQUE", "685dee15c65f8c15cb98f40a"],
      "PB02-011": ["TRIG", "UNIQUE", "8e2344f33b00fbf3845d1c2e"],
      "PB02-017": ["TRIG", "UNIQUE,COUNTER", "6da37b8335979224b77cd19d"],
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
      "BP02-012": ["TRIG", "UNIQUE", "b2c2688cdaa86752e5790521"],
      "BP02-028": ["TRIG", "BLOCK", "ae229d2280e7e9b855e3ebf8"],
      "BP02-033": ["ACTI,TRIG", "UNIQUE", "de66d9483a90f3f7dadc0005"],
      "BP02-057": ["AUTO,TRIG", "UNIQUE", "5ce140041ecaeeabf748c163"],
      "BP02-070": ["TRIG", "UNIQUE", "9cd348d292689e88e4fdfc62"],
      "BP02-089": ["TRIG", "UNIQUE", "d6f152d4c0468cef447fcdd0"],
      "BP02-097": ["TRIG", "UNIQUE", "840ff44739048d817f13c03c"],
      "BP02-032": ["AUTO,COUNTER·ACTI", "UNIQUE", "3970e06687ff1fdb99550561"],
      "BP02-041": ["COUNTER·ACTI,TRIG", "UNIQUE", "c104d6ded22e91a1ddb31a75"],
      "BP02-075": ["AUTO,ACTI", "UNIQUE", "f75b2299cea2cc1288b3a536"],
      "BP02-035": ["COUNTER·ACTI", "UNIQUE", "76b5d0831ccc51ab36feb723"],
      "BP02-095": ["AUTO,AUTO", "BLOCK", "8a693c0312c33453ca2044ad"],
      "BP02-067": ["AUTO", "UNIQUE,DOUBLE ATTACK", "eea6a27971add02aa0f7e901"],
    }[id];
    const same = (row, fingerprint) => {
      // Both SP01-065 faces match EB01-014. The directory repeats SP01-064.
      if (id === "SP01-065" && fingerprint === "3c35d42820a99b76c1884aca" && row[4] === "ACTI,TRIG") {
        return JSON.stringify([...row.slice(0, 4), "UNIQUE,TRIG,ACTI"]) === JSON.stringify(local)
          && JSON.stringify(local) === JSON.stringify(rules.get("EB01-014"));
      }
      return JSON.stringify(legacy && fingerprint === legacy[2] && row[4] === legacy[0]
        ? [...row.slice(0, 4), legacy[1] + "," + row[4]] : row) === JSON.stringify(local);
    };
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
