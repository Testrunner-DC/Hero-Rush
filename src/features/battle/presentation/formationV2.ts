import type { BattleViewV2, FieldZoneV2, PlayerViewV2 } from "@hero-rush/game-core";

export const fieldZones: FieldZoneV2[] = ["vanguard", "flankLeft", "flankRight", "rear"];
type Layout = Record<FieldZoneV2, string | null>;

export function currentFormation(view: BattleViewV2): Layout {
  const field = view.players[view.viewer].field;
  return Object.fromEntries(fieldZones.map(zone => [zone, field[zone][0]?.instanceId ?? null])) as Layout;
}

// Clicking another character and clicking an empty slot are the same swap.
// Until confirmation only the acting seat's display changes.
export function swapFormation(layout: Layout, id: string, destination: FieldZoneV2): Layout {
  const source = fieldZones.find(zone => layout[zone] === id);
  if (!source || source === destination) return layout;
  return { ...layout, [source]: layout[destination], [destination]: id };
}

export function previewFormation(view: BattleViewV2, layout: Layout): BattleViewV2["players"] {
  const actor = view.viewer;
  const player = view.players[actor];
  const cards = new Map(Object.values(player.field).flat().map(card => [card.instanceId, card]));
  const field = Object.fromEntries(fieldZones.map(zone => {
    const id = layout[zone];
    const card = id && cards.get(id);
    return [zone, card ? [card] : []];
  })) as PlayerViewV2["field"];
  const players: BattleViewV2["players"] = [...view.players];
  players[actor] = { ...player, field };
  return players;
}
