import type { GameStateV2 } from "./model";

/** Wire-compatible hash contract. Increment version before changing canonicalization or digest behavior. */
export const STATE_HASH_CONTRACT_V2 = {
  version: 1,
  algorithm: "canonical-json-dual-fnv1a-32",
  digestEncoding: "lowercase-hex-16",
} as const;

/** Snapshot schema is versioned independently from rules, engine and network protocol versions. */
export const STATE_SNAPSHOT_CONTRACT_V2 = {
  version: 1,
  requiredVersionFields: ["rulesetVersion", "cardDataVersion", "engineVersion"],
  unknownVersionPolicy: "fail-closed",
} as const;

function canonicalize(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalize).join(",")}]`;
  const record = value as Record<string, unknown>;
  return `{${Object.keys(record)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonicalize(record[key])}`)
    .join(",")}}`;
}

/** 非安全用途的确定性状态摘要，用于重放等价和状态分歧检测。 */
export function hashStateV2(state: GameStateV2): string {
  const text = canonicalize(state);
  let first = 0x811c9dc5;
  let second = 0x9e3779b9;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    first ^= code;
    first = Math.imul(first, 0x01000193);
    second ^= code + index;
    second = Math.imul(second, 0x85ebca6b);
  }
  return `${(first >>> 0).toString(16).padStart(8, "0")}${(second >>> 0)
    .toString(16)
    .padStart(8, "0")}`;
}
