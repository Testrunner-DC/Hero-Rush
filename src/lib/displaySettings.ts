export interface AppSettings {
  autoPassEmpty: boolean;
  showCardImages: boolean;
  defaultSort: "card_no" | "cost" | "power" | "name";
  cardsPerRow: 4 | 5 | 6 | 7;
  autoSaveDeck: boolean;
  confirmClearDeck: boolean;
  compactDeckBuilder: boolean;
}

export const DEFAULT_SETTINGS: AppSettings = {
  autoPassEmpty: false,
  showCardImages: true,
  defaultSort: "card_no",
  cardsPerRow: 6,
  autoSaveDeck: false,
  confirmClearDeck: true,
  compactDeckBuilder: false,
};

export const STORAGE_KEY = "marvel_tcg_settings";
export const DRAFT_KEY = "hero-rush:deck-draft";

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AppSettings>;
      const result = { ...DEFAULT_SETTINGS };
      for (const key of ["autoPassEmpty", "showCardImages", "autoSaveDeck", "confirmClearDeck", "compactDeckBuilder"] as const) {
        if (typeof parsed?.[key] === "boolean") result[key] = parsed[key];
      }
      const sort = parsed?.defaultSort;
      if (sort && ["card_no", "cost", "power", "name"].includes(sort)) result.defaultSort = sort;
      if (parsed?.cardsPerRow && [4, 5, 6, 7].includes(parsed.cardsPerRow)) result.cardsPerRow = parsed.cardsPerRow;
      return result;
    }
  } catch {
    // ignore parse errors
  }
  return { ...DEFAULT_SETTINGS };
}

export function saveSettings(settings: AppSettings): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    if (!settings.autoSaveDeck) localStorage.removeItem(DRAFT_KEY);
    return true;
  } catch {
    return false;
  }
}
