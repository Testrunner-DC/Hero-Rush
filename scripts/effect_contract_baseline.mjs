import { createHash } from "node:crypto";

const dimensions = ["condition", "cost", "target", "resolution", "duration", "visibility"];
const sources = ["embedded", "derived", "declared"];
const hasText = (value) => typeof value === "string" && value.trim().length > 0;

export function structureHash(value) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 16);
}

export function countEmbeddedDimensions(capabilities) {
  return Object.fromEntries(dimensions.map((dimension) => [
    dimension,
    capabilities.filter((item) => item.dimensionSources[dimension] === "embedded").length,
  ]));
}

function indexBaseline(payload) {
  if (payload?.contractVersion !== 1 || payload.rulesetVersion !== "1.02" || !hasText(payload.changeId)
    || !Array.isArray(payload.capabilities) || !payload.capabilities.length) {
    throw new Error("版本、变更 ID 或能力列表无效");
  }
  const entries = new Map();
  for (const item of payload.capabilities) {
    if (!hasText(item?.cardNo) || !hasText(item.effectId) || item.identity !== `${item.cardNo}:${item.effectId}`) {
      throw new Error(`能力身份无效：${item?.identity ?? "<empty>"}`);
    }
    if (entries.has(item.identity)) throw new Error(`能力身份重复：${item.identity}`);
    for (const dimension of dimensions) {
      if (!hasText(item[dimension]) || !sources.includes(item.dimensionSources?.[dimension])) {
        throw new Error(`能力维度或来源无效：${item.identity} (${dimension})`);
      }
      const semantic = item.runtime?.semanticContract;
      if (item.runtime && (item.runtime.identity !== item.identity || semantic?.[dimension] !== item[dimension]
        || semantic?.sources?.[dimension] !== item.dimensionSources[dimension])) {
        throw new Error(`注册表和契约声明不一致：${item.identity} (${dimension})`);
      }
      if (item.dimensionSources[dimension] === "declared"
        && ["embedded-in-resolution", "none-or-embedded", "operation-defined"].includes(item[dimension])) {
        throw new Error(`能力维度不能声明为占位值：${item.identity} (${dimension})`);
      }
    }
    const { structureHash: stored, ...contract } = item;
    if (structureHash(contract) !== stored) throw new Error(`能力结构哈希不匹配：${item.identity}`);
    entries.set(item.identity, item);
  }
  for (const [dimension, count] of Object.entries(countEmbeddedDimensions(payload.capabilities))) {
    if (payload.embeddedDimensionCounts?.[dimension] !== count) {
      throw new Error(`内嵌维度计数不匹配：${dimension} 应为 ${count}`);
    }
  }
  return entries;
}

// Never accept a missing or corrupt previous baseline as an initial migration.
export function checkEffectBaseline(previousText, current, writeBaseline) {
  let previous;
  try {
    previous = indexBaseline(JSON.parse(previousText));
  } catch (error) {
    return [`能力契约基线损坏：${error.message}`];
  }
  const problems = [];
  if (writeBaseline) {
    if (!hasText(current.changeId) || current.changeId.startsWith("--")) {
      return ["写入能力契约基线必须提供 --change-id"];
    }
    try {
      indexBaseline(current);
    } catch (error) {
      return [`待写入的能力契约无效：${error.message}`];
    }
  }
  for (const item of current.capabilities) {
    const prior = previous.get(item.identity);
    previous.delete(item.identity);
    if (!writeBaseline) {
      if (!prior) problems.push(`能力契约基线缺少身份：${item.identity}`);
      else if (prior.structureHash !== item.structureHash) problems.push(`能力契约结构发生变化：${item.identity}`);
      continue;
    }
    for (const dimension of dimensions) {
      const next = item.dimensionSources[dimension];
      const before = prior?.dimensionSources[dimension];
      if (!prior && next === "embedded") {
        problems.push(`新增能力不得包含内嵌维度：${item.identity} (${dimension})`);
      } else if (prior && sources.indexOf(next) < sources.indexOf(before)) {
        problems.push(`能力维度不得退化：${item.identity} (${dimension} ${before} -> ${next})`);
      }
    }
  }
  for (const identity of previous.keys()) problems.push(`能力契约身份从当前实现消失：${identity}`);
  return problems;
}
