import { settleRangeTransitionV2 } from "../effects/rangeLifecycle";
import { otherPlayerV2 } from "../invariants";
import type {
  BattleContextV2,
  CommandEnvelopeV2,
  CommandResultV2,
  FieldZoneV2,
  GameEventV2,
  GameStateV2,
  PlayerIndex,
  PlayerStateV2,
} from "../model";
import { preventsTieRetreatV2 } from "../cards/starterContinuous";
import { attackIssueV2, attackTargetsV2, inspectInterceptV2 } from "../battleAdmission";
import { battleFieldZonesV2, locateBattleFieldCardV2 as locateFieldCardV2 } from "../battleTargetRules";
import {
  attackOpportunityLimitV2,
  applyStateBasedActionsV2,
  applyVictoryConditionsV2,
  consumedAttackOpportunitiesV2,
  effectiveValueV2,
  hasKeywordV2,
  retreatCardsV2,
  retreatClosureCardIdsV2,
} from "../effects/index";

import { rejectV2, replacePlayerV2, successV2 } from "./commandResult";
import { beginSummonV2 } from "./summon";

const fieldZonesV2: FieldZoneV2[] = [...battleFieldZonesV2];

function resolveBattleJudgmentV2(state: GameStateV2, actor: PlayerIndex): CommandResultV2 {
  const battle = state.battle;
  if (!battle?.attackerId || !battle.target) return rejectV2(state, "INVALID_FLOW", "缺少待判定战斗");
  const events: GameEventV2[] = [];
  let settled = state;
  let scoresBreach = battle.target.kind !== "character";
  let wonCharacterBattle = false;

  if (battle.target.kind === "character") {
    const attackerPower = effectiveValueV2(state, battle.attackerId, "power");
    const targetPower = effectiveValueV2(state, battle.target.cardId, "power");
    const attackerWon = attackerPower > targetPower;
    wonCharacterBattle = attackerWon;
    const retreated = attackerPower === targetPower
      ? [battle.attackerId, battle.target.cardId].filter((id) => !preventsTieRetreatV2(state, id)
          && !(id === battle.attackerId && hasKeywordV2(state, id, "quickAttack")))
      : attackerPower < targetPower
        ? [battle.attackerId]
        : [battle.target.cardId];
    const fromFieldZones = Object.fromEntries(retreated.flatMap((id) => {
      const controller = id === battle.attackerId ? actor : otherPlayerV2(actor);
      const zone = locateFieldCardV2(state.players[controller], id);
      return zone ? [[id, zone] as const] : [];
    }));
    const allRetreated = retreatClosureCardIdsV2(state, retreated);
    settled = retreatCardsV2(state, retreated);
    const tied = attackerPower === targetPower;
    const winnerCardId = tied ? null : attackerPower > targetPower ? battle.attackerId : battle.target.cardId;
    const defeatedCardIds = tied ? [] : retreated;
    if (allRetreated.length > 0) events.push({
      type: "CARDS_RETREATED",
      cardIds: allRetreated,
      reason: "battle",
      fromFieldCardIds: retreated,
      previousControllers: Object.fromEntries(retreated.map(id => [id, id === battle.attackerId ? actor : otherPlayerV2(actor)])),
      fromFieldZones,
      followedAttachmentCardIds: allRetreated.filter((id) => !retreated.includes(id)),
    });
    events.push({ type: "CHARACTERS_RETREATED_BY_BATTLE", cardIds: allRetreated });
    events.push({ type: "CHARACTER_BATTLE_RESOLVED", attackingPlayer: actor, attackerId: battle.attackerId, targetId: battle.target.cardId, winnerCardId, defeatedCardIds, tied });
    scoresBreach = attackerWon && hasKeywordV2(state, battle.attackerId, "assault");
  }
  if (scoresBreach) {
    const defender = otherPlayerV2(actor);
    const attackerState = settled.players[actor];
    // 305.8 modifies the award, not the number of successful hits.
    const awarded = attackerState.rushDeck.slice(0, hasKeywordV2(state, battle.attackerId, "onslaught") ? 2 : 1);
    const rushCardId = awarded[0];
    if (!rushCardId) return rejectV2(state, "INVALID_FLOW", "进攻方冲击卡组为空");
    const nextAttacker: PlayerStateV2 = {
      ...attackerState,
      rushDeck: attackerState.rushDeck.slice(awarded.length),
      timeline: [...attackerState.timeline, ...awarded],
    };
    settled = { ...settled, players: replacePlayerV2(settled.players, actor, nextAttacker) };
    events.push({ type: "BREACH_HIT", attacker: actor, attackerCardId: battle.attackerId, defender, rushCardId, ...(awarded.length === 2 ? { rushCount: 2 as const } : {}) });
    const scored = applyVictoryConditionsV2(settled, events);
    if (scored.state.status === "finished") {
      return successV2({ ...scored.state, revision: state.revision + 1 }, scored.events);
    }
  }

  const checked = applyStateBasedActionsV2(settled);
  events.push(...checked.events);
  if (checked.state.status === "finished") {
    return successV2({ ...checked.state, revision: state.revision + 1 }, events);
  }

  const attackerStillPresent = locateFieldCardV2(checked.state.players[actor], battle.attackerId) !== null;
  const hasNextOpportunity = attackerStillPresent
    && consumedAttackOpportunitiesV2(checked.state, battle.attackerId) < attackOpportunityLimitV2(checked.state, battle.attackerId);
  // Victory triggers may exchange the winning character and then grant
  // Combo. Only the holder of this first attack may resume this slot.
  const waitForCombo = wonCharacterBattle && attackerStillPresent && !hasNextOpportunity
    && consumedAttackOpportunitiesV2(checked.state, battle.attackerId) === 1;
  const nextBattle: BattleContextV2 = {
    ...battle,
    attackedCardIds: checked.state.battle!.attackedCardIds,
    ...(waitForCombo ? { pendingComboCardId: battle.attackerId } : {}),
    cursor: battle.cursor + (hasNextOpportunity ? 0 : 1),
    attackerId: null,
    target: null,
    priorityPlayer: null,
    consecutivePasses: 0,
    responseSummoned: [false, false],
  };
  const nextState: GameStateV2 = {
    ...checked.state,
    revision: state.revision + 1,
    flow: { kind: "BATTLE_NEXT", actor },
    battle: nextBattle,
  };
  return successV2(nextState, events);
}

