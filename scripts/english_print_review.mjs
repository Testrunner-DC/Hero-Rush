import { createHash } from "node:crypto";

// English print groups reviewed on 2026-12-26. The catalog can
// change wording without changing the stats, headings, rarity or image path.
const fingerprints = new Map([
  ["SP01-009:SR", "4fd8971642af1a6534b51233"],
  ["SP01-009:MR", "1a9b568c9997a060f6126266"],
  ["SP01-064:GR", "3c35d42820a99b76c1884aca"],
  ["SP01-064:MR", "3c35d42820a99b76c1884aca"],
  ["SP01-065:GR", "3c35d42820a99b76c1884aca"],
  ["SP01-065:MR", "3c35d42820a99b76c1884aca"],
  // Target groups, placement zones, mandatory actions and deck exhaustion.
  ["BP01-042:SR", "2c59a593c674f8c6202f6b57"],
  ["BP01-044:SR", "f980409ce258e5a19e30a63e"],
  ["BP01-094:GR", "6bb8b950a1809bf559c35359"],
  ["BP01-104:SR", "4beb73b592bf66a3147b71d7"],
  ["BP01-109:R", "1a55521511c4f6a1db13bc0b"],
  ["SD04-002:GR", "d2c71e140c1de058c13b4f24"],
  ["SD04-003:GR", "3b0e6f433099f210dc1f74b0"],
  ["SP01-002:UR", "b553bd4c14b4a2adf6de0ff3"],
  ["SP01-002:MR", "b553bd4c14b4a2adf6de0ff3"],
  ["SP01-035:R", "ff3b1f5b756c452febee908c"],
  ["SP01-039:R", "1038cca4ea6126ce917fef9a"],
  ["SP01-042:UR", "5ba6d1540391bfee285b45c5"],
  ["SP01-042:MR", "5ba6d1540391bfee285b45c5"],
  ["SP01-070:SR", "13f3d9a1fee074c252b95975"],
  ["SP01-074:R", "e5177fd4a0d240dab15d4358"],
  ["SP01-074:MR", "e5177fd4a0d240dab15d4358"],
]);

export function effectFingerprint(text) {
  const normalized = (text ?? "").normalize("NFC").replace(/\s+/g, " ").trim();
  return createHash("sha256").update(normalized).digest("hex").slice(0, 24);
}

export function reviewPrintExceptions(upstream, expected = fingerprints) {
  const conflicts = [];
  const seen = new Set();
  for (const id of new Set([...expected.keys()].map(key => key.split(":")[0]))) {
    for (const { rarity, fingerprint } of upstream.get(id) ?? []) {
      const key = id + ":" + rarity;
      if (!expected.has(key)) conflicts.push("new print " + key);
      else if (seen.has(key)) conflicts.push("duplicate print " + key);
      else if (expected.get(key) !== fingerprint) conflicts.push("changed effect " + key);
      seen.add(key);
    }
  }
  for (const key of expected.keys()) if (!seen.has(key)) conflicts.push("missing print " + key);
  return conflicts;
}
