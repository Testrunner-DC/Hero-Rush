import type { CardDatabase } from "@hero-rush/game-core";
import { loadCardAssetManifest } from "../../lib/cardAssets";
import { coordinateReadV1 } from "../../transport/readCoordinator";

let catalogPromise: Promise<CardDatabase> | null = null;

export function loadCardCatalogResource(): Promise<CardDatabase> {
  if (catalogPromise) return catalogPromise;
  catalogPromise = coordinateReadV1("card-catalog:v2", () => Promise.all([
    fetch("/cards.json", { cache: "no-cache", credentials: "same-origin" }).then(async (response) => {
      if (!response.ok) throw new Error(`卡牌目录读取失败（${response.status}）`);
      const value = await response.json() as CardDatabase;
      if (!Array.isArray(value.cards) || value.cards.length === 0) throw new Error("卡牌目录为空或格式无效");
      return value;
    }),
    loadCardAssetManifest(),
  ]).then(([catalog]) => catalog), { timeoutMs: 10_000, retries: 1 }).catch((error) => {
    catalogPromise = null;
    throw error;
  });
  return catalogPromise;
}

export function resetCardCatalogResourceForTests(): void {
  catalogPromise = null;
}
