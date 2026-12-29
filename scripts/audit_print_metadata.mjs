import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { printPathFingerprint as fingerprint, readEnglishMetadata } from "./english_catalog_cache.mjs";

const root = new URL("../", import.meta.url);
const json = async path => JSON.parse((await readFile(new URL(path, root), "utf8")).replace(/^\uFEFF/, ""));
const { cards } = await json("public/cards.json");
const manifest = await json("../assets/current/card-assets.manifest.json");
const dir = ".tmp/print-audit/";
const ref = "contracts/print-references.v1.json";
const exists = async path => json(path).catch(error => {
  if (error.code === "ENOENT") return null;
  throw error;
});
const baseline = await exists(ref);
const variants = await json("contracts/reviewed-english-variants.json");
const local = await exists("../source-library/workbuddy-herorush-bundle/超英击战_卡牌数据.json");
const legacy = new Map(local?.map(c => [c.card_no + ":" + c.rarity, c]));

// Fetch public list metadata only. Manual refresh, serial pagination, no image or retry requests.
async function readIndex(lang) {
  const offline = process.argv.includes("--offline");
  if (lang === "en") {
    // A v2 cache has only image-path fingerprints. It can serve an offline
    // print audit, but can never stand in for the English rules comparison.
    if (offline && !(await exists(dir + "en-v3.json"))) {
      const previous = await exists(dir + "en-v2.json");
      if (previous?.index && previous.count > 0 && Number.isSafeInteger(previous.time)
          && Object.values(previous.index).flat().length === previous.count) {
        console.log("Using previous English print-only metadata", new Date(previous.time).toISOString());
        return previous;
      }
    }
    return readEnglishMetadata({ offline });
  }
  const cachePath = dir + "zh.json";
  const previous = await exists(cachePath);
  if (previous && (offline || Date.now() - previous.time < 86400000)) return previous;
  if (offline) throw Error("No Chinese metadata cache. Run cards:prints:audit first.");
  const partialPath = cachePath + ".pending";
  const pending = await exists(partialPath);
  const resume = pending && Date.now() - pending.time < 3600000 ? pending : undefined;
  const index = resume?.index ?? {};
  let count = resume?.count ?? 0;
  let total = resume?.total;
  for (let page = resume?.next ?? 1; page <= 30; page++) {
    await delay(1800);
    const url = `https://zhanshuang-prod-api.janime.cn/api/v1/app/card/1997202442796032/list?page=${page}&size=100`;
    const response = await fetch(url, { redirect: "error", headers: { "User-Agent": "HeroRushArena/1.0 (manual catalog metadata audit)", Accept: "application/json" }, signal: AbortSignal.timeout(60000) });
    if (!response.ok || !response.headers.get("content-type")?.includes("application/json")) {
      throw Error(`${lang} HTTP ${response.status}, audit stopped`);
    }
    const body = await response.json();
    const data = body.data;
    const rows = data?.items;
    total ??= Number(data?.total);
    if (!Array.isArray(rows) || !rows.length || +(data.current_page ?? data.page) !== page || +data.total !== total) {
      throw Error(`${lang} unexpected response, audit stopped`);
    }
    for (const row of rows) {
      if (!row.card_no || row.rarity == null) throw Error("Unexpected print identity");
      const key = row.card_no + ":" + row.rarity;
      const signature = fingerprint(row.image_path);
      if (row.image && !signature) throw Error("Unexpected image metadata");
      (index[key] ??= []).push(signature);
      count++;
    }
    if (page === +(data.page_count ?? data.pages)) break;
    await writeFile(new URL(partialPath, root), JSON.stringify({ time: Date.now(), count, index, total, next: page + 1 }));
  }
  if (count !== total) throw Error("Incomplete catalog");
  const result = { time: Date.now(), count, index };
  await writeFile(new URL(cachePath, root), JSON.stringify(result));
  return result;
}
await mkdir(new URL(dir, root), { recursive: true });
const candidate = {};
const report = {};
const localDrift = [];
for (const card of cards) {
  if (card.archiveFace) {
    const entry = manifest.cards[card.id];
    const english = entry?.localized?.en;
    const meta = english ? entry.localizedMetadata?.en : entry;
    const linked = !english || (meta?.contentHash && ["thumbWebp", "boardWebp", "detailWebp"].every(
      key => english[key]?.split("/").includes(meta.contentHash)));
    if (!linked || (meta?.sourceHash ?? meta?.contentHash) !== card.archiveFace) localDrift.push(card.id);
    continue;
  }
  const image = new URL("public" + card.image_url, root);
  if (!image.href.startsWith(new URL("public/cards/", root).href)) throw Error("Invalid local art path");
  const digest = createHash("sha256").update(await readFile(image)).digest("hex");
  if ((manifest.cards[card.id]?.sourceHash ?? manifest.cards[card.id]?.contentHash) !== digest) localDrift.push(card.id);
}
report.localDrift = localDrift;
report.missingChinese = cards.filter(card => manifest.cards[card.id]?.primaryLanguage === "en"
  && !manifest.cards[card.id]?.localized?.zh?.detailWebp).map(card => card.id);
