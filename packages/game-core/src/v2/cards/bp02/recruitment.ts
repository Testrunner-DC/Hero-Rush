import type { EffectDefinitionV2 } from "../../effects/registry";
import { fieldPlacement, ifSuccessful, pairedTargets } from "../../effects/combinations";
import { one } from "../../effects/conditionalTargets";
import { conflictsWithUniqueV2, samePrintedNameV2 } from "../../effects/keywords";
import { eventOf, faceUpRoles, opponentOf } from "../../effects/selectors";
import { effectiveValueV2 as value } from "../../effects/effectiveValues";
import { hasDoom, isBotOrBuster, isDoctorDoom, isDoombot } from "./names";
import { entry, field, mark, ready } from "./shared";
import type { GameStateV2, PlayerIndex } from "../../model";

const freeSlots = (s: GameStateV2, a: PlayerIndex) =>
  6 - s.players[a].baseCards.length - s.players[a].baseCovered.length;

export const bp02Recruitment: EffectDefinitionV2[] = [
  {
    cardNo: "BP02-032", effectId: "sovereign-attach", label: "斗界君主", sourceZones: field,
    activation: "response", usage: "turn_once", ruleRefs: ["301.25", "301.36", "301.38", "304.2"],
    contract: { cost: "attach-hand-doombot", target: "own-doctor-doom", resolution: "attach-then-draw-one", duration: "instant" },
    canActivate: (s, _a, id) => ready(s, id, "sovereign-attach"),
    ...pairedTargets((s, a) => [
      s.players[a].hand.filter(c => isDoombot(s.cards[c].name) && !conflictsWithUniqueV2(s, a, c)),
      faceUpRoles(s, a).filter(c => isDoctorDoom(s.cards[c].name)),
    ], "选择手牌1张毁灭机器人及我方场上1张毁灭博士",
    (_s, a, id, cardId, hostCardId) => ifSuccessful({ kind: "ATTACH", cardId, hostCardId, sourceCardId: id },
      mark(id, "sovereign-attach"), { kind: "DRAW", actor: a, count: 1 })),
  },
  {
    cardNo: "BP02-075", effectId: "conqueror-arrival", label: "征服者", sourceZones: ["hand"],
    activation: "action", ruleRefs: ["301.12", "304.2", "305.6"],
    contract: { cost: "none", target: "own-field-location", resolution: "place-self-from-hand", duration: "instant" },
    ...fieldPlacement((s, a, id) => s.players[a].void.length >= 5 ? [id] : [], undefined, "field"),
  },
  {
    cardNo: "BP02-091", effectId: "mystic-absorption", label: "秘术吸收", sourceZones: ["field"],
    trigger: "CHARACTER_PLACED", eventFilter: entry, optional: true, ruleRefs: ["301.2", "301.13", "301.36", "304.1"],
    contract: { cost: "none", target: "three-retreat-doombot-or-buster", resolution: "set-in-base", duration: "instant" },
    condition: (s, a) => freeSlots(s, a) > 0,
    targeting(s, a) {
      const choices = s.players[a].retreat.filter(c => isBotOrBuster(s.cards[c].name));
      // A fixed quantity is compulsory once accepted, up to what can actually be done.
      const count = Math.min(3, freeSlots(s, a), choices.length);
      return { choices, min: Math.max(1, count), max: Math.max(1, count), prompt: "选择撤退区的毁灭机器人或反浩克装甲盖放进基地" };
    },
    buildOperations: (_s, a, id, ids) => ids.map((cardId, i) => ({
      kind: "MOVE_TO_BASE", cardId, controller: a, face: "down", sourceCardId: id, requiresPreviousSuccess: i > 0,
    })),
  },
  {
    cardNo: "BP02-092", effectId: "clone-transfer", label: "克隆转移", sourceZones: ["hand"],
    activation: "action", ruleRefs: ["301.15", "301.38", "304.2"],
    contract: { cost: "discard-self", target: "this-card", resolution: "discard-then-offer-recovery", duration: "instant" },
    buildOperations: (_s, _a, id) => [{ kind: "DISCARD", cardIds: [id], sourceCardId: id }],
  },
  {
    cardNo: "BP02-092", effectId: "clone-transfer-return", label: "克隆转移·回手", sourceZones: ["retreat"],
    trigger: "CARDS_DISCARDED", optional: true, continuation: true, ruleRefs: ["301.36", "301.38", "304.2"],
    contract: { cost: "none", target: "different-name-doom-in-retreat", resolution: "return-to-hand", duration: "instant" },
    eventFilter: (_s, _a, id, ctx) => {
      const e = eventOf(ctx, "CARDS_DISCARDED");
      return e?.sourceCardId === id && e.cardIds.includes(id);
    },
    targeting: (s, a, id) => one(s.players[a].retreat.filter(c =>
      !samePrintedNameV2(s, c, id) && hasDoom(s.cards[c].name)), "选择撤退区1张不同名的毁灭博士或毁灭机器人"),
    buildOperations: (_s, _a, _id, ids) => [{ kind: "RETURN_TO_HAND", cardIds: [ids[0]] }],
  },
  {
    cardNo: "BP02-094", effectId: "mutant-recruit", label: "招募变种人", sourceZones: ["base"],
    trigger: "CHARACTER_SUMMONED", ruleRefs: ["301.3", "301.4", "301.14", "301.19", "301.38", "304.1"],
    contract: { cost: "none", target: "opposing-retreat-lv3", resolution: "place-in-own-base-then-cover-self", duration: "instant" },
    eventFilter: (_s, a, id, ctx) => {
      const e = eventOf(ctx, "CHARACTER_SUMMONED");
      return e?.actor === a && e.cardId === id && e.destination === "base";
    },
    condition: (s, a) => freeSlots(s, a) > 0,
    targeting: (s, a) => one(s.players[opponentOf(a)].retreat.filter(c =>
      value(s, c, "level") === 3 && !conflictsWithUniqueV2(s, a, c)), "选择敌方撤退区1张Lv3角色放置进我方基地"),
    buildOperations: (_s, a, id, ids) => ifSuccessful({
      kind: "MOVE_TO_BASE", cardId: ids[0], controller: a, face: "up", sourceCardId: id,
    }, { kind: "COVER", cardId: id }),
  },
];
