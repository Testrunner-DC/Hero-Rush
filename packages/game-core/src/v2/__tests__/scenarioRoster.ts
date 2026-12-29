import { createGameV2, instantiateDeckV2, type CreateGameInputV2 } from "../setup";

// Cross-card experiments deliberately combine cards from more than two colours.
// Open a legal match, then arrange the scenario's printed identities on the
// already shuffled instances. Never expose this fixture as a game entry point.
export function createScenarioRoster(input: CreateGameInputV2) {
  const definitions = new Map(input.cardDefinitions.map(c => [c.id, c]));
  const roster = [...new Map(input.cardDefinitions.filter(c => c.card_type === 1 && (c.attribute === 1 || c.attribute === 2))
    .map(c => [c.name, c.id])).values()].slice(0, 50);
  const state = createGameV2({ ...input, players: [
    { ...input.players[0], mainDeck: roster }, { ...input.players[1], mainDeck: roster },
  ] });
  for (const actor of [0, 1] as const) {
    const ids = input.players[actor].mainDeck;
    if (ids.length !== 50 || ids.some(id => definitions.get(id)?.card_type !== 1)) throw Error("Invalid scenario roster");
    instantiateDeckV2(ids, actor, "main", state.cards, definitions);
  }
  return state;
}
