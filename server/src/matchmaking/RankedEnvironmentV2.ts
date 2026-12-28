import type { MatchFactV2 } from "../facts/matchFactsV2.js";
import {
  classifyRankedDeckV2, rankedArchetypeLabelV2, RANKED_ARCHETYPE_VERSION_V2, type RankedPrintMap,
} from "./rankedArchetypesV2.js";

const minimumDecided = 10;
type Labels = NonNullable<ReturnType<typeof rankedArchetypeLabelV2>>;
type ColorVariant = { colors: number[]; appearances: number };
type Bucket = { id: string; name: Labels } & {
  variants: Map<string, ColorVariant>;
  appearances: number;
  decided: number;
  wins: number;
};

export class RankedEnvironmentV2 {
  private readonly buckets = new Map<string, Bucket>();
  private matches = 0;
  private classifiedAppearances = 0;

  constructor(private readonly prints: RankedPrintMap) {}

  // Called only for deduplicated facts accepted by the same season as the standings.
  record(fact: MatchFactV2) {
    this.matches++;
    for (const player of fact.players) {
      const deck = player.rankedDeck === undefined
        ? classifyRankedDeckV2(player.deckSnapshot?.mainDeck, this.prints)
        : player.rankedDeck;
      if (!deck || deck.version !== RANKED_ARCHETYPE_VERSION_V2) continue;
      const { id, colors } = deck;
      const name = rankedArchetypeLabelV2(id);
      if (!name) continue;
      const bucket = this.buckets.get(id) ?? { id, name, variants: new Map(), appearances: 0, decided: 0, wins: 0 };
      this.buckets.set(id, bucket);
      const key = colors.join("-");
      const variant = bucket.variants.get(key) ?? { colors, appearances: 0 };
      variant.appearances++;
      bucket.variants.set(key, variant);
      this.classifiedAppearances++;
      bucket.appearances++;
      if (fact.winnerSeat !== null) {
        bucket.decided++;
        if (fact.winnerSeat === player.seat) bucket.wins++;
      }
    }
  }

  summary() {
    const totalAppearances = this.matches * 2;
    return {
      matches: this.matches,
      totalAppearances,
      classifiedAppearances: this.classifiedAppearances,
      minimumDecided,
      rows: [...this.buckets.values()]
        .sort((a, b) => b.appearances - a.appearances || compare(a.id, b.id))
        .map(({ id, name, variants, appearances, decided, wins }) => ({
          id, name, appearances, decided,
          colorVariants: [...variants.entries()]
            .sort(([a, first], [b, second]) => second.appearances - first.appearances || compare(a, b))
            .slice(0, 3).map(([, variant]) => variant),
          playRate: appearances / totalAppearances,
          winRate: decided >= minimumDecided ? wins / decided : null,
        })),
    };
  }
}

function compare(a: string, b: string) {
  return a < b ? -1 : a > b ? 1 : 0;
}
