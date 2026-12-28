import type { AtomicOperationV2, BattleBaseLocationV2, GameStateV2, ModifierStateV2, PlayerIndex } from "../model";
import { conflictsWithUniqueV2 } from "./keywords";
import type { EffectContextV2, EffectDefinitionV2 } from "./registry";
import { eventOf, fieldChoices, openFieldZones, parseZone, zoneChoice } from "./selectors";

/** "If you do" is a dependency between operations, not an extra activation payment. */
export function ifSuccessful(first: AtomicOperationV2, ...following: AtomicOperationV2[]): AtomicOperationV2[] {
  return [first, ...following.map(op => ({ ...op, requiresPreviousSuccess: true }))];
}

/** 304.1.d. Bound compulsory placements by the current deck and free BASE slots.
 * An optional effect can separately require enough room for its full sequence. */
export function coverableDeckCount(state: GameStateV2, actor: PlayerIndex, leavingBase?: string): number {
  const { deck, baseCards, baseCovered } = state.players[actor];
  const freed = leavingBase && baseCards.includes(leavingBase) ? 1 : 0;
  return Math.max(0, Math.min(deck.length, 6 - baseCards.length - baseCovered.length + freed));
}

export function coverDeckTop(
  state: GameStateV2, actor: PlayerIndex, count: number,
  options: { sourceCardId?: string; leavingBase?: string } = {},
): AtomicOperationV2[] {
  const limit = Math.min(count, coverableDeckCount(state, actor, options.leavingBase));
  return state.players[actor].deck.slice(0, limit).map((cardId, index) => ({
    kind: "MOVE_TO_BASE", cardId, face: "down",
    ...(options.sourceCardId ? { sourceCardId: options.sourceCardId } : {}),
    ...(index > 0 ? { requiresPreviousSuccess: true } : {}),
  }));
}

type PlacementInput<T> = (state: GameStateV2, actor: PlayerIndex, source: string) => T;

/** Two explicit selections from disjoint groups. Normalize click order for resolution. */
export function pairedTargets(
  groups: PlacementInput<[readonly string[], readonly string[]]>,
  prompt: string,
  operations: (state: GameStateV2, actor: PlayerIndex, source: string, first: string, second: string) => AtomicOperationV2[],
): Required<Pick<EffectDefinitionV2, "condition" | "targeting" | "validateTargets" | "buildOperations">> {
  function resolve(state: GameStateV2, actor: PlayerIndex, source: string, ids: readonly string[]): [string, string] | null {
    if (ids.length !== 2 || ids[0] === ids[1]) return null;
    const [first, second] = groups(state, actor, source);
    if (first.includes(ids[0]) && second.includes(ids[1])) return [ids[0], ids[1]];
    if (first.includes(ids[1]) && second.includes(ids[0])) return [ids[1], ids[0]];
    return null;
  }
  return {
    condition: (state, actor, source) => groups(state, actor, source).every(group => group.length > 0),
    targeting(state, actor, source) {
      const [first, second] = groups(state, actor, source);
      const choices = first.length && second.length ? [...first, ...second] : [];
      return { choices, min: 2, max: 2, prompt, choiceKind: "mixed" };
    },
    validateTargets: (state, actor, source, ids) => resolve(state, actor, source, ids) ? null : prompt,
    buildOperations(state, actor, source, ids) {
      const pair = resolve(state, actor, source, ids);
      return pair ? operations(state, actor, source, ...pair) : [];
    },
  };
}

/** Single candidates are implicit in a location-only decision, including after recovery. */
export function fieldPlacement(
  candidates: PlacementInput<readonly string[]>,
  afterPlacement?: PlacementInput<AtomicOperationV2>,
  scope: "battle" | "field" = "battle",
): Required<Pick<EffectDefinitionV2, "targeting" | "validateTargets" | "buildOperations">> {
  const destinations = (state: GameStateV2, actor: PlayerIndex) => scope === "field"
    ? fieldChoices(state, actor) : openFieldZones(state, actor).map(zoneChoice);
  function resolve(state: GameStateV2, actor: PlayerIndex, source: string, selected: readonly string[]) {
    const cards = candidates(state, actor, source).filter(id => !conflictsWithUniqueV2(state, actor, id));
    const zones = destinations(state, actor).filter(zone => selected.includes(zone));
    const chosen = cards.length === 1 ? cards : cards.filter(id => selected.includes(id));
    if (selected.length !== (cards.length === 1 ? 1 : 2) || chosen.length !== 1 || zones.length !== 1) return null;
    return placeOnField(chosen[0], parseZone(zones[0]));
  }
  return {
    targeting(state, actor, source) {
      const cards = candidates(state, actor, source).filter(id => !conflictsWithUniqueV2(state, actor, id));
      const zones = destinations(state, actor);
      if (cards.length === 1) return { choices: zones, min: 1, max: 1, prompt: scope === "field" ? "选择己方空战区或基地明置角色" : "点击 1 个空战区直接放置角色", choiceKind: "field_location" };
      return { choices: cards.length && zones.length ? [...cards, ...zones] : [], min: 2, max: 2, prompt: "选择 1 张角色及其放置位置", choiceKind: "mixed" };
    },
    validateTargets(state, actor, source, selected) {
      return resolve(state, actor, source, selected) ? null : "必须选择 1 张合法角色和 1 个可用位置";
    },
    buildOperations(state, actor, source, selected) {
      const placement = resolve(state, actor, source, selected);
      if (!placement) return [];
      return afterPlacement ? ifSuccessful(placement, afterPlacement(state, actor, source)) : [placement];
    },
  };
}

type Placement = Required<Pick<EffectDefinitionV2, "targeting" | "validateTargets" | "buildOperations">>;

