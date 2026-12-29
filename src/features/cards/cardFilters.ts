import type { Card, CardDatabase } from "@hero-rush/game-core/card";
import type { Locale } from "../../i18n/locale";
import { matchesCardSearch } from "../../i18n/deck";
import { groupCardVariants } from "../../utils/cardVariants";
import { compareCardsByDefaultDeckOrder } from "../../utils/deckBuilding";
import { simplifiedChineseSetDates } from "./simplifiedChineseSetDates";

export type SortBy = "deck_order" | "card_no" | "cost" | "power" | "name";

export interface FilterState {
  search: string;
  filterType: number | "all";
  filterAttr: number | "all";
  filterRarity: number | "all";
  filterCost: number | "all";
  filterPackage: string | "all";
  sortBy: SortBy;
  powerMin: number | "all";
  powerMax: number | "all";
  distanceMin: number | "all";
  distanceMax: number | "all";
  /** Multi-select: attribute ids (empty = show all). Used when multiSelect=true. */
  selectedAttrs: number[];
  /** Multi-select: rarity ids (empty = show all). Used when multiSelect=true. */
  selectedRarities: number[];
  /** Multi-select: cost values (empty = show all). Used when multiSelect=true. */
  selectedCosts: number[];
}

export const DEFAULT_FILTERS: FilterState = {
  search: "",
  filterType: "all",
  filterAttr: "all",
  filterRarity: "all",
  filterCost: "all",
  filterPackage: "all",
  sortBy: "deck_order",
  powerMin: "all",
  powerMax: "all",
  distanceMin: "all",
  distanceMax: "all",
  selectedAttrs: [],
  selectedRarities: [],
  selectedCosts: [],
};

export interface PackageOption {
  value: string;
  label: string;
  title: string;
}

export function getPackageOptions(db: CardDatabase): PackageOption[] {
  const fullNames = db.packages || [];
  const codes = [...new Set(db.cards.map((card) => card.package_short))]
    .filter((code): code is string => typeof code === "string" && code.length > 0)
    .sort((left, right) => (simplifiedChineseSetDates[right] ?? "").localeCompare(simplifiedChineseSetDates[left] ?? "")
      || left.localeCompare(right, "en"));

  return codes.map((code) => {
    const fullName = fullNames.find((name) => name === code || name.startsWith(`${code} `));
    return { value: code, label: code, title: fullName || code };
  });
}

export function getCostOptions(db: CardDatabase): number[] {
  return [...new Set(db.cards.map((card) => card.cost))]
    .filter((cost): cost is number => typeof cost === "number" && Number.isFinite(cost))
    .sort((left, right) => left - right);
}

type Text = (card: Card) => { name: string; effect: string; englishEffect: string };
type Bound = number | "all";

export function parseRangeValue(raw: string): Bound {
  const value = Number(raw);
  return raw.trim() && Number.isFinite(value) ? value : "all";
}

export function inRange(raw: string | number | undefined | null, min: Bound, max: Bound) {
  if (min === "all" && max === "all") return true;
  if (raw == null || raw === "") return false;
  const value = Number(raw);
  return Number.isFinite(value) && (min === "all" || value >= min) && (max === "all" || value <= max);
}

function selected(value: number, single: Bound, multiple: readonly number[]) {
  return (single === "all" || single === value) && (!multiple.length || multiple.includes(value));
}

export function compareCards(a: Card, b: Card, sort: SortBy, locale: Locale, text: Text) {
  if (sort === "deck_order") return compareCardsByDefaultDeckOrder(a, b);
  if (sort === "name") return text(a).name.localeCompare(text(b).name, locale);
  const diff = sort === "cost" ? a.cost - b.cost : sort === "power" ? Number(b.power || 0) - Number(a.power || 0) : 0;
  return diff || a.card_no.localeCompare(b.card_no);
}

// Filter individual prints before grouping so a rarity filter can expose a
// specific print. The editor still resolves eligibility from the full catalog.
export function filterCardGroups(cards: readonly Card[], f: FilterState, locale: Locale, text: Text) {
  const keyword = f.search.normalize("NFKC").trim().replace(/^([a-z]+\d{2})[- ]?(\d{3})$/i, "$1-$2").toLocaleLowerCase(locale);
  const matched = cards.filter(card =>
    (f.filterType === "all" || card.card_type === f.filterType)
    && (f.filterPackage === "all" || card.package_short === f.filterPackage)
    && selected(card.attribute, f.filterAttr, f.selectedAttrs)
    && selected(card.rarity, f.filterRarity, f.selectedRarities)
    && selected(card.cost, f.filterCost, f.selectedCosts)
    && inRange(card.power, f.powerMin, f.powerMax)
    && inRange(card.r, f.distanceMin, f.distanceMax)
    && (!keyword || matchesCardSearch(card, text(card), keyword, locale)));
  return groupCardVariants(matched).sort((a,b) => compareCards(a.lowest, b.lowest, f.sortBy, locale, text));
}
