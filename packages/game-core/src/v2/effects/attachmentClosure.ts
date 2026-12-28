import type { GameStateV2 } from "../model";

export function attachmentClosure(state: GameStateV2, cardIds: readonly string[]): Set<string> {
  const selected = new Set(cardIds);
  const pending = [...cardIds];
  while (pending.length > 0) {
    const host = pending.pop()!;
    for (const attached of state.attachments[host] ?? []) {
      if (!selected.has(attached)) {
        selected.add(attached);
        pending.push(attached);
      }
    }
  }
  return selected;
}

export function retreatClosureCardIdsV2(state: GameStateV2, cardIds: readonly string[]): string[] {
  return [...attachmentClosure(state, cardIds)];
}
