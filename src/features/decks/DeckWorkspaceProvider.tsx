import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import type { Card, Deck, DeckEntry } from "@hero-rush/game-core";
import { useCardCatalog } from "../cards/CardCatalogProvider";
import {
  STARTER_PRECON_PATHS,
  decodeDeck,
  deleteLocalDeck,
  encodeDeck,
  ensureStarterDecks,
  getLocalDecks,
  saveDeckToLocal,
  type PreconDeckData,
} from "../../utils/deckCode";
import { countDeckCardsWithExactName } from "../../utils/deckBuilding";

export interface DeckStats {
  mainCount: number;
  colors: string[];
  overThreeNames: string[];
  mainValid: boolean;
  colorValid: boolean;
  nameValid: boolean;
  allValid: boolean;
}

interface DeckWorkspaceValue {
  deckName: string;
  setDeckName: (name: string) => void;
  mainDeck: DeckEntry[];
  savedDecks: Deck[];
  stats: DeckStats;
  addToDeck: (card: Card) => void;
  removeFromDeck: (cardNo: string) => void;
  clearDeck: () => void;
  saveDeck: () => void;
  saveDeckAs: (name: string) => void;
  loadDeck: (deck: Deck) => void;
  loadDeckFromPlaza: (deck: Deck) => void;
  deleteDeck: (name: string) => void;
  shareDeck: () => void;
}

const DeckWorkspaceContext = createContext<DeckWorkspaceValue | null>(null);

export function DeckWorkspaceProvider({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const { db, cardMap } = useCardCatalog();
  const [deckName, setDeckName] = useState("未命名卡组");
  const [mainDeck, setMainDeck] = useState<DeckEntry[]>([]);
  const [savedDecks, setSavedDecks] = useState<Deck[]>([]);

  useEffect(() => {
    if (!db) return;
    let cancelled = false;
    Promise.all(STARTER_PRECON_PATHS.map(async (path) => {
      const response = await fetch(path);
      if (!response.ok) throw new Error(`Failed to load ${path}`);
      return response.json() as Promise<PreconDeckData>;
    }))
      .then((precons) => { if (!cancelled) setSavedDecks(ensureStarterDecks(precons, db)); })
      .catch(() => { if (!cancelled) setSavedDecks(getLocalDecks()); });
    return () => { cancelled = true; };
  }, [db]);

  useEffect(() => {
    const hash = window.location.hash;
    if (!hash.startsWith("#deck=")) return;
    const code = hash.slice(6);
    const deck = decodeDeck(code);
    if (!deck) return;
    setDeckName(deck.name);
    setMainDeck(deck.main_deck);
    navigate(`/builder?code=${code}`, { replace: true });
  }, [navigate]);

  const addToDeck = useCallback((card: Card) => {
    if (card.card_type === 2) return;
    if (card.card_type !== 1) {
      window.alert("角色卡才能加入卡组！");
      return;
    }
    setMainDeck((current) => {
      if (countDeckCardsWithExactName(current, cardMap, card.name) >= 3) return current;
      const existing = current.find((entry) => entry.card_no === card.card_no);
      if (existing?.count === 3) return current;
      return existing
        ? current.map((entry) => entry.card_no === card.card_no ? { ...entry, count: entry.count + 1 } : entry)
        : [...current, { card_no: card.card_no, count: 1 }];
    });
  }, [cardMap]);

  const removeFromDeck = useCallback((cardNo: string) => {
    setMainDeck((current) => {
      const existing = current.find((entry) => entry.card_no === cardNo);
      if (!existing) return current;
      return existing.count <= 1
        ? current.filter((entry) => entry.card_no !== cardNo)
        : current.map((entry) => entry.card_no === cardNo ? { ...entry, count: entry.count - 1 } : entry);
    });
  }, []);

  const persistDeck = useCallback((name: string) => {
    const normalized = name.trim() || "未命名卡组";
    saveDeckToLocal({ name: normalized, main_deck: mainDeck, rush_deck: [], created_at: new Date().toISOString() });
    setDeckName(normalized);
    setSavedDecks(getLocalDecks());
    return normalized;
  }, [mainDeck]);

  const stats = useMemo<DeckStats>(() => {
    const mainCount = mainDeck.reduce((sum, entry) => sum + entry.count, 0);
    const colors = new Set<number>();
    const names = new Map<string, number>();
    for (const entry of mainDeck) {
      const card = cardMap.get(entry.card_no);
      if (!card) continue;
      colors.add(card.attribute);
      names.set(card.name, (names.get(card.name) ?? 0) + entry.count);
    }
    const overThreeNames = [...names].filter(([, count]) => count > 3).map(([name]) => name);
    const colorNames = [...colors].map((attribute) => db?.attributes[String(attribute)]?.name ?? "未知");
    return {
      mainCount,
      colors: colorNames,
      overThreeNames,
      mainValid: mainCount === 50,
      colorValid: colors.size <= 2,
      nameValid: overThreeNames.length === 0,
      allValid: mainCount === 50 && colors.size <= 2 && overThreeNames.length === 0,
    };
  }, [cardMap, db, mainDeck]);

  const value = useMemo<DeckWorkspaceValue>(() => ({
    deckName,
    setDeckName,
    mainDeck,
    savedDecks,
    stats,
    addToDeck,
    removeFromDeck,
    clearDeck: () => setMainDeck([]),
    saveDeck: () => { persistDeck(deckName); window.alert("卡组已保存!"); },
    saveDeckAs: (name) => { const saved = persistDeck(name); window.alert(`已另存为「${saved}」`); },
    loadDeck: (deck) => { setDeckName(deck.name); setMainDeck(deck.main_deck); },
    loadDeckFromPlaza: (deck) => { setDeckName(deck.name); setMainDeck(deck.main_deck); navigate("/builder"); },
    deleteDeck: (name) => { deleteLocalDeck(name); setSavedDecks(getLocalDecks()); },
    shareDeck: () => {
      const code = encodeDeck({ name: deckName, main_deck: mainDeck, rush_deck: [], created_at: new Date().toISOString() });
      const url = `${window.location.origin}${window.location.pathname}#deck=${code}`;
      void navigator.clipboard.writeText(url).then(
        () => window.alert("分享链接已复制到剪贴板!"),
        () => window.prompt("复制以下链接分享卡组:", url),
      );
    },
  }), [addToDeck, deckName, mainDeck, navigate, persistDeck, removeFromDeck, savedDecks, stats]);

  return <DeckWorkspaceContext.Provider value={value}>{children}</DeckWorkspaceContext.Provider>;
}

export function useDeckWorkspace(): DeckWorkspaceValue {
  const value = useContext(DeckWorkspaceContext);
  if (!value) throw new Error("useDeckWorkspace 必须在 DeckWorkspaceProvider 内使用");
  return value;
}
