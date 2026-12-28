import type { DeckEntry } from "@hero-rush/game-core/card";

export function stackDeckEntries(entries: readonly DeckEntry[]): DeckEntry[] {
  const stacks = new Map<string, DeckEntry>();
  for (const entry of entries) {
    const stack = stacks.get(entry.card_no);
    stacks.set(entry.card_no, { ...entry, count: (stack?.count ?? 0) + entry.count });
  }
  return [...stacks.values()];
}
