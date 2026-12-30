import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useLocale } from "../../i18n/locale";
import { availableDeckName, externalDeckName, deleteLocalDeck, ensureStarterDecks, getLocalDecks, saveDeckToLocal } from "./localDecks";
import { loadStarters } from "./starters";
import { withDeckPrint,type DeckPrintEntry } from "./deckPrints";
import type { Card, Deck, DeckEntry } from "@hero-rush/game-core";
import { useCardCatalog } from "../cards/CardCatalogProvider";
import {
  extractDeckCode,
  inspectDeckCode,
  decodeDeck,
  encodeDeck,
  deckShareLink,
  copyDeckText,
} from "../../utils/deckCode";
import { countDeckCardsWithExactName, inspectMainDeck, validRushSelection } from "../../utils/deckBuilding";
import { DRAFT_KEY, loadSettings } from "../../lib/displaySettings";

export interface DeckStats {
  invalidEntry: boolean;
  rushValid: boolean;
  mainCount: number;
  colors: string[];
  overThreeNames: string[];
  mainValid: boolean;
  colorValid: boolean;
  nameValid: boolean;
  allValid: boolean;
}

export interface DeckWorkspaceValue {
  deckName: string;
  setDeckName: (name: string) => void;
  mainDeck: DeckEntry[];
  rushDeck: DeckEntry[];
  resetRush: () => void;
  savedDecks: Deck[];
  stats: DeckStats;
  addToDeck: (card: Card, preview?: Card) => void;
  selectPrint: (card: Card) => void;
  removeFromDeck: (cardNo: string,printId?:string) => void;
  clearDeck: () => void;
  saveDeck: () => void;
  saveDeckAs: (name: string) => void;
  loadDeck: (deck: Deck, source: "local" | "external") => void;
  loadDeckFromPlaza: (deck: Deck, source: "local" | "external") => void;
  newDeckFromPlaza: () => void;
  deleteDeck: (name: string) => boolean;
  importDeck: (deck: Deck) => Deck | null;
  shareDeck: () => void;
}

const DeckWorkspaceContext = createContext<DeckWorkspaceValue | null>(null);

function initialDraft() {
  if (!loadSettings().autoSaveDeck) return null;
  try {
    const code = localStorage.getItem(DRAFT_KEY);
    return code ? decodeDeck(code) : null;
  } catch {
    return null;
  }
}

