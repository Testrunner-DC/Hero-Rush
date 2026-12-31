import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import type { CardDatabase } from "../../types/card";
import { effectiveValueV2, effectiveKeywordsV2, validateStateInvariantsV2 } from "../index";
import { fixture } from "./expansionFixture";

// Derive comparison groups from printed text, independently of reprints.json.
// Synthetic board: identical input on every run except the number under test.
const { cards } = JSON.parse(readFileSync(new URL("../../../../../public/cards.json", import.meta.url), "utf8")) as CardDatabase;
const groups = new Map<string, Set<string>>();
for (const c of cards.filter(c => c.card_type === 1)) {
  const key = JSON.stringify([c.name, c.effect.replace(/\s/g,""), c.cost, c.power, c.r, c.attribute, c.feature_text]);
  if (!groups.has(key)) groups.set(key, new Set());
  groups.get(key)!.add(c.card_no);
}
const zones = ["base", "vanguard", "flankLeft", "flankRight", "rear"] as const;
function compare(no: string) {
  const results = [];
  for (const zone of zones) for (const attached of [false,true]) {
    const { state, own, foe, putPrinted } = fixture();
    const slot = zone === "base" ? own.baseCards : own.field[zone];
    const front = putPrinted(foe.field.vanguard, "SD02-018", foe);
    const host = attached ? putPrinted(slot, "BP02-045") : undefined;
    const id = putPrinted(host ? (state.attachments[host] = []) : slot, no);
    expect(validateStateInvariantsV2(state)).toEqual([]);
    const stats = (card: string) => ({
      power: effectiveValueV2(state,card,"power"), range: effectiveValueV2(state,card,"range"),
      level: effectiveValueV2(state,card,"level"), keywords: effectiveKeywordsV2(state,card),
    });
    results.push({zone, attached, source: stats(id), host: host && stats(host), enemy: stats(front)});
  }
  return results;
}
for (const numbers of groups.values()) {
  if (numbers.size < 2) continue;
  const [reference,...variants] = [...numbers].sort();
  for (const no of variants) {
    it(reference + " vs " + no + " — same printed characteristics, 5 zones × standalone/attached", () => {
      expect(compare(no)).toEqual(compare(reference));
    });
  }
}
