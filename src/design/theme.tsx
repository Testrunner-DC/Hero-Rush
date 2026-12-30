import { useSyncExternalStore } from "react";
import { useLocale } from "../i18n/locale";

export type Theme = "light" | "dark";
const key = "hero-rush:theme";
const subscribers = new Set<() => void>();
export function preferredTheme(value: string | null, dark: boolean): Theme {
  return value === "dark" || value === "light" ? value : dark ? "dark" : "light";
}
const media = typeof window !== "undefined" && window.matchMedia?.("(prefers-color-scheme: dark)");
let preference: string | null = null;
try { preference = localStorage.getItem(key); } catch { /* Session only */ }
const current = () => preferredTheme(preference, !!media && media.matches);
function apply() {
  if (typeof document !== "undefined" && document.documentElement) document.documentElement.dataset.theme = current();
  subscribers.forEach(f => f());
}
if (typeof window !== "undefined") {
  apply();
  if (media) media.addEventListener?.("change", apply);
  window.addEventListener("storage", event => {
    if (event.key === key || event.key === null) { preference = event.newValue; apply(); }
  });
}
export function setTheme(next: Theme | null) {
  preference = next;
  try { if (next) localStorage.setItem(key, next); else localStorage.removeItem(key); } catch { /* Session only */ }
  apply();
}
function subscribe(f: () => void) {
  subscribers.add(f);
  return () => { subscribers.delete(f); };
}
function useTheme() { return useSyncExternalStore(subscribe, current, current); }

function Icon({ dark }: { dark: boolean }) {
  return <svg width="19" height="19" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    {dark ? <path d="M21 13A9 9 0 0 1 11 3a9 9 0 1 0 10 10Z"/> :
      <><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/></>}
  </svg>;
}
export function ThemeToggle({menu=false}:{menu?:boolean}) {
  const { t } = useLocale();
  const dark = useTheme() === "dark";
  const label = dark ? t("Switch to light", "切换至亮色", "เปลี่ยนเป็นธีมสว่าง") : t("Switch to dark", "切换至暗色", "เปลี่ยนเป็นธีมมืด");
  return <button type="button" data-theme-toggle="" className="grid size-9 shrink-0 place-items-center hover:opacity-75" title={label} aria-label={label}
    onClick={() => setTheme(dark ? "light" : "dark")}><Icon dark={!dark}/>{menu && label}</button>;
}
export function ThemePicker() {
  const { t } = useLocale();
  const theme = useTheme();
  return <div className="hra-theme-picker" role="group" aria-label={t("Theme", "主题", "ธีม")}>
    {(["light", "dark"] as const).map(mode => <button type="button" key={mode} data-mode={mode}
      aria-pressed={theme === mode} onClick={() => setTheme(mode)}>
      <Icon dark={mode === "dark"}/>{mode === "light" ? t("Light", "亮色", "สว่าง") : t("Dark", "暗色", "มืด")}
    </button>)}
  </div>;
}
