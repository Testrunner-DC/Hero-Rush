import type { AtomicOperationV2, GameStateV2, PlayerIndex } from "../model";
import { effectiveValueV2 } from "../effects/effectiveValues";
import { fieldPlacement, ifSuccessful, pairedTargets, turnModifier } from "../effects/combinations";
import { registerEffectV2, type EffectContextV2, type EffectDefinitionV2 } from "../effects/registry";
import { battleBaseDestinations, battleRoles, eventOf, faceUpRoles, fieldZoneOf, hasFeature, opponentOf, useKey } from "../effects/selectors";
import { effectTargetFilter } from "../effects/targeting";

type State = GameStateV2;
type Actor = PlayerIndex;
type Targets = (s: State, a: Actor, source: string) => string[];
const modifier = turnModifier("soul", "delta");
const field: EffectDefinitionV2["sourceZones"] = ["field", "base"];
const ready = (id: string) => (s: State, _a: Actor, source: string) => !s.usage.effectUseKeysThisTurn.includes(useKey(source, id));
const mark = (source: string, id: string): AtomicOperationV2 => ({ kind: "MARK_EFFECT_USED", key: useKey(source, id) });
const entry: EffectDefinitionV2["eventFilter"] = (_s, a, source, c) => {
  const placed = eventOf(c, "CHARACTER_PLACED");
  return placed?.actor === a && placed.cardId === source;
};
const afterDiscard = (count: number): EffectDefinitionV2["eventFilter"] => (_s, _a, source, c) => {
  const event = eventOf(c, "CARDS_DISCARDED");
  return event?.sourceCardId === source && event.cardIds.length === count;
};
const one = (choices: string[], prompt: string) => ({ choices, min: 1, max: 1, prompt });
const mill = (actor: Actor, sourceCardId?: string): AtomicOperationV2 => ({
  kind: "DISCARD_DECK_TOP", actor, count: 1, ...(sourceCardId ? { sourceCardId } : {}),
});
const orange = (s: State, id: string) => s.cards[id]?.attribute === 6;
const level = (s: State, id: string) => effectiveValueV2(s, id, "level");
const power = (s: State, id: string) => effectiveValueV2(s, id, "power");
const einherjar = (s: State, id: string) => orange(s, id) && level(s, id) === 3
  && (hasFeature(s, id, "人类") || hasFeature(s, id, "阿斯加德"));
const moveToBase = (cardId: string, sourceCardId: string): AtomicOperationV2 =>
  ({ kind: "MOVE_BATTLE_BASE", cardId, destination: "base", sourceCardId });
const movable = (s: State, a: Actor) => battleRoles(s, opponentOf(a))
  .filter(id => battleBaseDestinations(s, opponentOf(a), id).includes("base"));

// 304.1.d, 304.2.c: if the second instruction has no legal targets,
// resolve the first one alone. Immunity counts as unavailability.
function followUp(candidates: Targets, prompt: string) {
  return (s: State, a: Actor, source: string) => {
    const choices = candidates(s, a, source).filter(effectTargetFilter(s, source));
    return choices.length ? one(choices, prompt) : { choices, min: 0, max: 0, prompt };
  };
}

function discardAndTarget(candidates: Targets, prompt: string,
  operations: (s: State, a: Actor, source: string, target: string) => AtomicOperationV2[], usage?: string,
): Pick<EffectDefinitionV2, "condition" | "targeting" | "validateTargets" | "buildOperations"> {
  const available = (s: State, a: Actor, source: string) => candidates(s, a, source).filter(effectTargetFilter(s, source));
  const discard = (s: State, a: Actor, source: string, hand: string, target?: string) =>
    ifSuccessful({ kind: "DISCARD", cardIds: [hand] },
      ...(target ? operations(s, a, source, target) : []), ...(usage ? [mark(source, usage)] : []));
  const pair = pairedTargets((s, a, source) => [s.players[a].hand, available(s, a, source)], prompt, discard);
  return {
    condition: (s, a) => s.players[a].hand.length > 0,
    targeting: (s, a, source) => available(s, a, source).length
      ? pair.targeting(s, a, source) : one(s.players[a].hand, "舍弃1张手牌"),
    validateTargets: (s, a, source, ids) => available(s, a, source).length
      ? pair.validateTargets(s, a, source, ids) : ids.length === 1 && s.players[a].hand.includes(ids[0]) ? null : prompt,
    buildOperations: (s, a, source, ids) => ids.length === 1
      ? discard(s, a, source, ids[0]) : pair.buildOperations(s, a, source, ids),
  };
}

