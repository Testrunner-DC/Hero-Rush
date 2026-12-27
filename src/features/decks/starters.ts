import { STARTER_PRECON_PATHS, type PreconDeckData } from "../../utils/deckCode";

let pending: Promise<PreconDeckData[]> | undefined;
export function loadStarters() {
  return pending ??= Promise.all(STARTER_PRECON_PATHS.map(async path => {
    const response = await fetch(path, { signal: AbortSignal.timeout(10000) });
    if (!response.ok) throw new Error(`HTTP ${response.status} · ${path}`);
    return response.json() as Promise<PreconDeckData>;
  })).catch(error => {
    pending = undefined;
    throw error;
  });
}
