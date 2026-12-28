import { guardians } from "./pb02Guardians";
import { cosmic } from "./pb02Cosmic";
import { alternatePrints } from "./alternatePrints";
import { bpFirst } from "./bp02/first";
import { bpSecond } from "./bp02/second";
import { bp02Placement, bp02Responses, bp02Control, bp02Recruitment } from "./bp02";
import { doomsdayEffects } from "./doomsdayEffects";
import { drawThenDiscard, ifSuccessful, pairedTargets, turnModifier } from "../effects/combinations";
import { registerEffectV2, type EffectDefinitionV2 } from "../effects/registry";
import { battleRoles, eventOf, hasFeature, opponentOf, prunedByOwnEffect, useKey } from "../effects/selectors";
import type { GameStateV2, PlayerIndex } from "../model";

const modifier = turnModifier("expansion", "delta");
const humans = (state: GameStateV2, actor: PlayerIndex) => state.players[actor].retreat.filter(id => hasFeature(state, id, "人类"));
const unused = (id: string) => (state: GameStateV2, _actor: PlayerIndex, source: string) =>
  !state.usage.effectUseKeysThisTurn.includes(useKey(source, id));

const definitions: EffectDefinitionV2[] = [
  ...guardians, ...cosmic, ...alternatePrints,
  ...bpFirst, ...bpSecond,
  ...doomsdayEffects,
  ...bp02Placement,
  ...bp02Responses,
  ...bp02Control,
  ...bp02Recruitment,
  {
    cardNo: "PB02-021", effectId: "fleeting-illusion", label: "转瞬幻象", sourceZones: ["base"],
    activation: "action", usage: "turn_once", ruleRefs: ["301.17", "304.2"],
    contract: { cost: "none", target: "one-human-in-own-retreat", resolution: "banish-selected", duration: "instant" },
    canActivate: unused("fleeting-illusion"),
    condition: (state, actor) => humans(state, actor).length > 0,
    targeting: (state, actor) => ({ choices: humans(state, actor), min: 1, max: 1, prompt: "裁剪我方撤退区1张人类角色" }),
    buildOperations: (_state, _actor, source, ids) => ifSuccessful(
      { kind: "BANISH", cardIds: [ids[0]], sourceCardId: source },
      { kind: "MARK_EFFECT_USED", key: useKey(source, "fleeting-illusion") }),
  },
  {
    cardNo: "PB02-020", effectId: "hesitation", label: "犹豫", sourceZones: ["field", "base"],
    trigger: "CHARACTER_PLACED", ruleRefs: ["301.40", "304.1"],
    contract: { cost: "none", target: "one-ally-on-battle", resolution: "range-and-power-bonus", duration: "turn" },
    eventFilter: (_state, actor, source, context) => {
      const event = eventOf(context, "CHARACTER_PLACED");
      return event?.actor === actor && event.cardId === source;
    },
    condition: (state, actor) => battleRoles(state, actor).length > 0,
    targeting: (state, actor) => ({ choices: battleRoles(state, actor), min: 1, max: 1, prompt: "选择我方战区1张角色获得R+1、战力+1000" }),
    buildOperations: (_state, _actor, source, ids) => [
      modifier(source, ids[0], "range", 1, "hesitation-range"),
      modifier(source, ids[0], "power", 1000, "hesitation-power"),
    ],
  },
  {
    cardNo: "SD05-015", effectId: "annihilating-bifrost", label: "歼灭虹桥", sourceZones: ["field"],
    activation: "action", usage: "turn_once", ruleRefs: ["301.15", "301.38", "304.2"],
    contract: { cost: "resolution-first:discard-one", target: "one-enemy-on-battle", resolution: "power-minus-1000", duration: "turn" },
    canActivate: unused("annihilating-bifrost"),
    ...pairedTargets((state, actor) => [state.players[actor].hand, battleRoles(state, opponentOf(actor))],
      "选择1张手牌和敌方战区1张角色",
      (_state, _actor, source, hand, target) => ifSuccessful(
        { kind: "DISCARD", cardIds: [hand] },
        modifier(source, target, "power", -1000, "annihilating-bifrost"),
        { kind: "MARK_EFFECT_USED", key: useKey(source, "annihilating-bifrost") })),
  },
  ...drawThenDiscard({
    cardNo: "SD06-014", sourceZones: ["void"], match: "source-and-actor", prompt: "选择1张手牌舍弃",
    draw: { label: "驰援", effectId: "to-the-rescue-draw", ruleRefs: ["301.17", "304.1"], trigger: "CARDS_BANISHED",
      eventFilter: prunedByOwnEffect },
    discard: { label: "驰援·舍弃", effectId: "to-the-rescue-discard", ruleRefs: ["301.15", "304.1"] },
  }),
];

export function registerExpansionEffectsV2() {
  for (const definition of definitions) registerEffectV2(definition);
}