export default function DeckWorkspaceProvider({ children }: { children: (value: DeckWorkspaceValue) => ReactNode }) {
  const navigate = useNavigate();
  const { db, cardMap } = useCardCatalog();
  const { t } = useLocale();
  const { pathname, search, hash } = useLocation();
  const needsDecks = /^\/(?:builder|plaza|tournaments)\/?$/i.test(pathname) || /^\/battle(?:\/|$)/i.test(pathname);
  const untitled = t("Untitled deck", "未命名卡组", "เด็คไม่มีชื่อ");
  const [draft] = useState(initialDraft);
  const [customName, setDeckName] = useState<string | null>(draft?.name ?? null);
  const deckName = customName ?? untitled;
  const [mainDeck, setMainDeck] = useState<DeckEntry[]>(draft?.main_deck ?? []);
  const [rushDeck, setRushDeck] = useState<DeckEntry[]>(draft?.rush_deck ?? []);
  const [savedDecks, setSavedDecks] = useState<Deck[]>([]);

  useEffect(() => {
    if (pathname !== "/builder" || !loadSettings().autoSaveDeck) return;
    try {
      if (!mainDeck.length && !rushDeck.length) localStorage.removeItem(DRAFT_KEY);
      else localStorage.setItem(DRAFT_KEY, encodeDeck({ name: deckName, main_deck: mainDeck, rush_deck: rushDeck, created_at: "" }));
    } catch { /* Editing still works if storage is disabled. */ }
  }, [pathname, deckName, mainDeck, rushDeck]);

  useEffect(() => {
    if (!db || !needsDecks) return;
    let cancelled = false;
    setSavedDecks(getLocalDecks());
    loadStarters(db)
      .then((starters) => { if (!cancelled) setSavedDecks(ensureStarterDecks(starters, db)); })
      .catch(() => { if (!cancelled) setSavedDecks(getLocalDecks()); });
    return () => { cancelled = true; };
  }, [db, needsDecks]);

  const loadDeck = useCallback((deck: Deck, source: "local" | "external") => {
    // Never replace a different saved list just because a link has its title.
    setDeckName(source === "local" ? deck.name : externalDeckName(deck, getLocalDecks(), untitled));
    setMainDeck(deck.main_deck);
    setRushDeck(deck.rush_deck ?? []);
  }, [untitled]);

  useEffect(() => {
    if (!hash.startsWith("#deck=") && !/[?&](deck|code)=/.test(search)) return;
    if (pathname !== "/" && pathname !== "/builder" && pathname !== "/plaza") return;
    const code = extractDeckCode(search + hash);
    const { deck, unsupported } = inspectDeckCode(code);
    if (!deck) {
      if (unsupported.length) navigate("/builder", { replace: true, state: { rejectedDeckCode: code } });
      return;
    }
    loadDeck(deck, "external");
    navigate("/builder", { replace: true });
  }, [loadDeck, navigate, hash, search, pathname]);

  const selectPrint = useCallback((card: Card) => {
    const canonical = cardMap.get(card.card_no);
    if (!canonical || canonical.card_type !== card.card_type) return;
    if (card.card_type === 2) {
      setRushDeck([withDeckPrint({ card_no: card.card_no, count: 9 }, card, canonical)]);
      return;
    }
    setMainDeck(current => current.map(entry => entry.card_no === card.card_no ? withDeckPrint(entry, card, canonical) : entry));
  }, [cardMap]);

  const addToDeck = useCallback((card: Card, preview = card) => {
    if (card.card_type === 2) return;
    if (card.card_type !== 1) {
      window.alert(t("Only characters can join the main deck.", "角色卡才能加入卡组！", "เพิ่มได้เฉพาะตัวละครในเด็คหลัก"));
      return;
    }
    setMainDeck((current) => {
      if (countDeckCardsWithExactName(current, cardMap, card.name) >= 3) return current;
      const choice=withDeckPrint({card_no:card.card_no,count:1},preview,cardMap.get(card.card_no));
      const existing=current.find((entry:DeckPrintEntry)=>entry.card_no===card.card_no&&entry.printId===choice.printId);
      if (existing?.count === 3) return current;
      const added = existing ? {...existing,count:existing.count+1}:choice;
      return existing ? current.map(entry => entry === existing ? added : entry) : [...current, added];
    });
  }, [cardMap, t]);

  const removeFromDeck = useCallback((cardNo: string,printId?:string) => {
    setMainDeck((current) => {
      const existing=current.find((entry:DeckPrintEntry)=>entry.card_no===cardNo&&entry.printId===printId);
      if (!existing) return current;
      return existing.count <= 1
        ? current.filter((entry) => entry!==existing)
        : current.map((entry) => entry===existing ? { ...entry, count: entry.count - 1 } : entry);
    });
  }, []);

  const writeLibrary = useCallback((write: () => Deck[]) => {
    try {
      setSavedDecks(write());
      return true;
    } catch {
      window.alert(t("Could not update local decks. Check browser storage.", "本地卡组未更新，请检查浏览器存储。", "อัปเดตเด็คในเครื่องไม่ได้ โปรดตรวจสอบพื้นที่จัดเก็บของเบราว์เซอร์"));
      return false;
    }
  }, [t]);

  const importDeck = useCallback((deck: Deck) => {
    const base = deck.name.trim() || untitled;
    const name = availableDeckName(base, getLocalDecks());
    const imported = { ...deck, name, created_at: new Date().toISOString() };
    return writeLibrary(() => saveDeckToLocal(imported)) ? imported : null;
  }, [untitled, writeLibrary]);

  const persistDeck = useCallback((name: string) => {
    const normalized = name.trim() || untitled;
    if (!writeLibrary(() => saveDeckToLocal({
      name: normalized, main_deck: mainDeck, rush_deck: rushDeck, created_at: new Date().toISOString(),
    }))) return null;
    setDeckName(normalized);
    return normalized;
  }, [mainDeck, rushDeck, untitled, writeLibrary]);

  const stats = useMemo<DeckStats>(() => {
    const info = inspectMainDeck(mainDeck, cardMap);
    const rushValid = validRushSelection(rushDeck, cardMap);
    return { ...info, rushValid, allValid: info.allValid && rushValid,
      colors: [...info.colors].map(attribute => db?.attributes[String(attribute)]?.name ?? "未知") };
  }, [cardMap, db, mainDeck, rushDeck]);

  const newDeckFromPlaza = useCallback(() => {
    if ((mainDeck.length || rushDeck.length) && loadSettings().confirmClearDeck && !window.confirm(t(
      "Start a new deck and clear the current draft?", "新建卡组并清空当前草稿？", "สร้างเด็คใหม่และล้างฉบับร่างปัจจุบันหรือไม่?"))) return;
    setDeckName(null);
    setMainDeck([]);
    setRushDeck([]);
    navigate("/builder");
  }, [mainDeck.length, rushDeck.length, navigate, t]);

  const value = useMemo<DeckWorkspaceValue>(() => ({
    deckName,
    setDeckName,
    mainDeck,
    rushDeck,
    resetRush: () => setRushDeck([]),
    savedDecks,
    stats,
    addToDeck,
    selectPrint,
    removeFromDeck,
    clearDeck: () => { setMainDeck([]); setRushDeck([]); },
    saveDeck: () => { if (persistDeck(deckName)) window.alert(t("Deck saved", "卡组已保存", "บันทึกเด็คแล้ว")); },
    saveDeckAs: (name) => { const saved = persistDeck(name); if (saved) window.alert(t(`Saved as ${saved}`, `已另存为「${saved}」`, `บันทึกเป็น ${saved}`)); },
    loadDeck,
    loadDeckFromPlaza: (deck, source) => { loadDeck(deck, source); navigate("/builder"); },
    newDeckFromPlaza,
    deleteDeck: name => writeLibrary(() => deleteLocalDeck(name)),
    importDeck,
    shareDeck: async () => {
      const url = deckShareLink({ name: deckName, main_deck: mainDeck, rush_deck: rushDeck, created_at: "" }, window.location.origin);
      if (await copyDeckText(url, t("Copy link", "复制以下链接分享卡组", "คัดลอกลิงก์"))) {
        window.alert(t("Link copied", "分享链接已复制到剪贴板", "คัดลอกลิงก์แล้ว"));
      }
    },
  }), [loadDeck, importDeck, writeLibrary, addToDeck, selectPrint, deckName, mainDeck, rushDeck, navigate, newDeckFromPlaza, persistDeck, removeFromDeck, savedDecks, stats, t]);

  return <DeckWorkspaceContext.Provider value={value}>{children(value)}</DeckWorkspaceContext.Provider>;
}

export function useDeckWorkspace(): DeckWorkspaceValue {
  const value = useContext(DeckWorkspaceContext);
  if (!value) throw new Error("useDeckWorkspace 必须在 DeckWorkspaceProvider 内使用");
  return value;
}
