import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { readEnglishMetadata } from "./english_catalog_cache.mjs";

const unique = values => [...new Set(values)].sort();
const colors = ["", "红", "黄", "蓝", "绿", "紫", "橙", "通用"];
const labels = { characters: "角色", other: "非角色", review: "待核类型或数值" };
const matchLabels = { exact: "唯一匹配", ambiguous: "同号同罕贵待核", differentRarity: "已收录卡号缺此罕贵", absentNumber: "缺卡号" };

function csv(columns, rows) {
  function cell(value) {
    const raw = String(value ?? "");
    const safe = /^\s*[=+@-]/.test(raw) && typeof value !== "number" ? "'" + raw : raw;
    return /[",\r\n]/.test(safe) ? '"' + safe.replaceAll('"', '""') + '"' : safe;
  }
  return "\uFEFF" + [columns, ...rows].map(row => row.map(cell).join(",")).join("\r\n") + "\r\n";
}

function add(map, key, value) {
  if (!map.has(key)) map.set(key, []);
  map.get(key).push(value);
}

// The comparison identity is deliberately narrower than the saved / gameplay ID.
const comparisonId = value => value.replace(/（[金银]）$/, "");

export function compareEnglishCatalog(cards, { time, count, index, upstream, prints: records }) {
  const local = new Map();
  const localPrints = new Map();
  for (const card of cards) {
    const id = comparisonId(card.card_no);
    add(local, id, card.id);
    add(localPrints, id + ":" + card.rarity_code, card.id);
  }
  const groups = new Map();
  const matches = { exact: 0, ambiguous: 0, differentRarity: 0, absentNumber: 0 };
  const statuses = new Map();
  const duplicateKeys = [];
  for (const [key, signatures] of Object.entries(index)) {
    const [id, rarity] = key.split(":");
    if (!/^[A-Z]+\d+-\d+$/.test(id) || !/^[A-Z0-9]+$/.test(rarity)) throw Error("Invalid catalog key " + key);
    const n = signatures.length;
    const mapped = localPrints.get(key)?.length ?? 0;
    const status = !local.has(id) ? "absentNumber" : !mapped ? "differentRarity"
      : n === 1 && mapped === 1 ? "exact" : "ambiguous";
    statuses.set(key, status);
    matches[status] += n;
    if (n > 1) duplicateKeys.push({ key, count: n, paths: new Set(signatures).size });
    for (const signature of signatures) add(groups, id, { rarity, signature });
  }
  if (Object.values(matches).reduce((a, b) => a + b, 0) !== count) throw Error("English index count mismatch");

  const series = {};
  const missing = [];
  const differences = [];
  const uncertain = [];
  const kinds = new Map();
  // Look for possible reuse, excluding empty headings and conflicts on either
  // side. Equal fields never imply equal names, rules identities or assets.
  const comparable = new Map();
  const coveredBySignature = new Map();
  for (const id of unique(groups.keys())) {
    const prints = groups.get(id);
    const code = id.split("-")[0];
    const numbers = series[code] ??= {
      ids: 0, prints: 0, covered: 0, missing: 0, missingPrints: 0, characters: 0, other: 0, review: 0,
    };
    numbers.ids++;
    numbers.prints += prints.length;
    const variants = upstream.get(id) ?? [];
    const rows = variants.map(v => v.row);
    const changed = unique(variants.map(v => v.fingerprint)).length > 1;
    const statDifference = unique(rows.map(row => JSON.stringify(row.slice(0, 4)))).length > 1;
    const headingDifference = unique(rows.map(row => row[4])).length > 1;
    const kind = !rows.length ? "other"
      : rows.length !== prints.length || statDifference || rows.some(row => row.slice(0, 4).includes(null) || row[1] < 1)
        ? "review" : "characters";
    if (changed || statDifference || headingDifference) {
      differences.push({ id, present: local.has(id), changed, statDifference, headingDifference });
    }
    if (kind === "review") uncertain.push(id);
    kinds.set(id, kind);
    if (kind === "characters" && !changed && !headingDifference && rows[0][4]) {
      const key = JSON.stringify([variants[0].fingerprint, rows[0]]);
      if (local.has(id)) add(coveredBySignature, key, id);
      else comparable.set(id, key);
    }
    if (local.has(id)) {
      numbers.covered++;
      continue;
    }
    numbers.missing++;
    numbers.missingPrints += prints.length;
    numbers[kind]++;
    const rarities = prints.map(p => p.rarity);
    missing.push({
      id, code, kind, prints: prints.length, rarities: unique(rarities),
      ambiguous: new Set(rarities).size !== rarities.length,
      repeatedPath: new Set(prints.map(p => p.signature).filter(Boolean)).size < prints.filter(p => p.signature).length,
      color: kind === "characters" ? rows[0][1] : null,
      differentEffect: changed,
    });
  }
  for (const item of missing) {
    item.reviewCandidates = coveredBySignature.get(comparable.get(item.id)) ?? [];
  }
  const catalog = records.map(([id, rarity, signature, , row]) => {
    const key = id + ":" + rarity;
    const status = statuses.get(key);
    const paths = index[key];
    return {
      id, rarity, status, kind: kinds.get(id), row,
      localId: status === "exact" ? localPrints.get(key)[0] : "",
      count: paths.length, pathNumber: signature ? paths.indexOf(signature) + 1 : null,
    };
  });
  return {
    time, count, catalogIds: groups.size, localIds: local.size, localPrints: cards.length,
    localOnly: unique(local.keys()).filter(id => !groups.has(id)),
    covered: groups.size - missing.length, matches, series, duplicateKeys, differences, uncertain, missing, catalog,
    candidateCount: missing.filter(item => item.reviewCandidates.length).length,
  };
}

export function missingCsv(missing) {
  const columns = ["系列", "英文卡号", "目录分类", "属性", "印刷记录数", "罕贵度", "同罕贵多条", "重复路径指纹", "卡效文字指纹不同", "卡效与数值相同的已收录候选（需复核）"];
  const yes = flag => flag ? "是" : "";
  const rows = missing.map(item => [
    item.code, item.id, labels[item.kind], colors[item.color] ?? "", item.prints,
    item.rarities.join("/"), yes(item.ambiguous), yes(item.repeatedPath), yes(item.differentEffect), item.reviewCandidates.join("/"),
  ]);
  return csv(columns, rows);
}

// Keep source order. The path number is only meaningful within this snapshot's
// (number, rarity) group. It never selects a local print or becomes a game ID.
export function catalogCsv(catalog) {
  return csv(["目录序号", "英文卡号", "罕贵度", "同号同罕贵条数", "组内路径序号", "匹配状态", "唯一本地印刷ID",
    "目录分类", "属性", "等级", "战力", "射程", "能力类型"], catalog.map((item, index) => {
    const [level, color, power, range, headings] = item.row ?? [];
    return [index + 1, item.id, item.rarity, item.count, item.pathNumber, matchLabels[item.status],
      item.localId, labels[item.kind], colors[color], level, power, range, headings];
  }));
}

async function main() {
  const { cards } = JSON.parse(await readFile(new URL("../public/cards.json", import.meta.url), "utf8"));
  const metadata = await readEnglishMetadata({ offline: true });
  const { missing, catalog, ...summary } = compareEnglishCatalog(cards, metadata);
  const dir = new URL("../.tmp/print-audit/", import.meta.url);
  await writeFile(new URL("english-catalog.csv", dir), catalogCsv(catalog));
  await writeFile(new URL("missing-english-ids.csv", dir), missingCsv(missing));
  await writeFile(new URL("catalog-summary.json", dir), JSON.stringify(summary, null, 2) + "\n");
  console.log(new Date(summary.time).toISOString(), "English catalog", summary.count, "records,", summary.catalogIds, "numbers");
  console.table(summary.series);
  console.log("Missing numbers", missing.length, "English record matches", summary.matches);
  console.log("Possible effect reuse (manual review only)", summary.candidateCount);
  console.log("Different print fingerprints or fields", summary.differences.map(d => d.id));
  console.log("Review type or stats", summary.uncertain, "Local only", summary.localOnly);
  console.log("Reports in .tmp/print-audit/ (offline only)");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
