import type { CardDatabase } from "@hero-rush/game-core/card";
import { getRushCardIds } from "@hero-rush/game-core/client";
import { preconToDeck, STARTER_PRECON_PATHS, type PreconDeckData } from "../../utils/deckCode";
import { practiceLineups } from "./practiceLineups";

let pending: Promise<PreconDeckData[]> | undefined;
function loadOfficialPrecons() {
  return pending ??= Promise.all(STARTER_PRECON_PATHS.map(async path => {
    const response = await fetch(path, { signal: AbortSignal.timeout(10000) });
    if (!response.ok) throw new Error(`HTTP ${response.status} · ${path}`);
    return response.json() as Promise<PreconDeckData>;
  })).catch(error => {
    pending = undefined;
    throw error;
  });
}

export function practiceStarters(db: CardDatabase) {
  return practiceLineups(db.cards).map(({ id, name, mainDeck, rushDeck, color }) => ({
    id, color, precon: { name, cards: mainDeck, card_type: 1, format: "standard", source: "HRA" },
    series: id.slice("practice:".length), kind: "hra" as const, rushCards: rushDeck,
  }));
}

export async function loadStarters(db: CardDatabase) {
  const official = (await loadOfficialPrecons()).map((precon, index) => {
    const series = `SD0${index + 1}`;
    return { precon, series, kind: "official" as const, rushCards: getRushCardIds(db, series) };
  });
  const presets = practiceStarters(db);
  const starters = [...official, ...presets];
  const cardTypes = new Map(db.cards.map(card => [card.id, card.card_type]));
  if (presets.length !== 2 || starters.some(({ precon, rushCards }) =>
    precon.cards.length !== 50 || !precon.cards.every(id => cardTypes.get(id) === 1)
    || rushCards.length !== 9 || !rushCards.every(id => cardTypes.get(id) === 2))) {
    throw new Error("Incomplete starter deck catalog");
  }
  return starters;
}

export async function loadPublicStarters(db: CardDatabase) {
  return (await loadStarters(db)).map(({ series, precon, rushCards }) => ({
    series, cardType: precon.card_type,
    deck: { ...preconToDeck(precon, db, rushCards), author_nickname: "HRA", created_at: "" },
  }));
}
