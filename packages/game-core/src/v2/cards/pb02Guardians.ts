import type { EffectDefinitionV2, EffectContextV2 } from "../effects/registry";
import type { GameStateV2, PlayerIndex } from "../model";
import { battleRoles, combatLosses, canMoveByEffect, eventOf, hasFeature, openFieldZones, opponentOf, parseFieldZone, zoneChoice } from "../effects/selectors";
import { effectiveValueV2 } from "../effects/effectiveValues";
import { fieldPlacement, ifSuccessful, pairedTargets } from "../effects/combinations";
import { costAndTarget, one } from "../effects/conditionalTargets";
import { conflictsWithUniqueV2, samePrintedNameV2 } from "../effects/keywords";
import { field, ready, mark, entry, enemyBattle, delta } from "./bp02/shared";
import { description, activation, level } from "./bp02/firstShared";

const guardian = (s: GameStateV2, id: string) => hasFeature(s, id, "银河护卫队");
const rescue = fieldPlacement((_s, _a, id) => [id], undefined, "field");
function fallen(s: GameStateV2, a: PlayerIndex, context?: EffectContextV2) {
  const e = eventOf(context, "CARDS_RETREATED");
  return combatLosses(s, a, context).filter(c => e?.fromFieldZones?.[c]
    && s.players[s.cards[c].owner].retreat.includes(c) && guardian(s, c));
}
const returns = (s: GameStateV2, a: PlayerIndex, id: string) =>
  s.players[a].retreat.filter(c => guardian(s, c) && !samePrintedNameV2(s, c, id));

