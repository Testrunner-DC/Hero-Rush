export interface CardIdentityV2 {
  ruleCardId: string;
  printId: string;
  assetId: string;
  productId: string;
  assetContentHash?: string;
}

export function sameRulesIdentity(left: CardIdentityV2, right: CardIdentityV2): boolean {
  return left.ruleCardId === right.ruleCardId;
}

export function replaceCardAssetIdentity(
  identity: CardIdentityV2,
  assetId: string,
  assetContentHash: string,
): CardIdentityV2 {
  return { ...identity, assetId, assetContentHash };
}
