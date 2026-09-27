import { describe, expect, it } from "vitest";
import { replaceCardAssetIdentity, sameRulesIdentity } from "../features/cards/cardIdentity";

describe("card identity governance", () => {
  it("keeps rule identity stable across alternate prints and asset replacements", () => {
    const original = { ruleCardId: "SD01-001", printId: "SD01-001-C", assetId: "old", productId: "SD01" };
    const alternate = { ...original, printId: "SD01-001-SP", productId: "PROMO" };
    const replaced = replaceCardAssetIdentity(alternate, "sha256/new", "abc123");
    expect(sameRulesIdentity(original, alternate)).toBe(true);
    expect(sameRulesIdentity(original, replaced)).toBe(true);
    expect(replaced).toMatchObject({ assetId: "sha256/new", assetContentHash: "abc123" });
  });
});
