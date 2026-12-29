import { useMemo } from "react";
import type { Card } from "@hero-rush/game-core/card";
import { useLocale, type Locale } from "./locale";
import bp01a from "./cards/bp01a";
import bp01b from "./cards/bp01b";
import sp01a from "./cards/sp01a";
import sp01b from "./cards/sp01b";
import { reprintNumbers as reprints } from "@hero-rush/game-core/client";
import expansion from "./cards/expansion";
import starter from "./cards/starter";

type Summary = readonly [name: string, effect: string];
const summaries: Readonly<Record<string, Summary>> = {...bp01a, ...bp01b, ...sp01a, ...sp01b, ...starter, ...expansion};
// English is searchable in every locale. Only Thai display needs the second dictionary.
let thai: typeof summaries | undefined;
let pending: Promise<void> | undefined;
let failure: unknown;
function loadThai() {
  return pending ??= import("./cards/thai").then(module => { thai = module.default; }, error => {
    failure = error;
    throw error;
  });
}

// Static server rendering needs synchronous lookups. Browser routes have a Suspense boundary.
if (import.meta.env.SSR) await loadThai();

function thaiText(key: string) {
  if (failure) throw failure;
  if (!thai) throw loadThai();
  return thai[key];
}

// Only equivalent display text is shared. A reprint keeps its own rule and print IDs.
export const summaryRefs: Readonly<Record<string, string>> = {
  "SD01-014": "BP01-018",
  "SD01-015": "BP01-020",
  "SD01-016": "BP01-023",
  "SD01-018": "BP01-026",
  "SD02-014": "BP01-053",
  "SD02-015": "BP01-057",
  "SD02-016": "BP01-059",
  "SD02-017": "BP01-060",
  "SD02-018": "BP01-056",
  "SD03-014": "BP01-083",
  "SD03-015": "BP01-080",
  "SD03-016": "BP01-081",
  "SD03-017": "BP01-087",
  "SD03-018": "BP01-085",
  "SD04-014": "BP01-119",
  "SD04-015": "BP01-111",
  "SD04-016": "BP01-115",
  "SD04-017": "BP01-114",
  "SD04-018": "BP01-118",
  "TB01-001（金）": "TB01-001",
  "TB01-001（银）": "TB01-001",
};

export function cardTextFor(locale: Locale, card: Card) {
  if (card.card_type === 2) {
    return { name: locale === "th" ? "รัชพอยต์" : locale === "zh" ? "冲击卡" : "Rush Point", effect: "", englishEffect: "", language: locale };
  }
  const original = (reprints as Record<string, string>)[card.card_no] ?? card.card_no;
  const key = summaryRefs[original] ?? original;
  const row = summaries[key];
  const englishEffect = row?.[1] ?? "";
  if (locale === "zh" || !row) return {
    language: "zh" as const, name: card.name, effect: card.abilityKinds === "" ? "" : card.effect, englishEffect,
  };
  const englishName = original === "SD03-014" ? "[Freedom Watcher] New Captain America" : row[0];
  if (locale === "en") return { language: locale, name: englishName, effect: englishEffect, englishEffect };
  const [name, effect] = thaiText(key);
  return { language: locale, name, effect, englishEffect };
}

export function useCardText() {
  const { locale } = useLocale();
  return useMemo(() => {
    const memo = new WeakMap<Card, ReturnType<typeof cardTextFor>>();
    return (card: Card) => {
      let result = memo.get(card);
      if (!result) {
        result = cardTextFor(locale, card);
        memo.set(card, result);
      }
      return result;
    };
  }, [locale]);
}
