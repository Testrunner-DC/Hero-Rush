import { languages, saveLocale, useLocale, type Locale } from "./locale";

export function LanguagePicker() {
  const { locale, setLocale, t } = useLocale();
  return <label className="inline-flex shrink-0 items-center rounded-lg border border-stone-300 bg-white px-2 py-1 text-xs font-medium text-stone-800">
    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden>
      <circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/>
    </svg>
    <select aria-label={t("Language", "语言", "ภาษา")} className="ml-1 cursor-pointer bg-transparent py-1" value={locale} onChange={event => {
      const next = event.target.value as Locale;
      setLocale(next);
      saveLocale(next);
    }}>{Object.entries(languages).map(([code, name]) => <option key={code} value={code} lang={code}>{name}</option>)}</select>
  </label>;
}
