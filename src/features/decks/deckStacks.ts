import type { DeckEntry } from "@hero-rush/game-core/card";
import {artKey} from "../../utils/outfit";
import type {DeckPrintEntry} from "./deckPrints";

export function stackDeckEntries(entries: readonly DeckEntry[]): DeckEntry[] {
  const stacks = new Map<string, DeckEntry>();
  for (const entry of entries) {
    const key=artKey(entry.card_no,(entry as DeckPrintEntry).printId);
    const stack = stacks.get(key);
    stacks.set(key, { ...entry, count: (stack?.count ?? 0) + entry.count });
  }
  return [...stacks.values()];
}