// Bind each decision to the triggering event, including after a save/restore.
export function eventPlacement(candidates: (s: GameStateV2, a: PlayerIndex, id: string, c?: EffectContextV2) => string[], scope: "field" | "battle" = "battle",
  after?: (s: GameStateV2, a: PlayerIndex, id: string, c?: EffectContextV2) => AtomicOperationV2[]): Placement {
  const placement = (c?: EffectContextV2) => fieldPlacement((s, a, id) => candidates(s, a, id, c), undefined, scope);
  return {
    targeting: (s, a, id, c) => placement(c).targeting(s, a, id),
    validateTargets: (s, a, id, ids, c) => placement(c).validateTargets(s, a, id, ids),
    buildOperations(s, a, id, ids, c) {
      const [op] = placement(c).buildOperations(s, a, id, ids);
      if (op?.kind !== "MOVE_TO_BASE" && op?.kind !== "PLACE_FIELD") return [];
      return ifSuccessful({ ...op, controller: a, sourceCardId: id }, ...(after?.(s, a, id, c) ?? []));
    },
  };
}

/** Existing operation IDs and optional mode fields are part of persisted replays. */
export function turnModifier(namespace: string, defaultMode: ModifierStateV2["mode"]) {
  return (sourceCardId: string, targetCardId: string, type: ModifierStateV2["type"], value: number,
    suffix: string, mode: ModifierStateV2["mode"] = defaultMode): AtomicOperationV2 => ({
    kind: "ADD_MODIFIER",
    modifier: {
      id: `${namespace}:${sourceCardId}:${suffix}:${targetCardId}`,
      sourceCardId, targetCardId, type, value, ...(mode ? { mode } : {}), duration: "turn",
    },
  });
}

interface DrawThenDiscard {
  cardNo: string;
  sourceZones: NonNullable<EffectDefinitionV2["sourceZones"]>;
  draw: Required<Pick<EffectDefinitionV2, "label" | "effectId" | "ruleRefs" | "trigger" | "eventFilter">>;
  discard: Required<Pick<EffectDefinitionV2, "label" | "effectId" | "ruleRefs">>;
  match: "source-and-actor" | "source";
  prompt: string;
}

// Resolve in two events. The newly drawn card must already be in hand when the
// player chooses, and a failed draw must never create a discard decision.
export function drawThenDiscard({ cardNo, sourceZones, draw, discard, match, prompt }: DrawThenDiscard): EffectDefinitionV2[] {
  return [
    {
      cardNo, ...draw, sourceZones: [...sourceZones],
      contract: {
        condition: "matching-trigger-with-nonempty-deck", cost: "none", target: "controller",
        resolution: "draw-one-with-source", duration: "instant", visibility: "public-count-private-hand",
      },
      condition: (state, actor) => state.players[actor].deck.length > 0,
      buildOperations: (_state, actor, sourceCardId) => [{ kind: "DRAW", actor, count: 1, sourceCardId }],
    },
    {
      cardNo, ...discard, sourceZones: [...sourceZones], trigger: "TURN_CARDS_DRAWN",
      contract: {
        condition: `drawn-by-${match}-with-nonempty-hand`, cost: "none", target: "one-from-current-hand",
        resolution: "discard-selected-card", duration: "instant", visibility: "private-choice-public-discard",
      },
      eventFilter: (_state, actor, source, context) => {
        const event = eventOf(context, "TURN_CARDS_DRAWN");
        return event?.sourceCardId === source && event.count === 1 && (match === "source" || event.actor === actor);
      },
      condition: (state, actor) => state.players[actor].hand.length > 0,
      targeting: (state, actor) => ({ choices: [...state.players[actor].hand], min: 1, max: 1, prompt }),
      buildOperations: (_state, _actor, _source, selected) => [{ kind: "DISCARD", cardIds: [selected[0]] }],
    },
  ];
}

/** A FIELD placement can enter an open battle zone or a face-up BASE slot. */
export function placeOnField(cardId: string, destination: BattleBaseLocationV2, sourceCardId?: string): AtomicOperationV2 {
  const source = sourceCardId ? { sourceCardId } : {};
  return destination === "base"
    ? { kind: "MOVE_TO_BASE", cardId, face: "up", ...source }
    : { kind: "PLACE_FIELD", cardId, destination, ...source };
}

type PickCards = (state: GameStateV2, actor: PlayerIndex, source: string) => string[];
type Then = (state: GameStateV2, actor: PlayerIndex, source: string, target: string) => AtomicOperationV2;
// A discard may still resolve when the conditional target is unavailable.
export function discardTop(cardNo: string, effectId: string, label: string, pick: PickCards, prompt: string, then: Then,
  scope: "battle" | "field" = "battle", duration: "turn" | "instant" = "instant"): EffectDefinitionV2 {
  return {
    cardNo, effectId, label, sourceZones: scope === "field" ? ["field", "base"] : ["field"],
    trigger: "CHARACTER_PLACED", optional: true, allowNoTargets: true, eventFilter: (_s, a, source, ctx) => ctx.triggerEvent?.type === "CHARACTER_PLACED" && ctx.triggerEvent.actor === a && ctx.triggerEvent.cardId === source,
    ruleRefs: ["301.15", "301.38", "304.1"],
    contract: { cost: "discard-top-one", target: "one-enemy-on-battle", resolution: effectId, duration },
    condition: (s, a) => s.players[a].deck.length > 0,
    targeting(s, a, id) {
      const choices = pick(s, a, id);
      const count = choices.length ? 1 : 0;
      return { choices, min: count, max: count, prompt };
    },
    buildOperations: (s, a, id, ids) => ifSuccessful({ kind: "DISCARD_DECK_TOP", actor: a, count: 1, sourceCardId: id },
      ...(ids.length ? [then(s, a, id, ids[0])] : [])),
  };
}
