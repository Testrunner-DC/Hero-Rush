import { expect, it } from "vitest";
import type { Card } from "@hero-rush/game-core/card";
import { deckCover } from "../features/decks/deckCover";

it("centers the lead and favors distinct characters and colors over duplicate characters", () => {
  const catalog = new Map(["「A」甲","「B」甲","乙","丙","丁"].map((name,i) => [String(i),
    {card_no:String(i),name,cost:6-i,attribute:i===4?2:1} as Card]));
  const main_deck = ["missing","1","0","2","2","3","4"].map(card_no => ({card_no,count:1}));
  const cover = deckCover({main_deck},catalog);
  expect(cover.map(card => card.name)).toEqual(["丁","「A」甲","乙"]);
  expect(deckCover({main_deck: main_deck.slice(0,2)},catalog)).toHaveLength(1);
  expect(main_deck[0].card_no).toBe("missing");
});
