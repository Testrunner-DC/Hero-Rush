import { reprintNumbers } from "@hero-rush/game-core/client";
import type { Card } from "@hero-rush/game-core/card";
import type { AdminOverview } from "../../transport/http/adminApi";
import observed from "../../../contracts/observed-atoms.v1.json";

type Effects = AdminOverview["effects"];
type Definition = Effects["registeredEffects"][number] & {
  additionalTriggers?: string[];
  sourceZones?: string[];
  semanticContract?: Partial<Record<"condition" | "cost" | "target" | "duration", string>>;
};
const distinct = (values: string[]) => [...new Set(values)].sort();
const original = (no: string) => (reprintNumbers as Record<string, string>)[no] ?? no;

export function indexEffects(data: Effects, cards: Card[]) {
  const manifest = new Map(data.implementedCards.map(row => [row.cardNo, row]));
  const labels = new Map(data.atoms.map(atom => [atom.kind, atom.label]));
  const byNumber = new Map<string, Card>();
  for (const card of cards) {
    const current = byNumber.get(card.card_no);
    if (!current || card.rarity < current.rarity) byNumber.set(card.card_no, card);
  }
  return [...byNumber.values()].map(card => {
    const base = original(card.card_no);
    const entry = manifest.get(base);
    const defs: Definition[] = data.registeredEffects.filter(def => def.cardNo === base);
    const details = defs.map(def => ({
      def, kinds: (observed as Record<string, string[]>)[base + ":" + def.effectId] ?? [],
      timing: [def.activation === "action" ? "行动起动" : def.activation === "response" ? "应对起动" : "",
        ...(def.trigger ? ["触发", def.trigger] : []), ...def.additionalTriggers ?? []].filter(Boolean),
    }));
    const atoms = distinct(details.flatMap(row => row.kinds));
    const timing = distinct([...details.flatMap(row => row.timing), ...(card.abilityKinds?.includes("AUTO") ? ["常驻"] : [])]);
    const text = [card.card_no, base, card.name, card.feature_text, card.effect, ...timing,
      ...entry?.effectIds ?? [], ...defs.map(d => d.label), ...atoms, ...atoms.map(kind => labels.get(kind))].join(" ").toLowerCase();
    return { card, base, entry, details, atoms, timing, text };
  });
}
export type Indexed = ReturnType<typeof indexEffects>[number];

export function matches(row: Indexed, query: string, timing: string, kind: string) {
  return query.toLowerCase().trim().split(/\s+/).every(term => row.text.includes(term))
    && (!timing || row.timing.includes(timing)) && (!kind || row.atoms.includes(kind))
    && (!kind || !timing || row.details.some(d => d.kinds.includes(kind) && d.timing.includes(timing)));
}

export function impact(index: Indexed[], row: Indexed) {
  const shared = index.filter(other => other.base === row.base);
  const related = index.filter(other => other.base !== row.base &&
    other.atoms.some(kind => kind !== "MARK_EFFECT_USED" && row.atoms.includes(kind)));
  return { shared, related, tests: distinct([...shared, ...related].flatMap(r => r.entry?.tests ?? [])) };
}
