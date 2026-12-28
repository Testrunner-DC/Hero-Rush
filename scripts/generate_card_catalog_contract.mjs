import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const sourcePath = resolve(root, "public/cards.json");
const capabilityPath = resolve(root, "packages/game-core/src/v2/contracts/capability-contracts.v2.json");
const outputPath = resolve(root, "packages/game-core/src/v2/contracts/card-catalog.generated.v2.json");
const source = JSON.parse(await readFile(sourcePath, "utf8"));
const capabilities = JSON.parse(await readFile(capabilityPath, "utf8"));

if (!Array.isArray(source.cards) || source.cards.length === 0) throw new Error("public/cards.json cards 为空");
const shared = JSON.parse(await readFile(resolve(root, "packages/game-core/src/v2/cards/reprints.json"), "utf8"));
const printIds = new Set();
const groups = new Map();
for (const card of source.cards) {
  if (card.card_type === 1 && typeof card.abilityKinds !== "string") throw new Error(`Missing English headings for ${card.id}`);
  for (const field of ["id", "card_no", "name", "card_type", "package"]) {
    if (card[field] === undefined || card[field] === null || card[field] === "") throw new Error(`卡牌 ${card.id ?? "?"} 缺少 ${field}`);
  }
  if (printIds.has(card.id)) throw new Error(`重复印刷 ID：${card.id}`);
  printIds.add(card.id);
  const group = groups.get(card.card_no) ?? [];
  group.push(card);
  groups.set(card.card_no, group);
}

const hash = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const ruleFields = (card) => ({
  cardNo: card.card_no,
  name: card.name,
  cardType: card.card_type,
  cost: card.cost,
  attribute: card.attribute,
  power: card.power,
  range: card.r,
  abilityKinds: card.abilityKinds,
  ppValue: card.pp_value,
  dpValue: card.dp_value,
  signalColor: card.signal_color,
  feature: card.feature,
});

for (const [no, original] of Object.entries(shared)) {
  const sourceCard = groups.get(original)?.[0];
  const reprint = groups.get(no)?.[0];
  if (sourceCard?.card_type !== 1 || reprint?.card_type !== 1 || Object.hasOwn(shared, original)
      || hash(ruleFields({ ...reprint, card_no: original })) !== hash(ruleFields(sourceCard))
      || reprint.effect !== sourceCard.effect) throw Error("Invalid shared effect for " + no);
}
const ruleCards = [...groups].sort(([left], [right]) => left.localeCompare(right)).map(([cardNo, variants]) => {
  const canonical = [...variants].sort((left, right) => left.rarity - right.rarity || left.id.localeCompare(right.id))[0];
  const differentRules = variants.filter((variant) => hash(ruleFields(variant)) !== hash(ruleFields(canonical)));
  if (differentRules.length) throw new Error(`同规则卡牌 ${cardNo} 的印刷版本存在规则字段漂移：${differentRules.map((item) => item.id).join(",")}`);
  return {
    ruleCardId: cardNo,
    ...(shared[cardNo] ? { effectCardNo: shared[cardNo] } : {}),
    canonicalPrintId: canonical.id,
    ruleContentHash: hash(ruleFields(canonical)),
    printIds: variants.map((variant) => variant.id).sort(),
    productIds: [...new Set(variants.map((variant) => variant.package))].sort(),
  };
});

const prints = [...source.cards].sort((left, right) => left.id.localeCompare(right.id)).map((card) => ({
  printId: card.id,
  ruleCardId: card.card_no,
  assetId: card.id,
  productId: card.package,
  rarityCode: card.rarity_code,
  legacyImageRef: card.image_url,
}));

const document = {
  schemaVersion: 1,
  source: "public/cards.json",
  sourceHash: hash(source),
  rulesetVersion: capabilities.rulesetVersion,
  counts: { ruleCards: ruleCards.length, prints: prints.length, capabilities: capabilities.capabilities.length },
  ruleCards,
  prints,
  capabilityIdentities: capabilities.capabilities.map((item) => item.identity).sort(),
};
const serialized = `${JSON.stringify(document, null, 2)}\n`;

if (process.argv.includes("--write")) {
  await writeFile(outputPath, serialized, "utf8");
  console.log(`Wrote ${outputPath}: ${ruleCards.length} rules, ${prints.length} prints, ${document.counts.capabilities} capabilities.`);
} else {
  let current = "";
  try { current = await readFile(outputPath, "utf8"); } catch {}
  if (current !== serialized) {
    console.error("卡牌生成契约已漂移；运行 npm run cards:catalog:generate 后审查差异。");
    process.exit(2);
  }
  console.log(`Card catalog generation contract passed: ${ruleCards.length} rules, ${prints.length} prints, ${document.counts.capabilities} capabilities.`);
}
