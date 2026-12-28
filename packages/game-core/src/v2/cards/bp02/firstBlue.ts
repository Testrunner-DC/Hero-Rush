import { baseCardCount } from "../../effects/baseCards";
import type { GameStateV2, PlayerIndex } from "../../model";
import { controlledFaceUpCardsV2 } from "../../control";
import { fieldPlacement, ifSuccessful } from "../../effects/combinations";
import { one } from "../../effects/conditionalTargets";
import { conflictsWithUniqueV2 } from "../../effects/keywords";
import type { EffectContextV2, EffectDefinitionV2 } from "../../effects/registry";
import { canMoveByEffect, eventOf, faceUpRoles, hasFeature, openFieldZones } from "../../effects/selectors";
import { activation, description, level, timeline } from "./firstShared";
import { delta, enemyBattle, field, mark } from "./shared";

function canDeploy(s: GameStateV2, a: PlayerIndex, c: string) {
  return openFieldZones(s, a).length > 0 && !conflictsWithUniqueV2(s, a, c);
}
function fantastic(s: GameStateV2, a: PlayerIndex) {
  return s.players[a].hand.filter(c => level(s, c) === 4 && hasFeature(s, c, "神奇四侠"));
}
function revealed(ctx?: EffectContextV2) {
  return eventOf(ctx, "CARDS_REVEALED")?.cards[0]?.instanceId;
}
function fallen(s: GameStateV2, a: PlayerIndex, ctx?: EffectContextV2) {
  const e = eventOf(ctx, "CARDS_RETREATED");
  return e?.fromFieldCardIds?.filter(c => (e.previousControllers?.[c] ?? s.cards[c].owner) === a
    && hasFeature(s, c, "阿斯加德") && !e.followedAttachmentCardIds?.includes(c)
    && s.players[s.cards[c].owner].retreat.includes(c) && !conflictsWithUniqueV2(s, a, c)) ?? [];
}

