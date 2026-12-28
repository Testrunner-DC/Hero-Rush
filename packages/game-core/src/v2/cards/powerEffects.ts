import type { AtomicOperationV2, GameStateV2, PlayerIndex } from "../model";
import { effectiveValueV2 } from "../effects/effectiveValues";
import { fieldPlacement, ifSuccessful, pairedTargets, turnModifier } from "../effects/combinations";
import { samePrintedNameV2 } from "../effects/keywords";
import { registerEffectV2, type EffectDefinitionV2 } from "../effects/registry";
import { battleBaseDestinations, battleRoles, eventOf, hasFeature, opponentOf, prunedByOwnEffect, useKey } from "../effects/selectors";
import { isCardEffectSuppressedV2 } from "../effects/suppression";
import { effectTargetFilter } from "../effects/targeting";

type PickCards = (state: GameStateV2, actor: PlayerIndex, source: string) => string[];
type Then = (state: GameStateV2, actor: PlayerIndex, source: string, target: string) => AtomicOperationV2;
// A character can re-enter play and trigger again this turn. Both applications
// on the same target must survive until expiry, even when the source left play.
const modifier = (s: GameStateV2) => turnModifier("power-deck:" + s.effects.resolvedEffectIds.length, "delta");
const front = (s: GameStateV2, a: PlayerIndex, source: string) => s.players[a].field.vanguard.includes(source);
const enemyBattle: PickCards = (s, a) => battleRoles(s, opponentOf(a));
const retreat: Then = (_s, _a, sourceCardId, target) => ({ kind: "RETREAT", cardIds: [target], sourceCardId });
const recover: Then = (_s, _a, _id, target) => ({ kind: "RETURN_TO_HAND", cardIds: [target] });
const purple: PickCards = (s, a) => s.players[a].retreat.filter(id => s.cards[id].attribute === 5);
const cabal: PickCards = (s, a) => s.players[a].retreat.filter(id => hasFeature(s, id, "秘密内阁"));
const entered: EffectDefinitionV2["eventFilter"] = (_s, a, source, ctx) => {
  const event = eventOf(ctx, "CHARACTER_PLACED");
  return event?.actor === a && event.cardId === source;
};

// 304.1.d and 304.2.c: the initial prune is legal even with no second target.
// When both groups exist, exactly one card from each must be selected.
function prune(cardNo: string, effectId: string, label: string, first: PickCards,
  second: PickCards, targetLabel: string, resolution: string, then: Then,
  options: { once?: boolean; self?: (s: GameStateV2, a: PlayerIndex, id: string) => boolean; turn?: boolean } = {},
): EffectDefinitionV2 {
  const eligible: PickCards = (s, a, id) => options.self?.(s, a, id) ? [] : second(s, a, id).filter(effectTargetFilter(s, id));
  const effect = (s: GameStateV2, a: PlayerIndex, id: string, payment: string, target?: string) => {
    const follow: AtomicOperationV2[] = [];
    if (target || options.self?.(s, a, id)) follow.push(then(s, a, id, target ?? id));
    if (options.once) follow.push({ kind: "MARK_EFFECT_USED", key: useKey(id, effectId) });
    return ifSuccessful({ kind: "BANISH", sourceCardId: id, cardIds: [payment] }, ...follow);
  };
  const pay = first === purple ? "裁剪我方撤退区1张紫色角色" : "裁剪我方撤退区1张秘密内阁角色";
  const pair = pairedTargets((s, a, id) => [first(s, a, id), eligible(s, a, id)], pay + "，选择" + targetLabel, effect);
  return {
    cardNo, effectId, label, sourceZones: ["field"],
    ruleRefs: ["301.17", "301.38", options.once ? "304.2" : "304.1"],
    contract: { cost: first === purple ? "prune-purple-from-retreat" : "prune-cabal-from-retreat",
      target: targetLabel, resolution, duration: options.turn ? "turn" : "instant" },
    ...(options.once ? {
      activation: "action" as const, usage: "turn_once" as const,
      canActivate: (s: GameStateV2, _a: PlayerIndex, id: string) => !s.usage.effectUseKeysThisTurn.includes(useKey(id, effectId)),
    } : {
      trigger: "CHARACTER_SUMMONED" as const, optional: true,
      eventFilter: ((_s, a, id, ctx) => {
        const e = eventOf(ctx, "CHARACTER_SUMMONED");
        return e?.cardId === id && e.actor === a && e.destination !== "base";
      }) satisfies EffectDefinitionV2["eventFilter"],
    }),
    condition: (s, a, id) => first(s, a, id).length > 0,
    targeting: (s, a, id) => eligible(s, a, id).length ? pair.targeting(s, a, id)
      : { choices: first(s, a, id), min: 1, max: 1, prompt: pay },
    validateTargets: (s, a, id, ids) => eligible(s, a, id).length ? pair.validateTargets(s, a, id, ids)
      : ids.length === 1 && first(s, a, id).includes(ids[0]) ? null : pay,
    buildOperations: (s, a, id, ids) => eligible(s, a, id).length ? pair.buildOperations(s, a, id, ids)
      : ids.length === 1 && first(s, a, id).includes(ids[0]) ? effect(s, a, id, ids[0]) : [],
  };
}

