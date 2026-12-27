import { useSyncExternalStore } from "react";
import { stopSound } from "../features/battle/presentation/battleSound";

const key = "hero-rush:battle-feedback";
export const feedbackDefaults = { sound: true, volume: 55, motion: true };
type Preferences = typeof feedbackDefaults;
const listeners = new Set<() => void>();

export function parseFeedback(raw: string | null): Preferences {
  try {
    const data = JSON.parse(raw ?? "null");
    return {
      sound: typeof data?.sound === "boolean" ? data.sound : feedbackDefaults.sound,
      volume: Number.isInteger(data?.volume) && data.volume >= 0 && data.volume <= 100 ? data.volume : feedbackDefaults.volume,
      motion: typeof data?.motion === "boolean" ? data.motion : feedbackDefaults.motion,
    };
  } catch { return feedbackDefaults; }
}

function read() {
  try { return parseFeedback(localStorage.getItem(key)); } catch { return feedbackDefaults; }
}
let current = read();
function apply(next: Preferences) {
  if (!next.sound || !next.volume) stopSound();
  current = next;
  listeners.forEach(notify => notify());
}
export function changeFeedback(patch: Partial<Preferences>) {
  apply({ ...current, ...patch });
  try { localStorage.setItem(key, JSON.stringify(current)); } catch { /* Session-only choice. */ }
}

function onStorage(e: StorageEvent) {
  if (!e.key || e.key === key) apply(read());
}
function subscribe(notify: () => void) {
  listeners.add(notify);
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(notify);
    if (!listeners.size) window.removeEventListener("storage", onStorage);
  };
}

export function useBattleFeedback() {
  return useSyncExternalStore(subscribe, () => current, () => feedbackDefaults);
}
