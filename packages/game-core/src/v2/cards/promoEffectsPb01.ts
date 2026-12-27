import { battleRoles, eventOf, fieldChoices, hasFeature, openFieldZones, opponentOf, parseFieldZone as parseZone, parseZone as parseFieldLocation, useKey, zoneChoice } from "../effects/selectors";
import { placeOnField, turnModifier } from "../effects/combinations";
import type { GameStateV2, PlayerIndex } from "../model";
import { effectiveValueV2 } from "../effects/atomicOps";
import { registerEffectV2, type EffectDefinitionV2 } from "../effects/registry";

function locationTargeting(state: GameStateV2, actor: PlayerIndex, prompt: string) {
  return { choices: openFieldZones(state, actor).map(zoneChoice), min: 1, max: 1, prompt, choiceKind: "field_location" as const };
}

function validateLocation(state: GameStateV2, actor: PlayerIndex, selected: readonly string[]): string | null {
  if (selected.length !== 1 || !selected[0].startsWith("zone:")) return "必须选择 1 个战区";
  return openFieldZones(state, actor).includes(parseZone(selected[0])) ? null : "所选战区当前不能放置角色";
}

const modifier = turnModifier("promo", "delta");

const definitions: EffectDefinitionV2[] = [
  {
    cardNo: "PB01-001",
    effectId: "destroyer-victory-range",
    contract: {
      cost: "none", target: "all-other-own-guardians-in-battle-zones",
      resolution: "increase-range-by-one", duration: "turn",
    },
    label: "毁灭者",
    trigger: "CHARACTER_BATTLE_RESOLVED",
    sourceZones: ["field"],
    ruleRefs: ["301.32", "301.41", "303.2.a.4", "304.1"],
    eventFilter: (_state, _actor, source, context) => eventOf(context, "CHARACTER_BATTLE_RESOLVED")?.winnerCardId === source,
    buildOperations: (state, actor, source) => battleRoles(state, actor)
      .filter((id) => id !== source && hasFeature(state, id, "银河护卫队"))
      .map((id) => modifier(source, id, "range", 1, "destroyer-victory-range")),
  },
  {
    cardNo: "PB01-002",
    effectId: "warm-bunny-finish",
    contract: {
      cost: "none", target: "character-attacked-again-this-turn",
      resolution: "retreat-declared-attack-target", duration: "instant",
    },
    label: "暖心小兔子",
    trigger: "ATTACK_DECLARED",
    sourceZones: ["field"],
    ruleRefs: ["301.14", "303.2.a.4", "304.1"],
    eventFilter: (state, actor, source, context) => {
      const event = eventOf(context, "ATTACK_DECLARED");
      if (!event || event.actor !== actor || event.attackerId !== source || event.target.kind !== "character") return false;
      const targetCardId = event.target.cardId;
      return (state.usage.attackedTargetCardIdsThisTurn ?? []).filter((id) => id === targetCardId).length >= 2;
    },
    buildOperations: (_state, _actor, _source, _targets, context) => [{ kind: "RETREAT", cardIds: [(eventOf(context, "ATTACK_DECLARED")!.target as { kind: "character"; cardId: string }).cardId] }],
  },
  {
    cardNo: "PB01-003",
    effectId: "galactic-dancer-bottom-deck",
    contract: {
      cost: "resolution-first:banish-self-from-base", target: "enemy-character-placed-by-effect",
      resolution: "return-placed-character-to-deck-bottom-after-prune", duration: "instant",
    },
    label: "银河舞者",
    trigger: "CHARACTER_PLACED",
    sourceZones: ["base"],
    optional: true,
    ruleRefs: ["301.15", "301.32", "304.1", "305.6"],
    eventFilter: (_state, actor, _source, context) => {
      const event = eventOf(context, "CHARACTER_PLACED");
      return Boolean(event && event.actor === opponentOf(actor) && event.placementKind === "effect");
    },
    buildOperations: (_state, _actor, source, _targets, context) => [
      { kind: "BANISH", cardIds: [source] },
      { kind: "MOVE_TO_DECK_BOTTOM", cardId: eventOf(context, "CHARACTER_PLACED")!.cardId, requiresPreviousSuccess: true },
    ],
  },
  {
    cardNo: "PB01-005",
    effectId: "dangerous-sisters-gamora-deploy",
    contract: {
      cost: "none", target: "open-own-battle-zone-or-available-base",
      resolution: "place-source-from-hand", duration: "instant",
    },
    label: "危险姐妹·卡魔拉",
    activation: "action",
    sourceZones: ["hand"],
    ruleRefs: ["301.12", "301.32", "304.2"],
    canActivate: (state, actor) => battleRoles(state, actor).filter((id) => hasFeature(state, id, "银河护卫队")).length >= 2 && fieldChoices(state, actor).length > 0,
    targeting: (state, actor) => ({ choices: fieldChoices(state, actor), min: 1, max: 1, prompt: "选择己方空战区或基地明置此卡", choiceKind: "field_location" }),
    validateTargets: (state, actor, _source, selected) => selected.length === 1 && fieldChoices(state, actor).includes(selected[0]) ? null : "所选场上位置不可用",
    buildOperations: (_state, _actor, source, selected) => [placeOnField(source, parseFieldLocation(selected[0]))],
  },
  {
    cardNo: "PB01-007",
    effectId: "preemptive-strike",
    contract: {
      cost: "none", target: "stronger-character-targeted-by-source-attack",
      resolution: "reduce-power-by-2000", duration: "turn",
    },
    label: "先决打击",
    trigger: "ATTACK_DECLARED",
    sourceZones: ["field"],
    ruleRefs: ["301.32", "301.41", "303.2.a.4", "304.1"],
    eventFilter: (state, actor, source, context) => {
      const event = eventOf(context, "ATTACK_DECLARED");
      return Boolean(event && event.actor === actor && event.attackerId === source && event.target.kind === "character" && effectiveValueV2(state, event.target.cardId, "power") > effectiveValueV2(state, source, "power"));
    },
    buildOperations: (_state, _actor, source, _targets, context) => {
      const target = (eventOf(context, "ATTACK_DECLARED")!.target as { kind: "character"; cardId: string }).cardId;
      return [modifier(source, target, "power", -2000, "preemptive-strike")];
    },
  },
  {
    cardNo: "PB01-009",
    effectId: "divine-descent-hulk",
    contract: {
      cost: "resolution-first:retreat-all-six-own-base-cards", target: "open-own-battle-zone-or-vacated-base",
      resolution: "place-source-from-hand-after-retreat", duration: "instant",
    },
    label: "神兵天降",
    activation: "action",
    sourceZones: ["hand"],
    ruleRefs: ["301.12", "301.14", "301.20", "301.32", "304.2"],
    canActivate: (state, actor) => state.players[actor].baseCards.length + state.players[actor].baseCovered.length === 6,
    targeting: (state, actor) => ({ choices: [...state.players[actor].baseCards, ...state.players[actor].baseCovered, ...fieldChoices(state, actor, true)], min: 7, max: 7, prompt: "选择基地全部 6 张卡撤退，再选择己方空战区或腾出的基地明置此卡", choiceKind: "mixed" }),
    validateTargets: (state, actor, _source, selected) => {
      const base = [...state.players[actor].baseCards, ...state.players[actor].baseCovered];
      const selectedBase = selected.filter((id) => base.includes(id));
      const zones = selected.filter((id) => id.startsWith("zone:"));
      if (base.length !== 6 || selectedBase.length !== 6 || !base.every((id) => selectedBase.includes(id))) return "必须撤退基地全部 6 张卡";
      return selected.length === 7 && zones.length === 1 && fieldChoices(state, actor, true).includes(zones[0]) ? null : "所选场上位置不可用";
    },
    buildOperations: (state, actor, source, selected) => {
      const base = selected.filter((id) => state.players[actor].baseCards.includes(id) || state.players[actor].baseCovered.includes(id));
      const destination = parseFieldLocation(selected.find((id) => id.startsWith("zone:"))!);
      return [{ kind: "RETREAT", cardIds: base }, { ...placeOnField(source, destination), requiresPreviousSuccess: true }];
    },
  },
  {
    cardNo: "PB01-010",
    effectId: "behind-enemy-lines-deploy",
    contract: {
      cost: "none", target: "one-open-enemy-battle-zone",
      resolution: "place-source-under-opponent-control", duration: "instant",
    },
    label: "深入敌后·潜入",
    activation: "action",
    sourceZones: ["hand"],
    ruleRefs: ["301.3", "301.12", "301.32", "304.2"],
    canActivate: (state, actor) => state.players[actor].baseCovered.length > state.players[opponentOf(actor)].baseCovered.length && openFieldZones(state, opponentOf(actor)).length > 0,
    targeting: (state, actor) => locationTargeting(state, opponentOf(actor), "选择敌方 1 个空战区放置此卡"),
    validateTargets: (state, actor, _source, selected) => validateLocation(state, opponentOf(actor), selected),
    buildOperations: (_state, actor, source, selected) => [{ kind: "PLACE_FIELD", cardId: source, destination: parseZone(selected[0]), controller: opponentOf(actor) }],
  },
  {
    cardNo: "PB01-010",
    effectId: "behind-enemy-lines-retreat",
    contract: {
      cost: "none", target: "one-controller-battle-character-power-4500-or-less",
      resolution: "retreat-selected-character", duration: "instant",
    },
    label: "深入敌后·撤退",
    trigger: "CHARACTER_PLACED",
    sourceZones: ["field"],
    ruleRefs: ["301.3", "301.14", "301.32", "304.1"],
    eventFilter: (_state, _actor, source, context) => eventOf(context, "CHARACTER_PLACED")?.cardId === source,
    condition: (state, actor) => battleRoles(state, actor).some((id) => effectiveValueV2(state, id, "power") <= 4500),
    targeting: (state, actor) => ({ choices: battleRoles(state, actor).filter((id) => effectiveValueV2(state, id, "power") <= 4500), min: 1, max: 1, prompt: "选择控制方战区 1 张战力 4500 或以下角色撤退" }),
    buildOperations: (_state, _actor, _source, targets) => [{ kind: "RETREAT", cardIds: [targets[0]] }],
  },
  {
    cardNo: "PB01-011",
    effectId: "astral-visitor",
    contract: {
      cost: "resolution-first:banish-one-level-4-or-higher-from-own-retreat", target: "open-own-battle-zone-or-available-base",
      resolution: "place-source-from-void-after-prune", duration: "instant",
    },
    label: "星体访客",
    activation: "action",
    usage: "turn_once",
    sourceZones: ["void"],
    ruleRefs: ["301.12", "301.15", "301.32", "304.2"],
    canActivate: (state, actor, source) => !state.usage.effectUseKeysThisTurn.includes(useKey(source, "astral-visitor")) && state.players[actor].retreat.some((id) => effectiveValueV2(state, id, "level") >= 4) && fieldChoices(state, actor).length > 0,
    targeting: (state, actor) => ({ choices: [...state.players[actor].retreat.filter((id) => effectiveValueV2(state, id, "level") >= 4), ...fieldChoices(state, actor)], min: 2, max: 2, prompt: "选择撤退区 1 张 Lv4 或以上角色裁剪，再选择己方空战区或基地明置此卡", choiceKind: "mixed" }),
    validateTargets: (state, actor, _source, selected) => {
      const costs = selected.filter((id) => state.players[actor].retreat.includes(id) && effectiveValueV2(state, id, "level") >= 4);
      const zones = selected.filter((id) => id.startsWith("zone:"));
      if (selected.length !== 2 || costs.length !== 1 || zones.length !== 1) return "必须选择 1 张合法撤退区角色和 1 个场上位置";
      return fieldChoices(state, actor).includes(zones[0]) ? null : "所选场上位置不可用";
    },
    buildOperations: (state, actor, source, selected) => {
      const cost = selected.find((id) => state.players[actor].retreat.includes(id))!;
      const destination = parseFieldLocation(selected.find((id) => id.startsWith("zone:"))!);
      return [
        { kind: "BANISH", cardIds: [cost], sourceCardId: source },
        { ...placeOnField(source, destination), requiresPreviousSuccess: true },
        { kind: "MARK_EFFECT_USED", key: useKey(source, "astral-visitor"), requiresPreviousSuccess: true },
      ];
    },
  },
];

export function registerPromoEffectsPb01V2(): void {
  for (const definition of definitions) registerEffectV2(definition);
}

export const PROMO_EFFECT_DEFINITIONS_PB01_V2: readonly EffectDefinitionV2[] = definitions;
