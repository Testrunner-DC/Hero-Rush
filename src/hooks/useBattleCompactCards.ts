import { useSyncExternalStore } from "react";

// Deliberately independent of the former card-library layout preference.
const key = "hero-rush:battle-compact-cards";
const listeners = new Set<() => void>();
let sessionOverride: boolean | undefined;

function readPreference() {
  if (sessionOverride !== undefined) return sessionOverride;
  try {
    return localStorage.getItem(key) === "true";
  } catch {
    return false;
  }
}

function subscribe(notify: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === key || event.key === null) notify();
  };
  listeners.add(notify);
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(notify);
    window.removeEventListener("storage", onStorage);
  };
}

export function setBattleCompactCards(enabled: boolean) {
  try {
    localStorage.setItem(key, String(enabled));
    sessionOverride = undefined;
  } catch {
    // Keep the choice across route changes even if storage is blocked or full.
    sessionOverride = enabled;
  }
  listeners.forEach(notify => notify());
}

export function useBattleCompactCards() {
  return useSyncExternalStore(subscribe, readPreference, readPreference);
}