export const guardians: EffectDefinitionV2[] = [
  {
    ...description("PB02-001", "root-link", "扎根复苏", field, "none", "retired-guardian"),
    ...activation("root-link", "response"),
    targeting: (s, a) => one(s.players[a].retreat.filter(c => guardian(s, c) && !conflictsWithUniqueV2(s, a, c)), "选择撤退区1张银河护卫队角色结附"),
    buildOperations: (_s, _a, id, [cardId]) => ifSuccessful(
      { kind: "ATTACH", hostCardId: id, cardId, sourceCardId: id }, mark(id, "root-link")),
  },
  {
    ...description("PB02-001", "root-release", "扎根复苏·解除", field, "discard", "hand"),
    trigger: "CARD_ATTACHED", usage: "turn_once", optional: true,
    eventFilter: (_s, _a, id, c) => {
      // English print checks "would have ... attached" before the incoming card.
      const event = eventOf(c, "CARD_ATTACHED");
      return event?.hostCardId === id && (event.previousAttachmentCount ?? 0) >= 2;
    },
    condition: (s, _a, id) => ready(s, id, "root-release"),
    targeting: (s, a) => one(s.players[a].hand, "舍弃1张手牌，可解除1张结附卡到战区"),
    buildOperations: (_s, _a, id, cardIds) => ifSuccessful({ kind: "DISCARD", cardIds: [...cardIds], sourceCardId: id }, mark(id, "root-release")),
  },
  {
    ...description("PB02-001", "root-detach", "扎根复苏·战区", field, "none", "attachment-and-zone"),
    trigger: "CARDS_DISCARDED", continuation: true, optional: true,
    eventFilter: (_s, _a, id, c) => eventOf(c, "CARDS_DISCARDED")?.sourceCardId === id,
    ...pairedTargets((s, a, id) => [(s.attachments[id] ?? []).filter(c => canMoveByEffect(s, c)), openFieldZones(s, a).map(zoneChoice)],
      "选择结附卡与空战区", (_s, _a, _id, cardId, zone) => [{ kind: "DETACH", cardId, destination: parseFieldZone(zone) }]),
  },
  {
    ...description("PB02-002", "sweet-capture", "甜美温柔", ["field"], "none", "enemy-lv3-or-less"),
    trigger: "CHARACTER_PLACED", optional: true, eventFilter: entry,
    condition: (s, a) => s.players[a].timeline.length < s.players[opponentOf(a)].timeline.length,
    targeting: (s, a) => one(enemyBattle(s, a).filter(c => level(s, c) <= 3 && canMoveByEffect(s, c) && !conflictsWithUniqueV2(s, a, c)), "选择敌方战区等级3以下或等于3的角色"),
    buildOperations: (_s, _a, id, [cardId]) => [{ kind: "ATTACH", cardId, hostCardId: id, sourceCardId: id }],
  },
  {
    ...description("PB02-003", "ace-rescue", "王牌救援", ["hand"], "none", "open-field-and-fallen-guardian"),
    trigger: "CARDS_RETREATED", optional: true, ...rescue,
    eventFilter: (s, a, _id, c) => fallen(s, a, c).length > 0,
    condition: (s, a, _id, c) => fallen(s, a, c).length > 0,
    targeting(s, a, id, c) {
      const options = rescue.targeting(s, a, id);
      const cards = fallen(s, a, c);
      if (cards.length <= 1 || !options.choices.length) return options;
      return { choices: [...cards, ...options.choices], min: 2, max: 2, prompt: "选择被救援角色及米兰号位置", choiceKind: "mixed" };
    },
    validateTargets(s, a, id, ids, c) {
      const cards = fallen(s, a, c);
      if (cards.length > 1 && ids.filter(i => cards.includes(i)).length !== 1) return "请选择1张被救援角色";
      return rescue.validateTargets(s, a, id, ids.filter(i => !cards.includes(i)));
    },
    buildOperations(s, a, id, ids, c) {
      const cards = fallen(s, a, c);
      const cardId = cards.length === 1 ? cards[0] : ids.find(i => cards.includes(i));
      const [place] = rescue.buildOperations(s, a, id, ids.filter(i => !cards.includes(i)));
      return place && cardId ? ifSuccessful(place, { kind: "ATTACH", cardId, hostCardId: id, sourceCardId: id }) : [];
    },
  },
  {
    ...description("PB02-004", "count-me-in", "算我一个", ["hand"], "none", "empty-battle"),
    activation: "action", ...fieldPlacement((_s, _a, id) => [id]),
    condition: (s, a) => battleRoles(s, a).reduce((total, id) => total + effectiveValueV2(s, id, "power"), 0) === 6500,
  },
  {
    ...description("PB02-006", "galaxy-scout", "银河侦察", ["base"], "none", "deck-top"),
    ...activation("galaxy-scout"), condition: (s, a) => !!s.players[a].deck.length,
    buildOperations(s, a, id) {
      const top = s.players[a].deck[0];
      const take = guardian(s, top) && level(s, top) === 2;
      return ifSuccessful({ kind: "REVEAL", cardIds: [top], sourceCardId: id },
        { kind: take ? "MOVE_TO_HAND" : "DISCARD", cardIds: [top], sourceCardId: id }, mark(id, "galaxy-scout"));
    },
  },
  {
    ...description("PB02-008", "lifelong-friend", "生死之交", field, "discard-three", "deck"),
    trigger: "CHARACTER_PLACED", optional: true, eventFilter: entry,
    condition: (s, a) => s.players[a].deck.length > 0,
    buildOperations: (_s, actor, sourceCardId) => [{ kind: "DISCARD_DECK_TOP", actor, count: 3, sourceCardId }],
  },
  {
    ...description("PB02-008", "friend-return", "生死之交·回手", field, "none", "different-retired-guardian"),
    trigger: "CARDS_DISCARDED", continuation: true,
    eventFilter: (_s, _a, id, c) => {
      const e = eventOf(c, "CARDS_DISCARDED");
      return e?.sourceCardId === id && e.cardIds.length === 3;
    },
    targeting: (s, a, id) => one(returns(s, a, id), "选择撤退区1张异名银河护卫队角色回手"),
    buildOperations: (_s, _a, id, cardIds) => [{ kind: "MOVE_TO_HAND", cardIds: [...cardIds], sourceCardId: id }],
  },
  {
    ...description("PB02-009", "soul-ambush", "碎魂突袭", ["field"], "prune-enemy", "enemy-battle", "turn"),
    trigger: "CHARACTER_PLACED", optional: true, eventFilter: entry,
    ...costAndTarget((s, a) => s.players[opponentOf(a)].retreat, enemyBattle, "裁剪敌方撤退区1张角色", "选择敌方撤退区及战区各1张角色",
      (s, _a, id, cost, target) => ifSuccessful({ kind: "BANISH", cardIds: [cost], sourceCardId: id },
        ...(target ? [delta(s)(id, target, "power", -s.cards[cost].power, "soul")] : []))),
  },
];