function discardTop(cardNo: string, effectId: string, label: string, pick: PickCards, prompt: string, then: Then): EffectDefinitionV2 {
  const field = cardNo === "SD06-018";
  return {
    cardNo, effectId, label, sourceZones: field ? ["field", "base"] : ["field"],
    trigger: "CHARACTER_PLACED", optional: true, allowNoTargets: true, eventFilter: entered,
    ruleRefs: ["301.15", "301.38", "304.1"],
    contract: { cost: "discard-top-one", target: "one-enemy-on-battle", resolution: effectId, duration: cardNo === "SD06-011" ? "turn" : "instant" },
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

const definitions: EffectDefinitionV2[] = [
  prune("SD06-001", "genius-burden", "天才的重负", purple,
    (s, a, id) => enemyBattle(s, a, id).filter(t => effectiveValueV2(s, t, "level") <= 4),
    "敌方战区1张Lv4或以下角色", "retreat-enemy", retreat),
  prune("SD06-002", "peerless-blade", "无双之刃", purple,
    (s, a, id) => front(s, a, id) ? enemyBattle(s, a, id).filter(t => {
      const power = effectiveValueV2(s, t, "power");
      return power > 0 && power < s.cards[t].power && effectiveValueV2(s, t, "level") <= 5;
    }) : [], "敌方战区1张Lv5或以下的受伤角色", "retreat-wounded-if-front", retreat),
  prune("SD06-003", "peerless-spear", "无双之矛", purple,
    (s, a, id) => front(s, a, id) ? enemyBattle(s, a, id).filter(t => effectiveValueV2(s, t, "range") === 0) : [],
    "敌方战区1张R0角色", "retreat-zero-range-if-front", retreat),
  prune("SD06-004", "black-tongue", "黑舌", purple, enemyBattle,
    "敌方战区1张角色", "reduce-power-by-1000-or-3000",
    (s, a, id, t) => modifier(s)(id, t, "power", front(s, a, id) ? -3000 : -1000, "black-tongue"), { turn: true }),
  prune("SD06-005", "amass-cosmos", "汇聚宇宙", purple, battleRoles,
    "我方战区1张角色参照战力", "boost-power-by-one-or-all",
    (s, a, id, t) => modifier(s)(id, id, "power", (front(s, a, id) ? battleRoles(s, a) : [t])
      .reduce((sum, card) => sum + effectiveValueV2(s, card, "power"), 0), "amass-cosmos"), { self: front, turn: true }),
  prune("SD06-006", "shaping-axe", "塑形巨斧", purple, enemyBattle,
    "敌方战区1张角色", "reduce-range-by-1-or-3",
    (s, a, id, t) => modifier(s)(id, t, "range", front(s, a, id) ? -3 : -1, "shaping-axe"), { turn: true }),
  prune("SD06-007", "super-hunter", "超级猎手", cabal, (s, a) => s.players[opponentOf(a)].retreat,
    "敌方撤退区1张角色", "prune-opponent-retreat",
    (_s, _a, sourceCardId, t) => ({ kind: "BANISH", sourceCardId, cardIds: [t] })),
  prune("SD06-008", "psychokinesis-spike", "念力尖刺", cabal, enemyBattle,
    "敌方战区1张角色", "reduce-power-by-500",
    (s, _a, id, t) => modifier(s)(id, t, "power", -500, "psychokinesis-spike"), { once: true, turn: true }),
  prune("SD06-009", "drain-cosmos", "汲取宇宙", cabal, () => [], "我方", "draw-one",
    (_s, actor, sourceCardId) => ({ kind: "DRAW", actor, sourceCardId, count: 1 }), { self: () => true }),
  prune("SD06-010", "red-eyes", "红眼", cabal,
    (s, a, id) => s.players[a].retreat.filter(t => !samePrintedNameV2(s, id, t) && hasFeature(s, t, "黑暗教团")),
    "我方撤退区1张与此卡名称不同的黑暗教团角色", "recover-black-order", recover),
  discardTop("SD06-011", "swarming-assault", "蜂拥突袭", enemyBattle, "选择敌方战区1张角色",
    (s, _a, id, t) => modifier(s)(id, t, "power", -1000, "swarming-assault")),
  discardTop("SD06-012", "giant-crash", "巨兽冲撞",
    (s, a, id) => enemyBattle(s, a, id).filter(t => effectiveValueV2(s, t, "level") <= 3
      && battleBaseDestinations(s, opponentOf(a), t).includes("base")), "选择敌方战区1张Lv3或以下角色移入基地",
    (_s, _a, sourceCardId, cardId) => ({ kind: "MOVE_BATTLE_BASE", cardId, sourceCardId, destination: "base" })),
  {
    cardNo: "SD06-015", effectId: "reversal-energy", label: "能量逆转", sourceZones: ["void"],
    trigger: "CARDS_BANISHED", eventFilter: prunedByOwnEffect, ruleRefs: ["301.17", "301.38", "301.40", "304.1"],
    contract: { cost: "none", target: "one-enemy-on-battle", resolution: "power-minus-1000-then-self-to-deck-bottom", duration: "turn" },
    targeting: (s, a, id) => ({ choices: enemyBattle(s, a, id), min: 1, max: 1, prompt: "选择敌方战区1张角色战力-1000" }),
    buildOperations: (s, a, id, ids) => ifSuccessful(modifier(s)(id, ids[0], "power", -1000, "reversal-energy"),
      ...(s.players[a].void.includes(id) ? [{ kind: "MOVE_TO_DECK_BOTTOM" as const, cardId: id }] : [])),
  },
  {
    cardNo: "SD06-016", effectId: "interstellar-commander", label: "星际指挥官", sourceZones: ["void"],
    trigger: "CARDS_BANISHED", eventFilter: prunedByOwnEffect, optional: true, ruleRefs: ["301.12", "301.17", "304.1"],
    contract: { cost: "none", target: "cabal-level-two-or-less-in-void-and-empty-battle", resolution: "place-from-void", duration: "instant" },
    ...fieldPlacement((s, a) => s.players[a].void.filter(t => hasFeature(s, t, "秘密内阁") && effectiveValueV2(s, t, "level") <= 2)),
  },
  {
    cardNo: "SD06-017", effectId: "seek-alliances", label: "寻求结盟", sourceZones: ["field", "base"],
    trigger: "CHARACTER_PLACED", optional: true, eventFilter: entered, ruleRefs: ["301.15", "301.38", "304.1"],
    contract: { cost: "discard-top-one", target: "own-deck-top", resolution: "discard-then-optional-recovery", duration: "instant" },
    condition: (s, a) => s.players[a].deck.length > 0,
    buildOperations: (_s, actor, sourceCardId) => [{ kind: "DISCARD_DECK_TOP", actor, sourceCardId, count: 1 }],
  },
  {
    cardNo: "SD06-017", effectId: "seek-alliances-return", label: "寻求结盟·回收", sourceZones: ["field", "base"],
    trigger: "CARDS_DISCARDED", optional: true, continuation: true, ruleRefs: ["301.38", "302.13", "304.1"],
    contract: { cost: "none", target: "one-cabal-in-retreat", resolution: "return-to-hand", duration: "instant" },
    eventFilter: (_s, _a, id, ctx) => {
      const e = eventOf(ctx, "CARDS_DISCARDED");
      return e?.sourceCardId === id && e.cardIds.length === 1;
    },
    targeting: (s, a, id) => ({ choices: cabal(s, a, id), min: 1, max: 1, prompt: "选择我方撤退区1张秘密内阁角色移回手牌" }),
    buildOperations: (_s, _a, _id, ids) => [{ kind: "RETURN_TO_HAND", cardIds: [ids[0]] }],
  },
  discardTop("SD06-018", "arcane-explosion", "奥术爆破",
    (s, a, id) => enemyBattle(s, a, id).filter(t => effectiveValueV2(s, t, "level") <= 3
      && !isCardEffectSuppressedV2(s, t) && [t, ...(s.effectCopies ?? []).filter(copy => copy.targetCardId === t).map(copy => copy.copiedFromCardId)]
        .some(role => /(?:^|,)(?:COUNTER·)?ACTI(?:,|$)/.test(s.cards[role]?.effectText ?? ""))),
    "选择敌方战区1张Lv3或以下且拥有起动效果的角色", retreat),
];

export function registerPowerEffectsV2() {
  for (const definition of definitions) registerEffectV2(definition);
}
