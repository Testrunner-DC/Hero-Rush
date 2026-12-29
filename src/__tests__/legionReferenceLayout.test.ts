import { readFileSync } from "node:fs";
import { createElement as h, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LocaleProvider } from "../i18n/locale";
import CardSearchPage from "../pages/CardSearchPage";
import DeckBuilderPage from "../pages/DeckBuilderPage";
import DeckPlazaPage from "../pages/DeckPlazaPage";
import ColumnSelector from "../components/ColumnSelector";
import type { CardDatabase } from "@hero-rush/game-core/card";
import { inspectMainDeck } from "../utils/deckBuilding";

vi.mock("../hooks/useAuth", () => ({ useAuth: () => ({ isAuthenticated: false, user: null }) }));
vi.mock("../features/decks/DeckWorkspaceProvider", () => ({ useDeckWorkspace: () => ({ savedDecks: [] }) }));
vi.mock("../hooks/useFavorites", () => ({ useFavorites: () => ({ isFavorited: () => false }) }));
vi.mock("../services/deckService", () => ({ deckPublisher: vi.fn() }));
vi.mock("../hooks/useDecks", () => ({
  useDecks: () => ({
    decks: Array.from({ length: 31 }, (_, i) => ({
      id: String(i), series_id: String(i), revision:1, title: "Public " + i, is_published: true, users: { nickname: "Pilot" },
      created_at: "2026-01-01", cards_json: '[{"card_no":"BP01-002","count":3}]',
    })),
  }),
}));

const db: CardDatabase = JSON.parse(readFileSync(new URL("../../public/cards.json", import.meta.url), "utf8"));
const cardMap = new Map(db.cards.map(card => [card.card_no, card]));
const setOrder = ["BP02", "CB01", "PB02", "SD05", "SD06", "LP01", "SP01", "BP01", "SD01", "SD02", "SD03", "SD04", "EB01", "PB01", "TB01"];
const render = (child: ReactElement) => renderToStaticMarkup(h(MemoryRouter, {}, h(LocaleProvider, { children: child })));
const noop = () => {};
beforeEach(() => {
  vi.stubGlobal("localStorage", { getItem: (key: string) => key === "hero-rush:locale" ? "en" : null });
  vi.stubGlobal("window", { location: { search: "" } });
});
afterEach(() => vi.unstubAllGlobals());

describe("Archive, library and editor rendering", () => {
  it.each([4, 6, 8, 10] as const)("offers four card densities when %i is selected", columns => {
    const html = render(h(ColumnSelector, { columns, onChange: noop }));
    const buttons = [...html.matchAll(/<button\b[^>]*\baria-pressed="(true|false)"[^>]*>(\d+)<\/button>/g)];
    expect(buttons.map(b => Number(b[2]))).toEqual([4, 6, 8, 10]);
    expect(buttons.filter(b => b[1] === "true").map(b => Number(b[2]))).toEqual([columns]);
  });

  it("displays the full card archive, controls, page count and resident details", () => {
    const html = render(h(CardSearchPage, { db, cardMap }));
    for (const text of ["Card Archive", "All types", 'aria-label="Card search results"', "Card details",
      'aria-label="Pages"', "aspect-[746/1041]"]) expect(html.includes(text), text).toBe(true);
    expect(html.match(/<article\b/g)).toHaveLength(30);
    expect(html.includes("746/759")).toBe(false);
    const series = html.match(/<select[^>]+aria-label="Set"[^>]*>(.*?)<\/select>/)?.[1] ?? "";
    expect([...series.matchAll(/<option value="([A-Z]+\d+)"/g)].map(match => match[1])).toEqual(setOrder);
  });

  it("applies an incoming card number to the actual results", () => {
    window.location.search = "?q=BP01-002";
    const html = render(h(CardSearchPage, { db, cardMap }));
    expect(html.match(/<article\b/g)).toHaveLength(1);
    expect(html.includes('aria-label="Pages"')).toBe(false);
  });

  it("opens the community shelf, renders author and banner and paginates the result", () => {
    const html = render(h(DeckPlazaPage, { db, cardMap, onLoadDeck: noop }));
    for (const text of [">Decks</h1>", "My decks (0)", "Search decks, authors or cards", "Pilot", "<img", "1–30 / 31"])
      expect(html.includes(text), text).toBe(true);
    expect(/aria-pressed="true"[^>]*>Public decks</.test(html)).toBe(true);
    expect(html.includes(">Public 30<")).toBe(false);
  });

  it("keeps full cards and caps copies in the three-column editor", () => {
    const mainDeck = [{ card_no: "BP01-002", count: 3 }];
    const stats = { ...inspectMainDeck(mainDeck, cardMap), colors: [], rushValid: true };
    const html = render(h(DeckBuilderPage, {
      db, cardMap, mainDeck, stats, deckName: "Test", setDeckName: noop, rushDeck: [], resetRush: noop,
      savedDecks: [], onAdd: noop, onSelectPrint: noop, onRemove: noop, onClear: noop, onSave: noop,
      onSaveAs: noop, onLoad: noop, onDelete: noop, onShare: noop,
    }));
    expect(html.match(/<nav[^>]+aria-label="Card categories"[^>]*>(.*?)<\/nav>/)?.[1]).toMatch(
      /^<button[^>]*aria-pressed="true"[^>]*>Characters<\/button><button[^>]*aria-pressed="false"[^>]*>Rush Points<\/button>$/);
    expect(html).toContain('aria-label="Search card pool"');
    expect(html).not.toContain("Use ×9");
    expect(html.includes("aspect-[746/1041]")).toBe(true);
    expect(html.includes("746/759")).toBe(false);
    expect(/aria-label="Add [^"]+"[^>]*disabled/.test(html)).toBe(true);
    expect(/<button[^>]+disabled[^>]*>Export image</.test(html)).toBe(true);
    expect(/aria-pressed="true"[^>]*>6</.test(html)).toBe(true);
    expect([...html.matchAll(/<button[^>]+title="([A-Z]+\d+)"[^>]*>\1<\/button>/g)].map(match => match[1])).toEqual(setOrder);
  });
});
