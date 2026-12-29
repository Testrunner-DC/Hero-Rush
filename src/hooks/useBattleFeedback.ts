import { useSyncExternalStore } from "react";
import { stopSound } from "../features/battle/presentation/battlePlayback";

const key = "hero-rush:battle-feedback";
export const feedbackDefaults = { sound: true, volume: 55, motion: true };
type Preferences = typeof feedbackDefaults & { motionOverride?: true };
const listeners = new Set<() => void>();

export function parseFeedback(raw: string | null): Preferences {
  try {
    const data = JSON.parse(raw ?? "null");
    return {
      sound: typeof data?.sound === "boolean" ? data.sound : feedbackDefaults.sound,
      volume: Number.isInteger(data?.volume) && data.volume >= 0 && data.volume <= 100 ? data.volume : feedbackDefaults.volume,
      ...(data?.motion === true && data.motionOverride === true ? { motionOverride: true as const } : {}),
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
  const next = { ...current, ...patch };
  if ("motion" in patch && !patch.motionOverride) delete next.motionOverride;
  apply(next);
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

export function useBattleFeedback(): Preferences {
  return useSyncExternalStore<Preferences>(subscribe, () => current, () => feedbackDefaults);
}

const reducedQuery = "(prefers-reduced-motion: reduce)";
function subscribeMotion(notify: () => void) {
  const media = window.matchMedia(reducedQuery);
  media.addEventListener("change", notify);
  return () => media.removeEventListener("change", notify);
}

// Settings, previews and the live table use the same effective preference.
// A saved sound preference must never imply consent to override reduced motion.
export function useBattleMotion() {
  const { motion, motionOverride } = useBattleFeedback();
  const reduced = useSyncExternalStore(subscribeMotion,
    () => window.matchMedia(reducedQuery).matches, () => false);
  const blocked = reduced && !motionOverride;
  return { motion: motion && !blocked, blocked, reduced };
}
