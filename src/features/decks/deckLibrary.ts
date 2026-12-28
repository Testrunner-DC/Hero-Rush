import type { Card, Deck } from "@hero-rush/game-core/card";
import type { DeckRow } from "../../types/database";
import type { Locale } from "../../i18n/locale";
import { deckLabel } from "../../i18n/deck";
import { isDeckEntries } from "../../utils/deckCode";
import { publicDeckPath } from "./deckLinks";

export type DeckCategory = "precon" | "cloud" | "local";
export type LibrarySort = "featured" | "newest" | "name";
export type LibraryTab = "plaza" | "mine";
export interface DeckDisplayItem {
  category: DeckCategory;
  deck: Deck;
  cardType: number;
  detailPath?: string;
}

export type PublishedDeck = DeckRow & { users?: { nickname: string; avatar_url: string | null } | null };

export function libraryItem(deck: Deck, category: DeckCategory, cardMap: ReadonlyMap<string, Card>): DeckDisplayItem {
  const first = deck.main_deck.find(e => cardMap.has(e.card_no));
  return { deck, category, cardType: first ? cardMap.get(first.card_no)!.card_type : 1 };
}

// A bad row must not crash the list or turn into a different, partial deck.
export function publishedItem(row: PublishedDeck, cardMap: ReadonlyMap<string, Card>, unknown: string) {
  if (!row?.is_published || typeof row.title !== "string" || typeof row.created_at !== "string") return null;
  let entries: unknown;
  try { entries = JSON.parse(row.cards_json); } catch { return null; }
  if (!isDeckEntries(entries) || entries.reduce((n, entry) => n + entry.count, 0) > 50) return null;
  const item = libraryItem({
    id: row.id, user_id: row.user_id, name: row.title, description: row.description,
    main_deck: entries, rush_deck: [], created_at: row.created_at, is_published: true,
    author_nickname: row.users?.nickname || unknown, author_avatar_url: row.users?.avatar_url ?? undefined,
  }, "cloud", cardMap);
  return { ...item, detailPath: publicDeckPath("public", row.id) };
}

export function indexLibrary(items: DeckDisplayItem[], cardMap: ReadonlyMap<string, Card>,
  locale: Locale, cardText: (card: Card) => { name: string }) {
  const colors = new Set<number>();
  const rows = items.map(item => {
    const { deck } = item;
    const name = deckLabel(deck.name, locale);
    const text = [deck.name, name, deck.author_nickname ?? "", deck.user_id ?? "", deck.description ?? ""];
    const attributes = new Set<number>();
    for (const entry of deck.main_deck) {
      text.push(entry.card_no);
      const card = cardMap.get(entry.card_no);
      if (!card) continue;
      attributes.add(card.attribute);
      colors.add(card.attribute);
      text.push(card.name, cardText(card).name);
    }
    return { item, name, attributes, search: text.join("\n").toLocaleLowerCase(locale) };
  });
  return { colors: [...colors].sort((a,b) => a-b), rows, locale };
}

export function searchLibrary(index: ReturnType<typeof indexLibrary>, query: string,
  color: number | "all", sort: LibrarySort) {
  const key = query.trim().toLocaleLowerCase(index.locale);
  return index.rows.filter(row => (color === "all" || row.attributes.has(color)) && row.search.includes(key))
    .sort((a, b) => {
      const starterA = a.item.category === "precon", starterB = b.item.category === "precon";
      if (sort === "featured" && starterA !== starterB) return starterA ? -1 : 1;
      if (sort === "name" || (sort === "featured" && starterA)) return a.name.localeCompare(b.name, index.locale);
      return b.item.deck.created_at.localeCompare(a.item.deck.created_at);
    }).map(row => row.item);
}
