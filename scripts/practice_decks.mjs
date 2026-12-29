import { readFileSync } from "node:fs";
import { practiceLineups } from "../src/features/decks/practiceLineups.ts";

const read = file => JSON.parse(readFileSync(new URL("../public/" + file + ".json", import.meta.url)));
export const { cards } = read("cards");

export function tuningVariants(starters, catalog, rotation = 0) {
  const cardById = new Map(cards.map(card => [card.id, card]));
  return starters.map(starter => {
    const roles = starter.mainDeck.map(id => cardById.get(id));
    const color = roles[0].attribute;
    const present = new Set(roles.map(card => card.name));
    const replacements = catalog.flatMap(deck => deck.mainDeck)
      .map(id => cardById.get(id)).filter(card => card.attribute === color && !present.has(card.name));
    const distinct = [...new Map(replacements.map(card => [card.name, card])).values()];
    if (distinct.length < 10) throw Error(`Not enough tuning cards for ${starter.name}`);
    const start = rotation % distinct.length;
    const byName = [...distinct.slice(start), ...distinct.slice(0, start)];
    const changed = [...roles];
    // Rotate ten slots while keeping the starter's core and Rush composition.
    for (let index = 0; index < 10; index++) {
      const slot = (2 + rotation) % 5 + index * 5;
      const closest = byName.reduce((best, card, i) => Math.abs(card.cost - roles[slot].cost) < Math.abs(byName[best].cost - roles[slot].cost) ? i : best, 0);
      changed[slot] = byName.splice(closest, 1)[0];
    }
    return { ...starter, name: `${starter.name}-variant${rotation || ""}`, mainDeck: changed.map(card => card.id) };
  });
}

export function practiceDecks(pool) {
  if (pool === "training") {
    const decks = practiceLineups(cards).map(({ id, mainDeck, rushDeck }) => ({ name: id.slice(9), mainDeck, rushDeck }));
    if (decks.length !== 2) throw Error("Incomplete HRA training deck");
    return decks;
  }
  if (pool === "precons") return ["SD01", "SD02", "SD03", "SD04"].map(name => ({
    name, mainDeck: read("precon_" + name.toLowerCase()).cards,
    rushDeck: Array(9).fill(cards.find(c => c.card_type === 2 && c.card_no.startsWith(name)).id),
  }));
  if (pool !== "catalog") throw Error("Unknown practice deck pool");

  // Rotate the full catalog. A small colour pool may use a second colour for filler.
  const unique = Array.from(new Map(cards.map(c => [c.card_no, c])).values());
  const impacts = unique.filter(c => c.card_type === 2);
  const result = [];
  for (const color of new Set(unique.filter(c => c.card_type === 1).map(c => c.attribute))) {
    const pool = unique.filter(c => c.card_type === 1 && c.attribute === color);
    const count = Math.ceil(pool.length / 50);
    for (let j = 0; j < count; j++) {
      const batch = pool.filter((_, i) => i % count === j);
      const names = new Set(batch.map(c => c.name));
      const filler = pool.length < 50 ? unique.filter(c => c.card_type === 1 && c.attribute === (color === 2 ? 1 : 2)) : pool;
      for (const candidate of filler) {
        if (batch.length === 50) break;
        if (!names.has(candidate.name)) {
          batch.push(candidate);
          names.add(candidate.name);
        }
      }
      if (batch.length !== 50 || new Set(batch.map(c => c.attribute)).size > 2) throw Error("Invalid test deck");
      result.push({ name: "pool-" + color + "-" + j, mainDeck: batch.map(c => c.id),
        rushDeck: Array.from({ length: 9 }, (_, k) => impacts[(result.length * 9 + k) % impacts.length].id) });
    }
  }
  return result;
}
