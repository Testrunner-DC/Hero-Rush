import type { EffectDefinitionV2 } from "../../effects/registry";
import type { AtomicOperationV2, GameStateV2, PlayerIndex } from "../../model";
import { controlledFaceUpCardsV2 } from "../../control";
import { eventPlacement, coverDeckTop, discardTop, fieldPlacement, ifSuccessful } from "../../effects/combinations";
import { followUp, one } from "../../effects/conditionalTargets";
import { conflictsWithUniqueV2, samePrintedNameV2 } from "../../effects/keywords";
import { battleRoles, combatLosses, canMoveByEffect, eventOf, hasFeature, openFieldZones, opponentOf, ownPrunedCharacters } from "../../effects/selectors";
import { effectiveValueV2 as value } from "../../effects/effectiveValues";
import { isBotOrBuster, isDoctorDoom, isDoombot } from "./names";
import { enemyBattle, entry, field, mark, ready } from "./shared";

const battleLevels = (s: GameStateV2, a: PlayerIndex) =>
  battleRoles(s, a).reduce((total, card) => total + value(s, card, "level"), 0);
const legionMember = (s: GameStateV2, card: string) =>
  hasFeature(s, card, "黑暗教团") || hasFeature(s, card, "秘密内阁");
const recruit = fieldPlacement((s, a) => s.players[a].retreat.filter(card => isBotOrBuster(s.cards[card].name)));
const onFieldCard: EffectDefinitionV2["sourceZones"] = ["field", "base", "attachment"];

// Re-evaluate vacancies and uniqueness after every placement. The public event
// carries the count for this activation only, including across a pending decision.
const recruitNext: EffectDefinitionV2["buildOperations"] = (s, a, id, ids, c) => {
  const [op] = recruit.buildOperations(s, a, id, ids);
  const count = eventOf(c, "CARD_PLACED_FIELD_BY_EFFECT")?.contextValue ?? 0;
  return op?.kind === "PLACE_FIELD" && count < 3 ? [{ ...op, sourceCardId: id, contextValue: count + 1 }] : [];
};

