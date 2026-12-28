import type { EffectDefinitionV2 } from "../../effects/registry";
import type { GameStateV2, PlayerIndex } from "../../model";
import { fieldPlacement, ifSuccessful } from "../../effects/combinations";
import { costAndTarget, one } from "../../effects/conditionalTargets";
import { samePrintedNameV2 } from "../../effects/keywords";
import {
  battleRoles, canMoveByEffect, eventOf, fieldChoices, hasFeature, openFieldZones, opponentOf, parseFieldZone, zoneChoice,
} from "../../effects/selectors";
import { hasDoom } from "./names";
import { delta, enemyBattle, entry, field, mark, ready } from "./shared";
import { payToReturn } from "./secondHelpers";

const hostOnBattle = (s: GameStateV2, a: PlayerIndex, id: string) =>
  battleRoles(s, a).find(card => s.attachments[card]?.includes(id));

const removeClone = costAndTarget(
  (s, a, id) => canMoveByEffect(s, id) ? openFieldZones(s, a).map(zoneChoice) : [],
  (s, a) => s.players[a].retreat,
  "选择1个空战区解除结附", "选择1个空战区解除结附和撤退区1张角色裁剪",
  (_s, _a, id, zone, card) => ifSuccessful({ kind: "DETACH", cardId: id, destination: parseFieldZone(zone) },
    mark(id, "bot-clone"), ...(card ? [{ kind: "BANISH" as const, cardIds: [card], sourceCardId: id }] : [])));

