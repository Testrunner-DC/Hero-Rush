// Both the match log and the sandbox retain a moving window of the same event
// objects. Length stops changing when it fills, but the last event still moves.
export function newBattleEvents<T>(previous: readonly T[], current: readonly T[]): readonly T[] {
  if (!previous.length) return current;
  if (previous === current || !current.length) return [];
  const index = current.lastIndexOf(previous[previous.length - 1]);
  return index === -1 ? current : current.slice(index + 1);
}