console.log("Missing Chinese prints:", report.missingChinese);
const noEnglishPrint = cards.filter(card => manifest.cards[card.id]?.primaryLanguage !== "en" && !manifest.cards[card.id]?.localized?.en?.detailWebp);
report.englishAssets = {
  listed: cards.length - noEnglishPrint.length,
  missing: noEnglishPrint.map(card => card.id),
  withUniqueReference: noEnglishPrint.filter(card => baseline?.[card.id]?.en).map(card => card.id),
};
console.log("English prints listed in local manifest:", report.englishAssets.listed, "missing:", noEnglishPrint.length);
console.log(`Local image hashes: ${cards.length - localDrift.length}/${cards.length} match the release manifest.`);
for (const lang of ["zh", "en"]) {
  const { index, count, time } = await readIndex(lang);
  console.log(lang, "metadata collected at", new Date(time).toISOString());
  const entries = { same: [], firstSeen: [], changed: [], ambiguous: [], missing: [], noImage: [] };
  const review = {};
  for (const card of cards) {
    const key = lang === "zh" ? card.card_no + ":" + card.rarity : card.card_no.replace(/（[金银]）$/, "") + ":" + card.rarity_code;
    let matches = index[key];
    // An exact source digest and a unique reviewed path are both required.
    // A catalog reorder, or two different variants with the same rarity, is insufficient.
    const variant = lang === "en" && variants[card.id];
    if (variant) {
      const face = manifest.cards[card.id];
      const source = face?.primaryLanguage === "en" ? face : face?.localizedMetadata?.en;
      if (source?.sourceHash !== variant.sourceHash || matches?.filter(hash => hash === variant.path).length !== 1) {
        entries.changed.push(card.id);
        continue;
      }
      matches = [variant.path];
    }
    const prior = variant?.path ?? baseline?.[card.id]?.[lang] ?? (lang === "zh" ? fingerprint(legacy.get(key)?.image_path) : null);
    const status = !matches ? "missing" : matches.length !== 1 ? "ambiguous" : !matches[0] ? "noImage"
      : !prior ? "firstSeen" : matches[0] === prior ? "same" : "changed";
    entries[status].push(card.id);
    // Cross-market rarity changes are leads for checking a print, never proof of matching artwork.
    if (lang === "en" && status === "missing") {
      const alternative = card.rarity_code === "U" ? "C"
        : card.package_short === "EB01" && card.rarity_code === "PR" ? "ER" : null;
      if (alternative && index[card.card_no + ":" + alternative]?.length === 1) review[card.id] = alternative;
    }
    if (matches?.length === 1 && matches[0]) (candidate[card.id] ??= {})[lang] = matches[0];
  }
  report[lang] = { time, count, entries, review };
  if (Object.keys(review).length) console.log("Additional rarity candidates requiring review:", Object.keys(review).length);
  console.log(lang, count, Object.fromEntries(Object.entries(entries).map(([key, value]) => [key, value.length])));
  if (entries.changed.length) console.log("Review changed references:", entries.changed.join(", "));
}
// Both files are local review output. Never advance the baseline or change card art automatically.
await writeFile(new URL(dir + "report.json", root), JSON.stringify(report, null, 2));
await writeFile(new URL(dir + "candidate.json", root), JSON.stringify(candidate, null, 2) + "\n");
if (localDrift.length || report.zh.entries.changed.length || report.en.entries.changed.length) process.exitCode = 2;
