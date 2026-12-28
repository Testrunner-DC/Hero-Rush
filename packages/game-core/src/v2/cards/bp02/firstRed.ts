import { occupiedBaseSlots } from "../../effects/baseCards";
import type { AtomicOperationV2, GameStateV2, PlayerIndex } from "../../model";
import { controlledAttachmentsV2 } from "../../control";
import { movedBattleBasePlayer } from "../../battleBaseRules";
import { addModifierV2, settleValueTransitionV2 } from "../../effects/valueLifecycle";
import { ifSuccessful, pairedTargets, placeOnField } from "../../effects/combinations";
import { costAndTarget, followUp, one } from "../../effects/conditionalTargets";
import { effectiveValueV2 as value } from "../../effects/effectiveValues";
import { conflictsWithUniqueV2, hasKeywordV2, samePrintedNameV2 } from "../../effects/keywords";
import { getEffectForCardInstanceV2, implementedEffectIdsForCardInstanceV2, type EffectDefinitionV2 } from "../../effects/registry";
import { battleBaseDestinations, battleRoles, canMoveByEffect, eventOf, faceUpRoles, fieldChoices, fieldZoneOf, hasFeature, openFieldZones, opponentOf, parseZone } from "../../effects/selectors";
import { activation, description, level, twice, wings } from "./firstShared";
import { delta, enemyBattle, field, mark, ready } from "./shared";

const win: EffectDefinitionV2["eventFilter"] = (_s, _a, id, c) => eventOf(c, "CHARACTER_BATTLE_RESOLVED")?.winnerCardId === id;
const support = twice("wing-support");
const recycle = twice("machine-recycle");

function mutantHand(s: GameStateV2, a: PlayerIndex, id: string) {
  return s.players[a].hand.filter(c => !samePrintedNameV2(s, c, id) && hasFeature(s, c, "变种人"));
}