export const firstBlue: EffectDefinitionV2[] = [
  {
    ...description("BP02-026", "revealed-strike", "展示·削弱", ["hand"], "none", "enemy-battle", "turn"),
    trigger: "CARDS_REVEALED",
    eventFilter: (_s, _a, id, c) => !!eventOf(c, "CARDS_REVEALED")?.fromHandCardIds?.includes(id),
    targeting: (s, a) => one(enemyBattle(s, a), "选择敌方战区1张角色战力-1000"),
    buildOperations: (s, _a, id, [target]) => [delta(s)(id, target, "power", -1000, "revealed")],
  },
  {
    ...description("BP02-026", "shared-loss", "共同削弱", ["field"], "both-lose-power", "enemy-battle", "turn"),
    ...activation("shared-loss"),
    targeting: (s, a) => one(enemyBattle(s, a), "此卡及敌方战区1张角色战力-1000"),
    buildOperations: (s, _a, id, [target]) => ifSuccessful(delta(s)(id, id, "power", -1000, "shared"),
      mark(id, "shared-loss"), delta(s)(id, target, "power", -1000, "shared"), delta(s)(id, id, "range", 1, "extend")),
  },
  {
    ...description("BP02-027", "four-base-reveal", "四级应对", ["field"], "reveal-lv4", "own-hand"),
    ...activation("four-base-reveal", "response"), condition: (s, a, id) => s.players[a].field.rear.includes(id),
    targeting: (s, a) => one(s.players[a].hand.filter(c => level(s, c) === 4 && (baseCardCount(s, a) !== 4 || canDeploy(s, a, c))), "展示1张Lv4手牌"),
    buildOperations: (_s, _a, id, [cost]) => ifSuccessful({ kind: "REVEAL", cardIds: [cost], sourceCardId: id }, mark(id, "four-base-reveal")),
  },
  {
    ...description("BP02-027", "four-base-place", "四级应对·进场", ["field"], "none", "revealed-character"),
    trigger: "CARDS_REVEALED", continuation: true,
    eventFilter: (_s, _a, id, c) => eventOf(c, "CARDS_REVEALED")?.sourceCardId === id,
    condition: (s, a, _id, c) => baseCardCount(s, a) === 4 && s.players[a].hand.includes(revealed(c)!),
    targeting: (s, a) => ({ choices: openFieldZones(s, a).map(zone => "zone:" + zone), min: 1, max: 1,
      prompt: "选择空战区放置已展示的角色", choiceKind: "field_location" }),
    buildOperations(s, a, id, ids, ctx) {
      const card = revealed(ctx);
      return card ? fieldPlacement(() => [card]).buildOperations(s, a, id, ids) : [];
    },
  },
  {
    ...description("BP02-029", "fantastic-return", "神奇四侠·回收", ["base"], "return-fantastic-card", "own-battle"),
    ...activation("fantastic-return"),
    targeting: (s, a) => one(controlledFaceUpCardsV2(s, a).filter(c => hasFeature(s, c, "神奇四侠")
      && Object.values(s.players[a].field).some(cards => cards.some(host => host === c || s.attachments[host]?.includes(c)))),
      "将我方战区1张【神奇四侠】卡牌移回手牌"),
    buildOperations: (_s, _a, id, [cost]) => ifSuccessful({ kind: "MOVE_TO_HAND", cardIds: [cost], sourceCardId: id }, mark(id, "fantastic-return")),
  },
  {
    ...description("BP02-029", "fantastic-redeploy", "神奇四侠·再部署", ["base"], "none", "own-hand-lv4-fantastic"),
    trigger: "CARDS_RETURNED_TO_HAND", optional: true, continuation: true,
    eventFilter: (_s, _a, id, c) => eventOf(c, "CARDS_RETURNED_TO_HAND")?.sourceCardId === id,
    ...fieldPlacement(fantastic, undefined, "field"),
  },
  {
    ...description("BP02-030", "fantastic-reveal", "展示手牌", field, "reveal-card", "own-hand"),
    ...activation("fantastic-reveal", "response"),
    targeting: (s, a) => one(s.players[a].hand, "展示1张手牌"),
    buildOperations: (_s, _a, id, [cost]) => ifSuccessful({ kind: "REVEAL", cardIds: [cost], sourceCardId: id }, mark(id, "fantastic-reveal")),
  },
  {
    ...description("BP02-030", "fantastic-attach", "神奇四侠·结附", field, "attach-self", "another-own-character"),
    trigger: "CARDS_REVEALED", continuation: true,
    eventFilter(s, _a, id, c) {
      const e = eventOf(c, "CARDS_REVEALED");
      return e?.sourceCardId === id && e.cards.some(card => hasFeature(s, card.instanceId, "神奇四侠"));
    },
    condition: (s, _a, id) => canMoveByEffect(s, id),
    targeting: (s, a, id) => one(faceUpRoles(s, a).filter(c => c !== id), "选择我方场上另1张角色结附"),
    buildOperations: (_s, _a, id, [hostCardId]) => [{ kind: "ATTACH", cardId: id, hostCardId, sourceCardId: id }],
  },
  {
    ...description("BP02-031", "asgard-fallen", "阿斯加德·英灵", ["field"], "none", "fallen-asgard"),
    trigger: "CARDS_RETREATED", optional: true,
    eventFilter: (s, a, _id, ctx) => fallen(s, a, ctx).length > 0,
    condition: (s, _a, id) => !s.attachments[id]?.length,
    targeting: (s, a, _id, ctx) => one(fallen(s, a, ctx), "选择刚从场上进入撤退区的【阿斯加德】角色结附"),
    buildOperations: (_s, _a, id, [cardId]) => [{ kind: "ATTACH", cardId, hostCardId: id, sourceCardId: id }],
  },
  {
    ...description("BP02-031", "asgard-assault", "阿斯加德·追击", ["field"], "prune-attachment", "self", "turn"),
    trigger: "BREACH_HIT", optional: true, eventFilter: timeline,
    targeting: (s, _a, id) => one(s.attachments[id] ?? [], "裁剪此卡的1张结附卡，获得1次攻击机会"),
    buildOperations: (_s, _a, id, [card]) => ifSuccessful({ kind: "BANISH", cardIds: [card], sourceCardId: id }, { kind: "GRANT_EXTRA_ATTACK", cardId: id }),
  },
];
