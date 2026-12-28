import type { CardDatabase } from "@hero-rush/game-core";
import { primeCardAssetManifest } from "../../lib/cardAssets";
import { coordinateReadV1 } from "../../transport/readCoordinator";

let catalogPromise: Promise<CardDatabase> | null = null;

export function loadCardCatalogResource(): Promise<CardDatabase> {
  if (catalogPromise) return catalogPromise;
  // CardImage already listens for a late manifest. A stalled image index
  // must not delay rules, filters, deck editing or the lobby.
  primeCardAssetManifest();
  catalogPromise = coordinateReadV1("card-catalog:v2", async () => {
    const response = await fetch("/cards.json", { cache: "no-cache", credentials: "same-origin" });
    if (!response.ok) throw new Error(`卡牌目录读取失败（${response.status}）`);
    const value = await response.json() as CardDatabase;
    if (!Array.isArray(value.cards) || value.cards.length === 0) throw new Error("卡牌目录为空或格式无效");
    return value;
  }, { timeoutMs: 10_000, retries: 1 }).catch((error) => {
    catalogPromise = null;
    throw error;
  });
  return catalogPromise;
}

export function resetCardCatalogResourceForTests(): void {
  catalogPromise = null;
}