export const bpSecondCombat: EffectDefinitionV2[] = [
  {
    cardNo: "BP02-080", effectId: "heir-to-death", label: "死亡继承者", sourceZones: field,
    trigger: "CHARACTER_PLACED", eventFilter: entry, optional: true, ruleRefs: ["301.15", "301.38", "304.1"],
    contract: { cost: "discard-top", target: "own-deck", resolution: "check-hela-after-discard", duration: "instant" },
    condition: (s, a) => s.players[a].deck.length > 0,
    buildOperations: (_s, a, id) => [{ kind: "DISCARD_DECK_TOP", actor: a, count: 1, sourceCardId: id }],
  },
  {
    cardNo: "BP02-080", effectId: "heir-place", label: "死亡继承者·放置", sourceZones: field,
    trigger: "CARDS_DISCARDED", continuation: true, ruleRefs: ["301.36", "301.37", "301.38", "304.1"],
    contract: { cost: "none", target: "different-name-asgard-in-retreat", resolution: "place-on-field", duration: "instant" },
    eventFilter: (_s, _a, id, c) => eventOf(c, "CARDS_DISCARDED")?.sourceCardId === id,
    condition: (s, a) => s.players[a].retreat.some(card => s.cards[card].name.includes("海拉")),
    ...fieldPlacement((s, a, id) => s.players[a].retreat.filter(card =>
      !samePrintedNameV2(s, id, card) && hasFeature(s, card, "阿斯加德")), undefined, "field"),
  },
  {
    cardNo: "BP02-081", effectId: "conversion-protocol", label: "转化协议·盖放", sourceZones: field,
    activation: "action", usage: "turn_once", ruleRefs: ["301.13", "301.28", "301.38", "304.2"],
    contract: { cost: "reveal-doom", target: "own-hand", resolution: "set-revealed-in-base", duration: "instant" },
    canActivate: (s, a, id) => ready(s, id, "conversion-protocol") && fieldChoices(s, a).includes("zone:base"),
    targeting: (s, a) => one(s.players[a].hand.filter(card => hasDoom(s.cards[card].name)), "展示手牌1张毁灭博士或毁灭机器人并盖放"),
    buildOperations: (_s, a, id, ids) => ifSuccessful({ kind: "REVEAL", cardIds: [ids[0]], sourceCardId: id },
      mark(id, "conversion-protocol"), { kind: "MOVE_TO_BASE", cardId: ids[0], face: "down", controller: a, sourceCardId: id }),
  },
  {
    cardNo: "BP02-081", effectId: "conversion-draw", label: "转化协议·抽卡", sourceZones: field,
    trigger: "CARDS_REVEALED", usage: "turn_once", ruleRefs: ["301.28", "304.1"],
    contract: { cost: "none", target: "self-player", resolution: "draw-if-fewer-at-reveal", duration: "instant" },
    eventFilter(s, a, _id, c) {
      const e = eventOf(c, "CARDS_REVEALED");
      if (!e || e.presentationOnly || !e.fromHandCardIds?.some(card => s.cards[card].owner === a)) return false;
      const enemy = opponentOf(a);
      return (e.handCounts?.[a] ?? s.players[a].hand.length) < (e.handCounts?.[enemy] ?? s.players[enemy].hand.length);
    },
    condition: (s, _a, id) => ready(s, id, "conversion-draw"),
    buildOperations: (_s, a, id) => [mark(id, "conversion-draw"), { kind: "DRAW", actor: a, count: 1, sourceCardId: id }],
  },
  {
    cardNo: "BP02-082", effectId: "hazareth-blast", label: "哈扎雷斯冲击", sourceZones: ["attachment"],
    trigger: "ATTACK_DECLARED", usage: "turn_once", optional: true, ruleRefs: ["301.23", "301.25", "301.38", "304.1"],
    contract: { cost: "discard-top", target: "defending-character", resolution: "move-to-enemy-rear", duration: "instant" },
    eventFilter(s, a, id, c) {
      const e = eventOf(c, "ATTACK_DECLARED");
      return e?.actor === a && e.attackerId === hostOnBattle(s, a, id)
        && e.target.kind === "character" && enemyBattle(s, a).includes(e.target.cardId);
    },
    condition: (s, a, id) => ready(s, id, "hazareth-blast") && s.players[a].deck.length > 0,
    buildOperations(s, a, id, _ids, c) {
      const target = eventOf(c, "ATTACK_DECLARED")?.target;
      return ifSuccessful({ kind: "DISCARD_DECK_TOP", actor: a, count: 1, sourceCardId: id }, mark(id, "hazareth-blast"),
        ...(target?.kind === "character" && !s.players[opponentOf(a)].field.rear.length && canMoveByEffect(s, target.cardId)
          ? [{ kind: "MOVE_FIELD" as const, cardId: target.cardId, destination: "rear" as const, sourceCardId: id }] : []));
    },
  },
  {
    cardNo: "BP02-083", effectId: "dimensional-clone", label: "维度克隆", sourceZones: ["attachment"],
    trigger: "CHARACTER_BATTLE_RESOLVED", usage: "turn_once", optional: true, ruleRefs: ["301.25", "301.38", "304.1"],
    contract: { cost: "prune-retreat", target: "winning-host", resolution: "extra-attack", duration: "turn" },
    eventFilter(s, a, id, c) {
      const host = hostOnBattle(s, a, id);
      return !!host && eventOf(c, "CHARACTER_BATTLE_RESOLVED")?.winnerCardId === host;
    },
    condition: (s, _a, id) => ready(s, id, "dimensional-clone"),
    targeting: (s, a) => one(s.players[a].retreat, "裁剪我方撤退区1张角色"),
    buildOperations(s, a, id, ids) {
      const host = hostOnBattle(s, a, id);
      return ifSuccessful({ kind: "BANISH", cardIds: [ids[0]], sourceCardId: id }, mark(id, "dimensional-clone"),
        ...(host ? [{ kind: "GRANT_EXTRA_ATTACK" as const, cardId: host }] : []));
    },
  },
  {
    cardNo: "BP02-085", effectId: "tempest-surge", label: "风暴涌动", sourceZones: ["retreat"],
    trigger: "CARDS_RETREATED", optional: true, ruleRefs: ["301.16", "301.38", "304.1"],
    contract: { cost: "retreat-set", target: "self-on-battle", resolution: "place-and-boost-power", duration: "turn" },
    eventFilter: (s, a, id, c) => {
      const e = eventOf(c, "CARDS_RETREATED");
      return s.activePlayer === a && e?.reason === "battle" && e.cardIds.includes(id)
        && !e.followedAttachmentCardIds?.includes(id);
    },
    ...payToReturn((s, a) => s.players[a].baseCovered, "RETREAT", "撤退我方基地1张盖卡",
      (s, id) => delta(s)(id, id, "power", 3000, "tempest")),
  },
  {
    cardNo: "BP02-086", effectId: "limit-break", label: "突破极限", sourceZones: ["base"],
    trigger: "TURN_STARTED", optional: true, ruleRefs: ["301.37", "304.1"],
    contract: { cost: "none", target: "own-mutant-in-retreat", resolution: "return-to-deck-top", duration: "instant" },
    eventFilter: (_s, a, _id, c) => eventOf(c, "TURN_STARTED")?.actor === a,
    targeting: (s, a) => one(s.players[a].retreat.filter(card => hasFeature(s, card, "变种人")), "选择撤退区1张变种人移回卡组顶"),
    buildOperations: (_s, _a, id, ids) => [{ kind: "MOVE_TO_DECK_TOP", cardId: ids[0], sourceCardId: id }],
  },
  {
    cardNo: "BP02-087", effectId: "photon-missiles", label: "光子导弹", sourceZones: ["field"],
    trigger: "ATTACK_DECLARED", usage: "turn_once", optional: true, ruleRefs: ["301.32", "301.38", "304.1", "305.2"],
    contract: { cost: "prune-retreat", target: "one-opposing-battle-character", resolution: "lose-block", duration: "turn" },
    eventFilter: (_s, a, id, c) => {
      const e = eventOf(c, "ATTACK_DECLARED");
      return e?.actor === a && e.attackerId === id;
    },
    ...costAndTarget((s, a) => s.players[a].retreat, enemyBattle, "裁剪我方撤退区1张角色",
      "选择我方撤退区1张角色和敌方战区1张角色", (_s, _a, id, cost, target) =>
        ifSuccessful({ kind: "BANISH", cardIds: [cost], sourceCardId: id }, mark(id, "photon-missiles"),
          ...(target ? [{ kind: "LOSE_KEYWORD" as const, cardId: target, keyword: "intercept" as const }] : []))),
    condition: (s, a, id) => ready(s, id, "photon-missiles") && !!s.players[a].retreat.length,
  },
  {
    cardNo: "BP02-090", effectId: "bot-clone", label: "机器人分身", sourceZones: ["attachment"],
    activation: "action", usage: "turn_once", ruleRefs: ["301.26", "301.38", "304.2"],
    contract: { cost: "detach-self", target: "own-battle-location", resolution: "prune-retreat", duration: "instant" },
    canActivate: (s, _a, id) => ready(s, id, "bot-clone"),
    ...removeClone,
    targeting: (s, a, id) => ({ ...removeClone.targeting(s, a, id), choiceKind: s.players[a].retreat.length ? "mixed" : "field_location" }),
  },
];
