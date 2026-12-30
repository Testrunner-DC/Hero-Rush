import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { Card, CardDatabase } from "@hero-rush/game-core";
import { useLocation } from "react-router-dom";
import { loadCardCatalogResource } from "./cardCatalogResource";

interface CardCatalogContextValue {
  db: CardDatabase | null;
  cardMap: Map<string, Card>;
  loading: boolean;
  error: string | null;
}

const CardCatalogContext = createContext<CardCatalogContextValue | null>(null);

export const needsCards = (path: string) => /^\/admin\/seasons\/?$/.test(path) || path.startsWith("/admin/operations/cards") || /^\/(search|rules|builder|plaza|battle|tournaments|observe|rewards)(?:\/|$)/i.test(path);

export function CardCatalogProvider({ children }: { children: ReactNode }) {
  const enabled = needsCards(useLocation().pathname);
  const [db, setDb] = useState<CardDatabase | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled || db) return;
    setLoading(true);
    setError(null);
    let cancelled = false;
    loadCardCatalogResource()
      .then((catalog) => { if (!cancelled) { setDb(catalog); setLoading(false); } })
      .catch((reason: unknown) => { if (!cancelled) setError(reason instanceof Error ? reason.message : "卡牌目录加载失败"); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [enabled, db]);

  const cardMap = useMemo(() => {
    const map = new Map<string, Card>();
    for (const card of db?.cards ?? []) {
      const current = map.get(card.card_no);
      if (!current || card.rarity < current.rarity || (card.rarity === current.rarity && card.id.localeCompare(current.id) < 0)) {
        map.set(card.card_no, card);
      }
    }
    return map;
  }, [db]);

  return <CardCatalogContext.Provider value={{ db, cardMap, loading, error }}>{children}</CardCatalogContext.Provider>;
}

export function useCardCatalog(): CardCatalogContextValue {
  const value = useContext(CardCatalogContext);
  if (!value) throw new Error("useCardCatalog 必须在 CardCatalogProvider 内使用");
  return value;
}