export function executeBattleCommandV2(state: GameStateV2, envelope: CommandEnvelopeV2): CommandResultV2 {
  if (state.status !== "playing") return rejectV2(state, "INVALID_FLOW", "当前不处于游戏中");
  const actor = envelope.actor;
  const command = envelope.command;

  if (state.flow.kind === "BATTLE_ADJUST" && command.type === "SUBMIT_BATTLE_LAYOUT") {
    if (actor !== state.activePlayer) return rejectV2(state, "WRONG_ACTOR", "只有回合玩家可以调整战区");
    const current = Object.values(state.players[actor].field).flat();
    const submitted = Object.values(command.layout).filter((id): id is string => id !== null);
    if (
      new Set(submitted).size !== submitted.length
      || submitted.length !== current.length
      || submitted.some((id) => !current.includes(id))
    ) {
      return rejectV2(state, "INVALID_LAYOUT", "战区调整必须是己方现有战区角色的完整原子排列");
    }
    const nextPlayer: PlayerStateV2 = {
      ...state.players[actor],
      field: Object.fromEntries(
        fieldZonesV2.map((zone) => [zone, command.layout[zone] ? [command.layout[zone] as string] : []]),
      ) as PlayerStateV2["field"],
    };
    const order: FieldZoneV2[] = ["vanguard", "flankLeft", "flankRight", "rear"];
    const nextState: GameStateV2 = {
      ...state,
      revision: state.revision + 1,
      players: replacePlayerV2(state.players, actor, nextPlayer),
      flow: { kind: "BATTLE_NEXT", actor },
      battle: {
        order,
        cursor: 0,
        flankOrderChosen: false,
        attackerId: null,
        target: null,
        attackedCardIds: [],
        priorityPlayer: null,
        consecutivePasses: 0,
        responseSummoned: [false, false],
      },
    };
    return successV2(settleRangeTransitionV2(state, nextState), [{ type: "BATTLE_LAYOUT_SUBMITTED", actor, order }]);
  }

  if (state.flow.kind === "BATTLE_FLANK_CHOICE" && command.type === "CHOOSE_FLANK_ATTACKER") {
    if (actor !== state.activePlayer) return rejectV2(state, "WRONG_ACTOR", "只有回合玩家可以选择先攻击的侧翼");
    if (!state.battle || !state.flow.choices.includes(command.zone)) {
      return rejectV2(state, "INVALID_TARGET", "所选侧翼当前没有攻击机会");
    }
    const other = command.zone === "flankLeft" ? "flankRight" : "flankLeft";
    const order: FieldZoneV2[] = ["vanguard", command.zone, other, "rear"];
    const nextState: GameStateV2 = {
      ...state,
      revision: state.revision + 1,
      flow: { kind: "BATTLE_NEXT", actor },
      battle: { ...state.battle, order, cursor: 1, flankOrderChosen: true },
    };
    return successV2(nextState, [{ type: "FLANK_ATTACKER_CHOSEN", actor, zone: command.zone }]);
  }

  if (state.flow.kind === "BATTLE_ATTACK") {
    if (actor !== state.activePlayer) return rejectV2(state, "WRONG_ACTOR", "只有回合玩家处理攻击机会");
    if (!state.battle || state.flow.attackerId !== state.battle.attackerId) {
      return rejectV2(state, "INVALID_FLOW", "攻击机会状态不完整");
    }
    const attackerId = state.flow.attackerId;
    if (command.type === "PASS_ATTACK_OPPORTUNITY") {
      if (command.attackerId !== attackerId) return rejectV2(state, "INVALID_SOURCE", "放弃的不是当前攻击角色");
      const attackedCardIds = [...state.battle.attackedCardIds, attackerId];
      const consumed = attackedCardIds.filter((id) => id === attackerId).length;
      const nextBattle: BattleContextV2 = {
        ...state.battle,
        cursor: state.battle.cursor + (consumed < attackOpportunityLimitV2(state, attackerId) ? 0 : 1),
        attackerId: null,
        attackedCardIds,
      };
      const nextState: GameStateV2 = {
        ...state,
        revision: state.revision + 1,
        flow: { kind: "BATTLE_NEXT", actor },
        battle: nextBattle,
        usage: {
          ...state.usage,
          attackedCardIdsByPlayer: state.usage.attackedCardIdsByPlayer.map((ids, seat) => seat === actor && !ids.includes(attackerId) ? [...ids, attackerId] : [...ids]) as [string[], string[]],
        },
      };
      return successV2(nextState, [{ type: "ATTACK_OPPORTUNITY_PASSED", actor, attackerId }]);
    }
    if (command.type === "DECLARE_ATTACK") {
      if (command.attackerId !== attackerId) return rejectV2(state, "INVALID_SOURCE", "声明的不是当前攻击角色");
      const invalidTarget = attackIssueV2(state, actor, attackerId, command.target);
      if (invalidTarget) return rejectV2(state, invalidTarget.code, invalidTarget.message);
      const priority = otherPlayerV2(actor);
      const nextBattle: BattleContextV2 = {
        ...state.battle,
        attackerId,
        target: command.target,
        attackedCardIds: [...state.battle.attackedCardIds, attackerId],
        priorityPlayer: priority,
        consecutivePasses: 0,
        responseSummoned: [false, false],
      };
      const nextState: GameStateV2 = {
        ...state,
        revision: state.revision + 1,
        flow: { kind: "BATTLE_RESPONSE", actor, priority },
        battle: nextBattle,
        usage: {
          ...state.usage,
          attackedCardIdsByPlayer: state.usage.attackedCardIdsByPlayer.map((ids, seat) => seat === actor && !ids.includes(attackerId) ? [...ids, attackerId] : [...ids]) as [string[], string[]],
          attackedTargetCardIdsThisTurn: command.target.kind === "character"
            ? [...(state.usage.attackedTargetCardIdsThisTurn ?? []), command.target.cardId]
            : [...(state.usage.attackedTargetCardIdsThisTurn ?? [])],
        },
      };
      return successV2(nextState, [{ type: "ATTACK_DECLARED", actor, attackerId, target: command.target }]);
    }
  }

  if (state.flow.kind === "BATTLE_TARGET" && command.type === "DECLARE_ATTACK") {
    if (actor !== state.activePlayer) return rejectV2(state, "WRONG_ACTOR", "只有回合玩家可以重选攻击目标");
    if (!state.battle || command.attackerId !== state.flow.attackerId || state.battle.attackerId !== command.attackerId) {
      return rejectV2(state, "INVALID_SOURCE", "重选目标的攻击者不一致");
    }
    const invalidTarget = attackIssueV2(state, actor, command.attackerId, command.target);
    if (invalidTarget) return rejectV2(state, invalidTarget.code, invalidTarget.message);
    const priority = otherPlayerV2(actor);
    const nextState: GameStateV2 = {
      ...state,
      revision: state.revision + 1,
      flow: { kind: "BATTLE_RESPONSE", actor, priority },
      battle: {
        ...state.battle,
        target: command.target,
        priorityPlayer: priority,
        consecutivePasses: 0,
        responseSummoned: [false, false],
      },
      usage: {
        ...state.usage,
        attackedTargetCardIdsThisTurn: command.target.kind === "character"
          ? [...(state.usage.attackedTargetCardIdsThisTurn ?? []), command.target.cardId]
          : [...(state.usage.attackedTargetCardIdsThisTurn ?? [])],
      },
    };
    return successV2(nextState, [{ type: "ATTACK_DECLARED", actor, attackerId: command.attackerId, target: command.target }]);
  }

  if (state.flow.kind === "BATTLE_RESPONSE" && command.type === "ACTIVATE_KEYWORD") {
    const admission = inspectInterceptV2(state, actor, command);
    if (!admission.ok) return rejectV2(state, admission.code, admission.message);
    const priority = otherPlayerV2(actor);
    const nextState: GameStateV2 = {
      ...state,
      revision: state.revision + 1,
      flow: { kind: "BATTLE_RESPONSE", actor: state.activePlayer, priority },
      battle: { ...admission.battle, target: admission.target, priorityPlayer: priority, consecutivePasses: 0 },
      usage: { ...state.usage, interceptUsedCardIds: [...(state.usage.interceptUsedCardIds ?? []), command.sourceCardId] },
    };
    return successV2(nextState, [{ type: "KEYWORD_ACTIVATED", actor, sourceCardId: command.sourceCardId, keyword: "intercept" }]);
  }

  if (state.flow.kind === "BATTLE_RESPONSE" && command.type === "PASS_PRIORITY") {
    if (!state.battle || state.battle.priorityPlayer !== actor || state.flow.priority !== actor) {
      return rejectV2(state, "WRONG_ACTOR", "当前不由该玩家持有战斗应对优先权");
    }
    const passEvent: GameEventV2 = { type: "PRIORITY_PASSED", actor, scope: "battle" };
    if (state.battle.consecutivePasses + 1 >= 2) {
      const attackerId = state.battle.attackerId ?? state.battle.departedAttackerId;
      const target = state.battle.target;
      if (!attackerId) return rejectV2(state, "INVALID_FLOW", "应对步骤缺少攻击者");
      const targetInvalid = !state.battle.attackerId || !target || attackIssueV2(state, state.activePlayer, attackerId, target);
      if (targetInvalid) {
        const canReselect = !!state.battle.attackerId && attackTargetsV2(state, state.activePlayer, attackerId).length > 0;
        const { departedAttackerId, ...remaining } = state.battle;
        const nextBattle: BattleContextV2 = {
          ...remaining,
          attackerId: canReselect ? attackerId : null,
          cursor: canReselect ? state.battle.cursor : state.battle.cursor + 1,
          target: null,
          priorityPlayer: null,
          consecutivePasses: 0,
          responseSummoned: [false, false],
        };
        const nextState: GameStateV2 = {
          ...state,
          revision: state.revision + 1,
          flow: canReselect
            ? { kind: "BATTLE_TARGET", actor: state.activePlayer, attackerId }
            : { kind: "BATTLE_NEXT", actor: state.activePlayer },
          battle: nextBattle,
        };
        return successV2(nextState, [
          passEvent,
          { type: "ATTACK_TARGET_INVALIDATED", actor: state.activePlayer, attackerId, canReselect },
        ]);
      }
      const result = resolveBattleJudgmentV2(state, state.activePlayer);
      if (!result.ok) return result;
      return successV2(result.state, [passEvent, ...result.events]);
    }
    const priority = otherPlayerV2(actor);
    const nextState: GameStateV2 = {
      ...state,
      revision: state.revision + 1,
      flow: { kind: "BATTLE_RESPONSE", actor: state.activePlayer, priority },
      battle: { ...state.battle, priorityPlayer: priority, consecutivePasses: 1 },
    };
    return successV2(nextState, [passEvent]);
  }

  if (state.flow.kind === "BATTLE_RESPONSE" && command.type === "SUMMON_CHARACTER") {
    return beginSummonV2(state, actor, command);
  }

  if (state.flow.kind === "TURN_RESPONSE" && command.type === "PASS_PRIORITY") {
    const response = state.turnResponse;
    if (!response || response.priorityPlayer !== actor || state.flow.priority !== actor) {
      return rejectV2(state, "WRONG_ACTOR", "当前不由该玩家持有回合应对优先权");
    }
    const passEvent: GameEventV2 = { type: "PRIORITY_PASSED", actor, scope: "turn" };
    if (response.consecutivePasses + 1 >= 2) {
      const nextState: GameStateV2 = {
        ...state,
        revision: state.revision + 1,
        flow: { kind: "END_TRIGGER", actor: state.activePlayer },
        turnResponse: null,
      };
      return successV2(nextState, [passEvent]);
    }
    const priority = otherPlayerV2(actor);
    const nextState: GameStateV2 = {
      ...state,
      revision: state.revision + 1,
      flow: { kind: "TURN_RESPONSE", actor: state.activePlayer, priority },
      turnResponse: { ...response, priorityPlayer: priority, consecutivePasses: 1 },
    };
    return successV2(nextState, [passEvent]);
  }

  if (state.flow.kind === "TURN_RESPONSE" && command.type === "SUMMON_CHARACTER") {
    return beginSummonV2(state, actor, command);
  }

  return rejectV2(state, "INVALID_FLOW", "当前战斗或应对流程不接受该命令");
}
