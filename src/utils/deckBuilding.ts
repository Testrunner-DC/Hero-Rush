import type { Card, DeckEntry } from "@hero-rush/game-core/card";

// An empty list requests automatic selection. An explicit one must be complete.
export function validRushSelection(entries: readonly DeckEntry[], cardMap: ReadonlyMap<string, Card>): boolean {
  if (!Array.isArray(entries) || entries.length > 9) return false;
  return !entries.length || (entries.every(entry => entry && Number.isInteger(entry.count)
    && entry.count > 0 && entry.count <= 9 && cardMap.get(entry.card_no)?.card_type === 2)
    && entries.reduce((sum, entry) => sum + entry.count, 0) === 9);
}

/** Shared by the editor and the lobby. Never silently drop an unknown entry
 * or expand an untrusted count into an array before checking the limit. */
export function inspectMainDeck(entries: readonly DeckEntry[], cardMap: ReadonlyMap<string, Card>) {
  const names = new Map<string, number>();
  const colors = new Set<number>();
  let mainCount = 0;
  let invalidEntry = !Array.isArray(entries);
  for (const entry of Array.isArray(entries) ? entries : []) {
    const card = entry && cardMap.get(entry.card_no);
    if (!card || card.card_type !== 1 || !Number.isSafeInteger(entry.count) || entry.count <= 0) {
      invalidEntry = true;
      continue;
    }
    mainCount += entry.count;
    colors.add(card.attribute);
    names.set(card.name, (names.get(card.name) ?? 0) + entry.count);
  }
  const overThreeNames = [...names].filter(([, n]) => n > 3).map(([name]) => name);
  const mainValid = !invalidEntry && mainCount === 50;
  const colorValid = colors.size <= 2;
  const nameValid = overThreeNames.length === 0;
  return { mainCount, invalidEntry, colors, overThreeNames, mainValid, colorValid, nameValid,
    allValid: mainValid && colorValid && nameValid };
}

/** 构筑规则使用卡面完整名称；不同卡号只要名称完全一致，就共享投入上限。 */
export function countDeckCardsWithExactName(
  deck: readonly DeckEntry[],
  cardMap: ReadonlyMap<string, Card>,
  name: string,
): number {
  return deck.reduce((total, entry) => (
    cardMap.get(entry.card_no)?.name === name ? total + entry.count : total
  ), 0);
}

/** 默认构筑顺序：颜色 → 等级 → 战力 → 编号，均按数值/编号升序。 */
export function compareCardsByDefaultDeckOrder(left: Card, right: Card): number {
  const leftPower = Number(left.power ?? 0);
  const rightPower = Number(right.power ?? 0);
  return left.attribute - right.attribute
    || left.cost - right.cost
    || leftPower - rightPower
    || left.card_no.localeCompare(right.card_no);
}
