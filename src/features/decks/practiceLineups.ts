import type { Card } from "@hero-rush/game-core/card";

// HRA training lists only. Keep these independent from sealed-product recipes.
// Normal print IDs are resolved from the catalog, never inferred from a rarity label.
export function practiceLineups(cards: readonly Card[]) {
  return (["SD05", "SD06"] as const).flatMap(series => {
    const roles = new Map<number, Card>();
    let rush: Card | undefined;
    for (const card of cards) {
      if (card.package_short !== series) continue;
      const number = Number(card.card_no.slice(5));
      if (number === 19 && card.card_type === 2 && card.rarity_code === "C") rush = card;
      if (card.card_type !== 1 || number < 1 || number > 18) continue;
      if (card.rarity_code === (number === 1 ? "UR" : number <= 3 ? "GR" : number <= 6 ? "SR" : "R")) {
        roles.set(number, card);
      }
    }
    if (roles.size !== 18 || !rush) return [];
    const mainDeck: string[] = [];
    for (let number = 1; number <= 18; number++) {
      const card = roles.get(number);
      if (!card) return [];
      mainDeck.push(...Array<string>(number === 1 ? 1 : number <= 3 ? 2 : 3).fill(card.id));
    }
    return [{
      id: "practice:" + series, name: series === "SD05" ? "SD05 灵魂" : "SD06 力量",
      source: "practice" as const, mainDeck, rushDeck: Array<string>(9).fill(rush.id),
      color: roles.get(1)!.attribute_color,
    }];
  });
}