export const firstRed: EffectDefinitionV2[] = [
  {
    ...description("BP02-001", "storm-purge", "战力降低·风暴裁剪", ["field"], "none", "weakened-enemy", "turn"),
    trigger: "CARD_VALUE_CHANGED", usage: "turn_once",
    eventFilter(s, a, _id, c) {
      const e = eventOf(c, "CARD_VALUE_CHANGED");
      return e?.valueType === "power" && e.delta < 0 && faceUpRoles(s, opponentOf(a)).includes(e.targetCardId);
    },
    condition: (s, _a, id) => ready(s, id, "storm-purge"),
    buildOperations(s, a, id, _ids, ctx) {
      const target = eventOf(ctx, "CARD_VALUE_CHANGED")?.targetCardId;
      const increase = delta(s)(id, id, "power", 1000, "storm");
      const after = increase.kind === "ADD_MODIFIER" ? addModifierV2(s, increase.modifier) : s;
      const prune = target && faceUpRoles(after, opponentOf(a)).includes(target) && value(after, target, "power") < value(after, id, "power");
      return ifSuccessful(increase, mark(id, "storm-purge"),
        ...(prune ? [{ kind: "BANISH" as const, cardIds: [target], sourceCardId: id }] : []));
    },
  },
  {
    ...description("BP02-002", "asgard-legacy", "阿斯加德传承", field, "none", "different-asgard-in-retreat", "turn"),
    ...activation("asgard-legacy"),
    targeting: (s, a, id) => one(s.players[a].retreat.filter(c => hasFeature(s, c, "阿斯加德") && !samePrintedNameV2(s, id, c)), "选择我方撤退区1张异名【阿斯加德】角色获得其效果"),
    buildOperations: (s, _a, id, [copy]) => ifSuccessful({ kind: "GRANT_COPIED_EFFECTS", grant: {
      id: "asgard:" + id + ":" + s.effects.resolvedEffectIds.length, sourceCardId: id, targetCardId: id, copiedFromCardId: copy,
      copiedCardNo: s.cards[copy].cardNo, duration: "turn",
    } }, mark(id, "asgard-legacy")),
  },
  {
    ...description("BP02-003", "thunderbolts-command", "雷霆特攻队·追加起动", field, "none", "different-thunderbolt-with-action", "turn"),
    ...activation("thunderbolts-command"),
    targeting: (s, a, id) => one(faceUpRoles(s, a).filter(c => hasFeature(s, c, "雷霆特攻队") && !samePrintedNameV2(s, id, c)
      && implementedEffectIdsForCardInstanceV2(s, c).some(key => getEffectForCardInstanceV2(s, c, key)?.activation === "action")),
    "选择我方场上1张异名【雷霆特攻队】角色增加起动次数"),
    buildOperations: (_s, _a, id, [cardId]) => ifSuccessful({ kind: "GRANT_ACTIVATION", cardId }, mark(id, "thunderbolts-command")),
  },
  {
    ...description("BP02-004", "mutant-rescue", "变种人·应对增援", ["hand"], "discard-different-mutant", "own-open-zone"),
    activation: "response",
    canActivate: (s, a, id) => openFieldZones(s, a).length > 0 && !conflictsWithUniqueV2(s, a, id),
    ...pairedTargets((s, a, id) => [mutantHand(s, a, id), fieldChoices(s, a)], "选择舍弃的异名【变种人】和此卡放置位置",
      (_s, _a, id, cost, zone) => ifSuccessful({ kind: "DISCARD", cardIds: [cost], sourceCardId: id }, placeOnField(id, parseZone(zone), id))),
  },
  {
    ...description("BP02-004", "wing-prune", "裁剪侧翼", ["field"], "none", "enemy-wing-lv3-or-less"),
    trigger: "CARD_PLACED_FIELD_BY_EFFECT",
    eventFilter: (_s, a, id, c) => {
      const e = eventOf(c, "CARD_PLACED_FIELD_BY_EFFECT");
      return e?.actor === a && e.cardId === id && e.sourceCardId === id && e.fromZone === "hand";
    },
    targeting: (s, a) => one(wings(s, opponentOf(a)).filter(c => level(s, c) <= 3), "裁剪敌方侧翼1张Lv3或以下角色"),
    buildOperations: (_s, _a, id, [card]) => [{ kind: "BANISH", cardIds: [card], sourceCardId: id }],
  },
  {
    ...description("BP02-005", "convert-armor", "结附转换", field, "prune-attachment", "own-character", "turn"),
    ...activation("convert-armor"),
    ...costAndTarget(controlledAttachmentsV2, faceUpRoles, "裁剪我方1张结附卡", "选择裁剪的结附卡和增加战力的我方角色",
      (s, _a, id, cost, target) => ifSuccessful({ kind: "BANISH", cardIds: [cost], sourceCardId: id }, mark(id, "convert-armor"),
        ...(target ? [delta(s)(id, target, "power", value(s, cost, "power"), "armor")] : []))),
  },
  {
    ...description("BP02-007", "machine-link", "机械结附", ["hand"], "attach-self", "own-machine"),
    activation: "action", canActivate: (s, a, id) => !conflictsWithUniqueV2(s, a, id),
    targeting: (s, a) => one(faceUpRoles(s, a).filter(c => hasFeature(s, c, "机械")), "选择我方场上1张【机械】角色结附"),
    buildOperations: (_s, _a, id, [hostCardId]) => [{ kind: "ATTACH", cardId: id, hostCardId, sourceCardId: id }],
  },
  {
    ...description("BP02-008", "dislodge-blocker", "击退拦截者", ["field"], "move-blocker", "enemy-blocker"),
    ...activation("dislodge-blocker"),
    targeting: (s, a) => one(enemyBattle(s, a).filter(c => hasKeywordV2(s, c, "intercept") && battleBaseDestinations(s, opponentOf(a), c).includes("base")),
      "选择敌方战区1张有【拦截】的角色移至基地"),
    buildOperations(s, a, id, [cardId]) {
      const move: AtomicOperationV2 = { kind: "MOVE_BATTLE_BASE", cardId, destination: "base", sourceCardId: id };
      const enemy = opponentOf(a);
      const from = fieldZoneOf(s, enemy, cardId);
      if (!from) return [];
      const players: GameStateV2["players"] = [...s.players];
      players[enemy] = movedBattleBasePlayer(players[enemy], { cardId, from, destination: "base" });
      const after = settleValueTransitionV2(s, { ...s, players });
      const cover = after.players[opponentOf(a)].baseCards.includes(cardId) && level(after, cardId) < level(after, id);
      return ifSuccessful(move, mark(id, "dislodge-blocker"), ...(cover ? [{ kind: "COVER" as const, cardId }] : []));
    },
  },
  {
    ...description("BP02-009", "wing-support", "战区结附·削弱", ["field"], "attach-self", "captain-or-thunderbolt-and-enemy", "turn"),
    activation: "action", canActivate: (s, a, id) => support.canActivate(s, a, id) && canMoveByEffect(s, id),
    ...costAndTarget((s, a, id) => battleRoles(s, a).filter(c => c !== id && (s.cards[c].name.includes("美国队长") || hasFeature(s, c, "雷霆特攻队"))),
      enemyBattle, "选择战区【美国队长】或【雷霆特攻队】结附", "选择结附对象和敌方战区1张角色",
      (s, _a, id, hostCardId, target) => ifSuccessful({ kind: "ATTACH", cardId: id, hostCardId, sourceCardId: id },
        support.mark(s, id), ...(target ? [delta(s)(id, target, "power", -1000, "support")] : []))),
  },
  {
    ...description("BP02-010", "victory-base", "战胜·基地补给", ["field"], "none", "own-retreat"),
    trigger: "CHARACTER_BATTLE_RESOLVED", usage: "turn_once", eventFilter: win,
    condition: (s, a, id) => ready(s, id, "victory-base") && occupiedBaseSlots(s, a) < 6,
    targeting: (s, a) => one(s.players[a].retreat, "将我方撤退区1张角色盖放进基地"),
    buildOperations: (_s, _a, id, [cardId]) => ifSuccessful({ kind: "MOVE_TO_BASE", cardId, face: "down", sourceCardId: id }, mark(id, "victory-base")),
  },
  {
    ...description("BP02-011", "victory-capture", "战胜·俘获", ["field"], "none", "enemy-retreat"),
    trigger: "CHARACTER_BATTLE_RESOLVED", optional: true, eventFilter: win,
    targeting: (s, a) => one(s.players[opponentOf(a)].retreat.filter(c => !conflictsWithUniqueV2(s, a, c)), "选择敌方撤退区1张角色结附"),
    buildOperations: (_s, _a, id, [cardId]) => [{ kind: "ATTACH", cardId, hostCardId: id, sourceCardId: id }],
  },
  {
    ...description("BP02-013", "machine-recycle", "回收增距", field, "bottom-own-retreat", "self", "turn"),
    activation: "action", canActivate: recycle.canActivate,
    targeting: (s, a) => one(s.players[a].retreat, "将我方撤退区1张角色移回卡组底"),
    buildOperations: (s, _a, id, [cardId]) => ifSuccessful({ kind: "MOVE_TO_DECK_BOTTOM", cardId, sourceCardId: id },
      recycle.mark(s, id), delta(s)(id, id, "range", 1, "recycle")),
  },
  {
    ...description("BP02-014", "web-counter", "蛛网·移回卡组", ["hand"], "prune-self", "enemy-battle-if-five-web"),
    activation: "response", allowNoTargets: true,
    targeting: followUp((s, a) => faceUpRoles(s, a).filter(c => hasFeature(s, c, "蛛网")).length >= 5 ? enemyBattle(s, a) : [],
      "选择敌方战区1张角色移回卡组底"),
    buildOperations: (_s, _a, id, [cardId]) => ifSuccessful({ kind: "BANISH", cardIds: [id], sourceCardId: id },
      ...(cardId ? [{ kind: "MOVE_TO_DECK_BOTTOM" as const, cardId, sourceCardId: id }] : [])),
  },
];