function discardTopOnEntry(cardNo: string, effectId: string, label: string, resume = true): EffectDefinitionV2 {
  return {
    cardNo, effectId, label, sourceZones: field, trigger: "CHARACTER_PLACED", optional: true,
    eventFilter: entry, condition: (s, a) => s.players[a].deck.length > 0, ruleRefs: ["301.15", "304.1"],
    contract: { cost: "none", target: "own-deck-top", resolution: "discard-top", duration: "instant" },
    buildOperations: (_s, a, source) => [mill(a, resume ? source : undefined)],
  };
}

const matchEntrant = (context?: EffectContextV2) => fieldPlacement((s, a) => {
  const required = eventOf(context, "CARDS_DISCARDED")?.contextValue;
  return s.players[a].retreat.filter(id => orange(s, id) && level(s, id) === required);
});
const astral = fieldPlacement((s, a) => s.players[a].retreat.filter(id => orange(s, id) && level(s, id) <= 3 && hasFeature(s, id, "人类")),
  undefined, "field");
const revealed = (s: State, a: Actor, c?: EffectContextV2) => (eventOf(c, "CARDS_REVEALED")?.cards ?? [])
  .map(card => card.instanceId).filter(id => s.players[a].deck.includes(id));
const rebirth = (c?: EffectContextV2) => fieldPlacement((s, a) => revealed(s, a, c).filter(id => einherjar(s, id)), undefined, "field");

// Keep a compulsory remainder (self-retreat or discard) even if no placement
// is possible. This must not make a legal placement skippable.
function placementWithRemainder(factory: (c?: EffectContextV2) => ReturnType<typeof fieldPlacement>,
  rest: (s: State, a: Actor, source: string, placed?: string, c?: EffectContextV2) => AtomicOperationV2[],
): Pick<EffectDefinitionV2, "targeting" | "validateTargets" | "buildOperations"> {
  return {
    targeting(s, a, source, c) {
      const request = factory(c).targeting(s, a, source);
      return request.choices.length ? request : { ...request, min: 0, max: 0 };
    },
    validateTargets: (s, a, source, ids, c) => factory(c).validateTargets(s, a, source, ids),
    buildOperations(s, a, source, ids, c) {
      const actions = ids.length ? factory(c).buildOperations(s, a, source, ids) : [];
      const first = actions[0];
      const placed = first?.kind === "PLACE_FIELD" || first?.kind === "MOVE_TO_BASE" ? first.cardId : undefined;
      return [...actions, ...rest(s, a, source, placed, c)];
    },
  };
}

function reviveOnDiscard(cardNo: string, effectId: string, label: string,
  filter: (s: State, id: string) => boolean): EffectDefinitionV2 {
  return {
    cardNo, effectId, label, trigger: "CARDS_DISCARDED", sourceZones: ["retreat"], optional: true,
    ruleRefs: ["301.12", "301.15", "304.1"],
    contract: { cost: "none", target: "own-retreat-character-and-field-slot", resolution: "place-from-retreat", duration: "instant" },
    eventFilter: (_s, _a, source, c) => !!eventOf(c, "CARDS_DISCARDED")?.cardIds.includes(source),
    condition: (s, a, source) => s.players[a].retreat.includes(source),
    ...fieldPlacement((s, a) => s.players[a].retreat.filter(id => filter(s, id)), undefined, "field"),
  };
}

