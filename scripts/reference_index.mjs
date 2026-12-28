import { readFile } from "node:fs/promises";
import { compareOfficialCatalogs } from "./compare_official_catalogs.mjs";
import { compareEnglishCatalog } from "./english_catalog_gaps.mjs";
import { readEnglishMetadata, readSimplifiedMetadata } from "./english_catalog_cache.mjs";
import { reviewPrintExceptions } from "./english_print_review.mjs";

// Fail if a reviewed official number is no longer part of the playable catalog.
const { cards } = JSON.parse(await readFile(new URL("../public/cards.json", import.meta.url), "utf8"));
const en = await readEnglishMetadata({ offline: true });
const zh = await readSimplifiedMetadata({ offline: true });
const review = reviewPrintExceptions(en.upstream);
if (review.length) throw Error("Review changed English prints: " + review.join(", "));
const report = compareOfficialCatalogs(en, zh);
const { missing, catalogIds, covered } = compareEnglishCatalog(cards, en);
if (report.ids.common !== catalogIds || report.ids.zh !== catalogIds) throw Error("Catalog identities differ");
if (missing.length || covered !== catalogIds) throw Error("Missing playable numbers: " + missing.map(row => row.id).join(", "));
console.log("Official numbers in the shared database:", covered, "/", catalogIds);