export const bpSecondLegion: EffectDefinitionV2[] = [
  {
    cardNo: "BP02-071", effectId: "genius-burden", label: "天才重负", sourceZones: ["field"],
    activation: "response", usage: "turn_once", ruleRefs: ["301.25", "301.38", "304.2"],
    contract: { cost: "attach-hand-bot-or-buster", target: "self", resolution: "check-buster-after-attachment", duration: "instant" },
    canActivate: (s, _a, id) => ready(s, id, "genius-burden"),
    targeting: (s, a) => one(s.players[a].hand.filter(card =>
      isBotOrBuster(s.cards[card].name) && !conflictsWithUniqueV2(s, a, card)), "选择手牌1张毁灭机器人或反浩克装甲结附"),
    buildOperations: (_s, _a, id, ids) => ifSuccessful({ kind: "ATTACH", cardId: ids[0], hostCardId: id, sourceCardId: id },
      mark(id, "genius-burden")),
  },
  {
    cardNo: "BP02-071", effectId: "genius-discard", label: "天才重负·舍弃", sourceZones: ["field"],
    trigger: "CARD_ATTACHED", continuation: true, mandatoryHandCheck: true, ruleRefs: ["301.25", "301.38", "304.1", "304.2"],
    contract: { cost: "none", target: "own-hand", resolution: "discard-one", duration: "instant" },
    eventFilter: (_s, _a, id, c) => {
      const e = eventOf(c, "CARD_ATTACHED");
      return e?.sourceCardId === id && e.hostCardId === id;
    },
    condition: (s, a) => controlledFaceUpCardsV2(s, a).some(card => s.cards[card].name.includes("反浩克装甲")),
    targeting: followUp((s, a) => s.players[a].hand, "舍弃1张手牌"),
    buildOperations: (_s, _a, id, ids) => ids.length ? [{ kind: "DISCARD", cardIds: [ids[0]], sourceCardId: id }] : [],
  },
  {
    cardNo: "BP02-072", effectId: "hidden-strategist", label: "幕后谋士", sourceZones: ["base"],
    activation: "action", usage: "turn_once", ruleRefs: ["301.15", "301.38", "304.2"],
    contract: { cost: "discard-mutant", target: "own-hand", resolution: "compare-battle-levels", duration: "instant" },
    canActivate: (s, _a, id) => ready(s, id, "hidden-strategist"),
    targeting: (s, a) => one(s.players[a].hand.filter(card => hasFeature(s, card, "变种人")), "舍弃手牌中1张变种人"),
    buildOperations: (_s, _a, id, ids) => ifSuccessful({ kind: "DISCARD", cardIds: [ids[0]], sourceCardId: id },
      mark(id, "hidden-strategist")),
  },
  {
    cardNo: "BP02-072", effectId: "strategist-place", label: "幕后谋士·放置", sourceZones: ["base"],
    trigger: "CARDS_DISCARDED", continuation: true, optional: true, ruleRefs: ["301.38", "304.2"],
    contract: { cost: "none", target: "discarded-mutant", resolution: "place-on-battle", duration: "instant" },
    eventFilter: (_s, _a, id, c) => eventOf(c, "CARDS_DISCARDED")?.sourceCardId === id,
    condition: (s, a) => battleLevels(s, a) < battleLevels(s, opponentOf(a)),
    ...eventPlacement((s, a, _id, c) => (eventOf(c, "CARDS_DISCARDED")?.cardIds ?? [])
      .filter(card => s.players[a].retreat.includes(card) && hasFeature(s, card, "变种人"))),
  },
  {
    cardNo: "BP02-073", effectId: "binary-form", label: "双星形态", sourceZones: ["hand"],
    trigger: "CARDS_RETREATED", optional: true, ruleRefs: ["301.16", "301.36", "301.38", "304.1"],
    contract: { cost: "discard-self", target: "this-card", resolution: "enable-marvel-return", duration: "instant" },
    eventFilter(s, a, _id, c) {
      const zones = eventOf(c, "CARDS_RETREATED")?.fromFieldZones;
      return combatLosses(s, a, c).some(card => !!zones?.[card] && s.cards[card].name.includes("惊奇队长"));
    },
    buildOperations: (_s, _a, id) => [{ kind: "DISCARD", cardIds: [id], sourceCardId: id }],
  },
  {
    cardNo: "BP02-073", effectId: "binary-place", label: "双星形态·放置", sourceZones: ["retreat"],
    trigger: "CARDS_DISCARDED", continuation: true, ruleRefs: ["301.36", "301.38", "304.1"],
    contract: { cost: "none", target: "captain-marvel-in-retreat", resolution: "place-on-battle", duration: "instant" },
    eventFilter: (_s, _a, id, c) => {
      const e = eventOf(c, "CARDS_DISCARDED");
      return e?.sourceCardId === id && e.cardIds.includes(id);
    },
    ...fieldPlacement((s, a) => s.players[a].retreat.filter(card => s.cards[card].name.includes("惊奇队长"))),
  },
  {
    cardNo: "BP02-074", effectId: "legion-commander", label: "军团指挥官·增援", sourceZones: ["hand"],
    trigger: "CHARACTER_PLACED", optional: true, ruleRefs: ["301.37", "301.38", "304.1"],
    contract: { cost: "place-self", target: "own-field-location", resolution: "draw-one", duration: "instant" },
    eventFilter: (s, a, _id, c) => {
      const e = eventOf(c, "CHARACTER_PLACED");
      return e?.actor === a && legionMember(s, e.cardId);
    },
    ...fieldPlacement((_s, _a, id) => [id], (_s, a, id) => ({ kind: "DRAW", count: 1, actor: a, sourceCardId: id }), "field"),
  },
  {
    cardNo: "BP02-074", effectId: "legion-recall", label: "军团指挥官·召回", sourceZones: field,
    trigger: "CARDS_BANISHED", optional: true, usage: "turn_once", ruleRefs: ["301.37", "301.47", "304.1"],
    contract: { cost: "none", target: "newly-pruned-legion-member", resolution: "place-on-battle", duration: "instant" },
    condition: (s, _a, id) => ready(s, id, "legion-recall"),
    ...eventPlacement((s, a, _id, c) => ownPrunedCharacters(s, a, c).filter(card => legionMember(s, card)),
      "battle", (_s, _a, id) => [mark(id, "legion-recall")]),
  },
  {
    cardNo: "BP02-076", effectId: "rend-the-mind", label: "心灵撕裂·替换", sourceZones: ["hand"],
    activation: "action", ruleRefs: ["301.18", "301.25", "301.36", "304.2"],
    contract: { cost: "none", target: "different-name-bot-or-buster-on-field", resolution: "swap-hand-and-field", duration: "instant" },
    targeting: (s, a, id) => one(controlledFaceUpCardsV2(s, a).filter(card =>
      !samePrintedNameV2(s, id, card) && isBotOrBuster(s.cards[card].name) && canMoveByEffect(s, card)),
      "选择我方场上1张不同名的毁灭机器人或反浩克装甲"),
    buildOperations: (_s, _a, id, ids) => [{ kind: "SWAP_POSITIONS", cardIds: [id, ids[0]], sourceCardId: id }],
  },
  discardTop("BP02-076", "rend-retreat", "心灵撕裂·撤退",
    (s, a) => enemyBattle(s, a).filter(card => value(s, card, "level") <= 3), "撤退敌方战区1张Lv3或以下角色",
    (_s, _a, id, target) => ({ kind: "RETREAT", cardIds: [target], sourceCardId: id }), "field"),
  {
    cardNo: "BP02-077", effectId: "wreckage-barrier", label: "残骸屏障·增援", sourceZones: onFieldCard,
    trigger: "CHARACTER_PLACED", additionalTriggers: ["CARD_ATTACHED"], optional: true,
    ruleRefs: ["301.2", "301.25", "301.34", "304.1"],
    eventFilter: (s, a, id, c) => {
      // 此卡进场 includes a new attachment, not rebinding a card already in play.
      const attached = eventOf(c, "CARD_ATTACHED");
      return attached ? attached.enteredFor === a && attached.cardId === id : entry(s, a, id, c);
    },
    contract: { cost: "none", target: "retreat-bot-or-buster", resolution: "place-up-to-three", duration: "instant" },
    condition: (s, a) => s.activePlayer !== a,
    ...recruit, buildOperations: recruitNext,
  },
  {
    cardNo: "BP02-077", effectId: "wreckage-next", label: "残骸屏障·追加增援", sourceZones: onFieldCard,
    trigger: "CARD_PLACED_FIELD_BY_EFFECT", continuation: true, optional: true, ruleRefs: ["301.2", "301.34", "304.1"],
    contract: { cost: "none", target: "remaining-retreat-bot-or-buster", resolution: "continue-up-to-three", duration: "instant" },
    eventFilter: (_s, a, id, c) => {
      const e = eventOf(c, "CARD_PLACED_FIELD_BY_EFFECT");
      return e?.sourceCardId === id && e.actor === a && e.fromZone === "retreat"
        && (e.contextValue === 1 || e.contextValue === 2);
    },
    ...recruit, buildOperations: recruitNext,
  },
  {
    cardNo: "BP02-077", effectId: "wreckage-recycle", label: "残骸屏障·回收", sourceZones: onFieldCard,
    trigger: "END_TRIGGERS_PROCESSED", ruleRefs: ["301.36", "301.38", "301.46", "304.1"],
    contract: { cost: "prune-all-non-doctor-doom", target: "own-battle", resolution: "bottom-all-void-bots", duration: "instant" },
    buildOperations(s, a, id) {
      const cardIds = battleRoles(s, a).filter(card => !isDoctorDoom(s.cards[card].name));
      if (!cardIds.length) return [];
      const inVoid = [...s.players[a].void, ...cardIds.filter(card => s.cards[card].owner === a)];
      const bottom = inVoid.filter(card => isDoombot(s.cards[card].name))
        .map((cardId): AtomicOperationV2 => ({ kind: "MOVE_TO_DECK_BOTTOM", cardId }));
      return ifSuccessful({ kind: "BANISH", cardIds, sourceCardId: id }, ...bottom);
    },
  },
  {
    cardNo: "BP02-078", effectId: "psychic-riposte", label: "心灵反制", sourceZones: field,
    trigger: "END_TRIGGERS_PROCESSED", ruleRefs: ["301.13", "301.20", "304.1"],
    contract: { cost: "none", target: "own-deck-top", resolution: "set-in-base", duration: "instant" },
    eventFilter: (_s, a, _id, c) => eventOf(c, "END_TRIGGERS_PROCESSED")?.actor === a,
    condition: (s, a) => openFieldZones(s, a).length > 0 && openFieldZones(s, opponentOf(a)).length > 0,
    buildOperations: (s, a, id) => coverDeckTop(s, a, 1, { sourceCardId: id }),
  },
];