const definitions: EffectDefinitionV2[] = [
  {
    cardNo: "SD05-001", effectId: "nine-realms", label: "九界守护者", sourceZones: ["field"],
    trigger: "END_TRIGGERS_PROCESSED", ruleRefs: ["301.40", "303.2.a.6", "304.1"],
    contract: { cost: "none", target: "enemy-base-character", resolution: "subtract-current-power", duration: "turn" },
    eventFilter: (s, a, source, c) => eventOf(c, "END_TRIGGERS_PROCESSED")?.actor === a && s.players[a].field.rear.includes(source),
    targeting: (s, a) => one(s.players[opponentOf(a)].baseCards, "选择敌方基地1张角色降低战力"),
    buildOperations: (s, _a, source, ids) => [modifier(source, ids[0], "power", -power(s, source), "nine-realms")],
  },
  {
    cardNo: "SD05-001", effectId: "nine-realms-bonus", label: "九界守护者·额外抽卡", sourceZones: ["field", "retreat"],
    trigger: "CARDS_RETREATED", continuation: true, ruleRefs: ["301.16", "304.1"],
    contract: { cost: "none", target: "controller", resolution: "draw-on-direct-retreat", duration: "instant" },
    eventFilter: (_s, _a, source, c) => {
      const event = eventOf(c, "CARDS_RETREATED");
      return event?.reason === "state" && event.sourceCardId === source && !!event.directTargetId && event.cardIds.includes(event.directTargetId);
    },
    buildOperations: (_s, actor, sourceCardId) => [{ kind: "DRAW", actor, count: 1, sourceCardId }],
  },
  {
    cardNo: "SD05-002", effectId: "guardian-of-cosmos", label: "宇宙守护者", sourceZones: ["field"],
    activation: "response", usage: "turn_once", ruleRefs: ["301.17", "304.2"],
    contract: { cost: "none", target: "enemy-field-character-not-stronger", resolution: "prune-self-and-target", duration: "instant" },
    canActivate: ready("guardian-of-cosmos"),
    targeting: followUp((s, a, source) => faceUpRoles(s, opponentOf(a)).filter(id => power(s, id) <= power(s, source)),
      "选择敌方场上1张战力不高于此卡的角色"),
    buildOperations: (_s, _a, source, ids) => [{ kind: "BANISH", cardIds: [source, ...ids], sourceCardId: source }, mark(source, "guardian-of-cosmos")],
  },
  {
    cardNo: "SD05-003", effectId: "guardian-of-earth", label: "地球守护者", sourceZones: field,
    trigger: "CHARACTER_PLACED", usage: "turn_once", optional: true, ruleRefs: ["301.15", "301.38", "304.1"],
    contract: { cost: "resolution-first:discard-two", target: "own-hand", resolution: "remember-entrant-level", duration: "instant" },
    eventFilter: (_s, a, _source, c) => eventOf(c, "CHARACTER_PLACED")?.actor === opponentOf(a),
    condition: (s, a, source) => ready("guardian-of-earth")(s, a, source) && s.players[a].hand.length >= 2,
    targeting: (s, a) => ({ choices: s.players[a].hand, min: 2, max: 2, prompt: "选择2张手牌舍弃" }),
    buildOperations: (s, _a, source, ids, c) => {
      const entered = eventOf(c, "CHARACTER_PLACED");
      return entered ? ifSuccessful({ kind: "DISCARD", cardIds: [...ids], sourceCardId: source,
        contextValue: level(s, entered.cardId) }, mark(source, "guardian-of-earth")) : [];
    },
  },
  {
    cardNo: "SD05-003", effectId: "guardian-of-earth-place", label: "地球守护者·返场", sourceZones: field,
    trigger: "CARDS_DISCARDED", continuation: true, ruleRefs: ["301.12", "301.38", "304.1"],
    contract: { cost: "none", target: "own-orange-matching-level-and-slot", resolution: "place-from-retreat", duration: "instant" },
    eventFilter: afterDiscard(2),
    targeting: (s, a, source, c) => matchEntrant(c).targeting(s, a, source),
    validateTargets: (s, a, source, ids, c) => matchEntrant(c).validateTargets(s, a, source, ids),
    buildOperations: (s, a, source, ids, c) => matchEntrant(c).buildOperations(s, a, source, ids),
  },
  discardTopOnEntry("SD05-004", "astral-return", "星体归还术"),
  {
    cardNo: "SD05-004", effectId: "astral-return-place", label: "星体归还术·返场", sourceZones: field,
    trigger: "CARDS_DISCARDED", continuation: true, ruleRefs: ["301.12", "301.16", "301.38", "304.1"],
    contract: { cost: "none", target: "own-orange-human-up-to-three", resolution: "place-and-retreat-self", duration: "instant" },
    eventFilter: afterDiscard(1),
    ...placementWithRemainder(() => astral, (_s, _a, source) => [{ kind: "RETREAT", cardIds: [source], sourceCardId: source }]),
  },
  {
    cardNo: "SD05-005", effectId: "einherjar-rebirth", label: "英灵重生", sourceZones: field,
    trigger: "CHARACTER_PLACED", eventFilter: entry, ruleRefs: ["301.28", "304.1"],
    contract: { cost: "none", target: "top-three", resolution: "reveal-top-three", duration: "instant" },
    buildOperations: (s, a, source) => [{ kind: "REVEAL", cardIds: s.players[a].deck.slice(0, 3), sourceCardId: source }],
  },
  {
    cardNo: "SD05-005", effectId: "einherjar-rebirth-place", label: "英灵重生·选择", sourceZones: field,
    trigger: "CARDS_REVEALED", continuation: true, ruleRefs: ["301.12", "301.15", "304.1"],
    contract: { cost: "none", target: "revealed-orange-level-three-human-or-asgard", resolution: "place-then-discard-rest", duration: "instant" },
    eventFilter: (s, a, source, c) => eventOf(c, "CARDS_REVEALED")?.sourceCardId === source && !!revealed(s, a, c).length,
    ...placementWithRemainder(rebirth, (s, a, _source, placed, c) => {
      const rest = revealed(s, a, c).filter(id => id !== placed);
      return rest.length ? [{ kind: "DISCARD", cardIds: rest }] : [];
    }),
  },
  {
    cardNo: "SD05-006", effectId: "einherjar-guide", label: "英灵引路人", sourceZones: ["hand"],
    activation: "action", ruleRefs: ["301.15", "301.38", "304.2"],
    contract: { cost: "resolution-first:discard-self", target: "own-orange-level-three-human-or-asgard", resolution: "return-to-hand", duration: "instant" },
    targeting: followUp((s, a) => s.players[a].retreat.filter(id => einherjar(s, id)), "选择我方撤退区1张Lv3橙色人类或阿斯加德角色"),
    buildOperations: (_s, _a, source, ids) => {
      const discard: AtomicOperationV2 = { kind: "DISCARD", cardIds: [source] };
      return ids.length ? ifSuccessful(discard, { kind: "MOVE_TO_HAND", cardIds: [...ids], sourceCardId: source }) : [discard];
    },
  },
  {
    cardNo: "SD05-007", effectId: "elegant-choice", label: "优雅抉择", sourceZones: ["field"],
    activation: "action", usage: "turn_once", ruleRefs: ["301.15", "301.33", "301.38", "304.2"],
    contract: { cost: "resolution-first:discard-one", target: "self", resolution: "lose-all-effects", duration: "turn" },
    canActivate: ready("elegant-choice"),
    targeting: (s, a) => one(s.players[a].hand, "选择1张手牌舍弃，使此卡本回合失去效果"),
    buildOperations: (_s, _a, source, ids) => ifSuccessful({ kind: "DISCARD", cardIds: [...ids] },
      { kind: "MARK_EFFECT_USED", key: useKey(source, "elegant-choice"), suppressSelf: source }),
  },
  {
    cardNo: "SD05-008", effectId: "sanctum-guardian", label: "圣殿守护者", sourceZones: field,
    trigger: "CHARACTER_PLACED", optional: true, usage: "turn_once", ruleRefs: ["301.37", "304.1"],
    contract: { cost: "none", target: "own-retreat-human", resolution: "return-to-deck-bottom", duration: "instant" },
    eventFilter: (s, a, _source, c) => {
      const entry = eventOf(c, "CHARACTER_PLACED");
      return entry?.actor === a && orange(s, entry.cardId);
    },
    condition: ready("sanctum-guardian"),
    targeting: (s, a) => one(s.players[a].retreat.filter(id => hasFeature(s, id, "人类")), "选择我方撤退区1张人类角色移回卡组底"),
    buildOperations: (_s, _a, source, ids) => ifSuccessful({ kind: "MOVE_TO_DECK_BOTTOM", cardId: ids[0] }, mark(source, "sanctum-guardian")),
  },
  discardTopOnEntry("SD05-009", "mystic-reversal", "秘术逆转", false),
  {
    cardNo: "SD05-009", effectId: "mystic-reversal-retreat", label: "秘术逆转·撤退", sourceZones: field,
    trigger: "END_TRIGGERS_PROCESSED", optional: true, ruleRefs: ["301.16", "301.38", "303.2.a.6", "304.1"],
    contract: { cost: "resolution-first:retreat-self", target: "enemy-level-three-battle", resolution: "retreat", duration: "instant" },
    eventFilter: (_s, a, _source, c) => eventOf(c, "END_TRIGGERS_PROCESSED")?.actor === opponentOf(a),
    condition: (s, a, source) => faceUpRoles(s, a).includes(source),
    targeting: followUp((s, a) => battleRoles(s, opponentOf(a)).filter(id => level(s, id) === 3), "选择敌方战区1张Lv3角色撤退"),
    buildOperations: (_s, _a, source, ids) => {
      const self: AtomicOperationV2 = { kind: "RETREAT", cardIds: [source], sourceCardId: source };
      return ids.length ? ifSuccessful(self, { kind: "RETREAT", cardIds: [...ids], sourceCardId: source }) : [self];
    },
  },
  {
    cardNo: "SD05-010", effectId: "banishing-judgment", label: "驱逐裁决", sourceZones: field,
    trigger: "CHARACTER_PLACED", optional: true, ruleRefs: ["301.15", "301.24", "301.38", "304.1"],
    contract: { cost: "resolution-first:discard-deck-top", target: "enemy-battle-level-up-to-three", resolution: "move-to-base", duration: "instant" },
    eventFilter: entry, condition: (s, a) => s.players[a].deck.length > 0,
    targeting: followUp((s, a) => movable(s, a).filter(id => level(s, id) <= 3), "选择敌方战区1张Lv3或以下角色移至基地"),
    buildOperations: (_s, a, source, ids) => ids.length ? ifSuccessful(mill(a), moveToBase(ids[0], source)) : [mill(a)],
  },
  {
    cardNo: "SD05-011", effectId: "exile-judgment", label: "流放裁决", sourceZones: field,
    trigger: "CHARACTER_PLACED", optional: true, ruleRefs: ["301.15", "301.24", "301.38", "304.1"],
    contract: { cost: "resolution-first:discard-one", target: "enemy-wing", resolution: "move-to-base", duration: "instant" },
    eventFilter: entry,
    ...discardAndTarget((s, a) => movable(s, a).filter(id => {
      const zone = fieldZoneOf(s, opponentOf(a), id);
      return zone === "flankLeft" || zone === "flankRight";
    }), "选择1张手牌和敌方侧翼区1张角色", (_s, _a, source, target) => [moveToBase(target, source)]),
  },
  {
    cardNo: "SD05-012", effectId: "shield-of-asgard", label: "阿斯加德之盾", sourceZones: ["hand"],
    activation: "action", ruleRefs: ["301.28", "301.38", "304.2"],
    contract: { cost: "resolution-first:reveal-self", target: "self", resolution: "return-to-deck-top", duration: "instant" },
    buildOperations: (_s, _a, source) => ifSuccessful({ kind: "REVEAL", cardIds: [source], sourceCardId: source },
      { kind: "MOVE_TO_DECK_TOP", cardId: source, sourceCardId: source }),
  },
  {
    cardNo: "SD05-013", effectId: "einherjar-blessing", label: "英灵祝福", sourceZones: ["field"],
    activation: "action", usage: "turn_once", ruleRefs: ["301.15", "301.38", "301.40", "304.2"],
    contract: { cost: "resolution-first:discard-one", target: "own-field-character", resolution: "range-and-power-increase", duration: "turn" },
    canActivate: ready("einherjar-blessing"),
    ...discardAndTarget(faceUpRoles, "选择1张手牌和我方场上1张角色", (s, _a, source, target) => [
      modifier(source, target, "range", 1, "blessing-range"),
      modifier(source, target, "power", hasFeature(s, target, "阿斯加德") ? 2000 : 1000, "blessing-power"),
    ], "einherjar-blessing"),
  },
  {
    cardNo: "SD05-014", effectId: "banishing-bifrost", label: "驱逐虹桥", sourceZones: ["field"],
    activation: "action", usage: "turn_once", ruleRefs: ["301.15", "301.24", "301.38", "304.2"],
    contract: { cost: "resolution-first:discard-one", target: "enemy-battle-not-stronger", resolution: "move-to-base", duration: "instant" },
    canActivate: ready("banishing-bifrost"),
    ...discardAndTarget((s, a, source) => movable(s, a).filter(id => power(s, id) <= power(s, source)),
      "选择1张手牌和敌方战区1张战力不高于此卡的角色", (_s, _a, source, target) => [moveToBase(target, source)], "banishing-bifrost"),
  },
  discardTopOnEntry("SD05-016", "nine-realms-executioner", "九界刽子手"),
  {
    cardNo: "SD05-016", effectId: "executioner-attach", label: "九界刽子手·结附", sourceZones: field,
    trigger: "CARDS_DISCARDED", continuation: true, ruleRefs: ["301.25", "301.38", "304.1"],
    contract: { cost: "none", target: "own-retreat-asgard", resolution: "attach-to-source", duration: "instant" },
    eventFilter: afterDiscard(1),
    targeting: (s, a) => one(s.players[a].retreat.filter(id => hasFeature(s, id, "阿斯加德")), "选择我方撤退区1张阿斯加德角色结附于此卡"),
    buildOperations: (_s, _a, source, ids) => [{ kind: "ATTACH", hostCardId: source, cardId: ids[0], sourceCardId: source }],
  },
  reviveOnDiscard("SD05-017", "reborn-from-hell", "地狱重生", (s, id) => s.cards[id].name.includes("海拉")),
  reviveOnDiscard("SD05-018", "animate-dead", "死者苏生", (s, id) => hasFeature(s, id, "阿斯加德")),
];

export function registerSoulEffectsV2() {
  for (const definition of definitions) registerEffectV2(definition);
}
