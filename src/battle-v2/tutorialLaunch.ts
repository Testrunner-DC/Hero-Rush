import type { CardDatabase } from "@hero-rush/game-core/card";
import { practiceLineups } from "../features/decks/practiceLineups";
import { puzzles, type Puzzle } from "./puzzles";
import type { SandboxLaunchPlayerV2 } from "./sandboxLaunchV2";

export type Tutorial = "guided" | Puzzle["id"];
export const tutorialUrl = (lesson: Tutorial) => "/battle/sandbox?lesson=" + lesson;

export function tutorialFromSearch(search: string) {
  const values = new URLSearchParams(search).getAll("lesson");
  if (values.length === 0) return undefined;
  if (values.length !== 1) return null;
  return values[0] === "guided" ? "guided" : puzzles.find(p => p.id === values[0])?.id ?? null;
}

export function tutorialLaunch(db: CardDatabase, id: Tutorial, player: string, partner: string) {
  const [first, second] = practiceLineups(db.cards);
  if (!first || !second) return null;
  const seat = (deck: typeof first, name: string): SandboxLaunchPlayerV2 => ({
    name, deckName: deck.name, deck: deck.mainDeck, rushDeck: deck.rushDeck,
  });
  return {
    guided: true,
    openingOrder: "first" as const,
    opponent: id === "guided" ? "easy" as const : undefined,
    seed: id === "guided" ? crypto.randomUUID() : "lesson:" + id,
    players: [seat(first,player), seat(second,partner)] as [SandboxLaunchPlayerV2,SandboxLaunchPlayerV2],
  };
}
