import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";

export const languages = { en: "English", zh: "简体中文", th: "ไทย" } as const;
export type Locale = keyof typeof languages;
export type Translate = (en: string, zh: string, th: string) => string;
const key = "hero-rush:locale";
export function selectLocale(preferences: readonly string[]): Locale {
  for (const choice of preferences) {
    const code = choice.toLowerCase().split(/[-_]/)[0];
    if (code === "en" || code === "zh" || code === "th") return code;
  }
  return "en";
}

function initialLocale(): Locale {
  let saved = "";
  try { saved = localStorage.getItem(key) ?? ""; } catch { /* private browsing */ }
  return selectLocale([saved, ...(typeof navigator === "undefined" ? [] : navigator.languages ?? [navigator.language])]);
}

export function translator(locale: Locale): Translate {
  return (en, zh, th) => locale === "zh" ? zh : locale === "th" ? th : en;
}
const Context = createContext<{locale: Locale; setLocale: (locale: Locale) => void; t: Translate} | null>(null);

export function LocaleProvider({children}: {children: ReactNode}) {
  const [locale, setLocale] = useState<Locale>(initialLocale);
  const value = useMemo(() => ({ locale, setLocale, t: translator(locale) }), [locale]);
  useEffect(() => {
    document.documentElement.lang = locale === "zh" ? "zh-CN" : locale;
    document.title = value.t("HeroRushArena", "斗界竞技场 · HeroRushArena", "ฮีโร่รัช อารีนา · HeroRushArena");
  }, [value, locale]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
export function useLocale() {
  const context = useContext(Context);
  if (!context) throw new Error("Missing LocaleProvider");
  return context;
}
export function saveLocale(next: Locale) {
  try { localStorage.setItem(key, next); } catch { /* still usable for this session */ }
}
