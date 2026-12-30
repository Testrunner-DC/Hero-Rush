import { effectNumberV2 } from "./cards/reprints";
import type { Card, CardDatabase, DeckEntry } from "../types/card";

export function isStarterRush(card: Card): boolean {
  return card.card_type === 2 && /^SD0[1-6]-019-[UC]$/.test(card.id);
}

export function canUseRush(card: Card, premium = false, owned: readonly string[] = []): boolean {
  return card.card_type === 2 && (isStarterRush(card) || premium || owned.includes(card.id));
}

/** 为指定系列选择最高罕贵冲击卡，并生成标准 9 张冲击卡组。 */
export function getRushCardIds(db: CardDatabase, prefix: string): string[] {
  const best = db.cards
    .filter((card) => card.card_no.startsWith(prefix) && card.card_type === 2)
    .reduce<Card | null>((current, card) => !current || card.rarity > current.rarity ? card : current, null);
  return best ? Array<string>(9).fill(best.id) : [];
}

/** 将卡组条目展开为对战使用的卡牌定义 ID 列表。 */
export function deckEntriesToCardIds(entries: readonly DeckEntry[], cardMap: ReadonlyMap<string, Card>): string[] {
  return entries.flatMap((entry) => {
    const card = cardMap.get(entry.card_no);
    return card ? Array<string>(entry.count).fill(card.id) : [];
  });
}

/** Check the same printed identities on both sides of the ranked queue. */
export function rankedRestrictionViolations<T extends {cardNo:string; maxCopies:number}>(
  rules: readonly T[], cards: readonly Pick<Card,"id"|"card_no"|"name"|"card_type">[], ids: readonly string[],
) {
  if (!rules.length) return [];
  const byId = new Map<string, string>();
  const byNo = new Map<string, string>();
  for (const card of cards) {
    const key = card.card_type===1 ? card.name : card.card_no;
    byNo.set(card.card_no,key);
  }
  for (const card of cards) {
    byId.set(card.id, byNo.get(effectNumberV2(card.card_no)) ?? byNo.get(card.card_no)!);
  }
  const counts = new Map<string,number>();
  for (const id of ids) {
    const key=byId.get(id);
    if(key) counts.set(key,(counts.get(key)??0)+1);
  }
  return rules.flatMap(rule=>{
    const count=counts.get(byNo.get(effectNumberV2(rule.cardNo))??"")??0;
    return count>rule.maxCopies?[{...rule,count}]:[];
  });
}
