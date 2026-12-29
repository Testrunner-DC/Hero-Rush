import { settleValueTransitionV2 } from "../effects/valueLifecycle";
import { otherPlayerV2 } from "../invariants";
import type { CommandEnvelopeV2, CommandResultV2, FieldZoneV2, GameStateV2, PlayerIndex } from "../model";
import { createSummonInspectorV2 } from "../summonRules";
import { locateBattleFieldCardV2 as locateFieldCardV2 } from "../battleTargetRules";
import { applyStateBasedActionsV2, retreatCardsV2, retreatClosureCardIdsV2 } from "../effects/index";

import { rejectV2, replacePlayerV2, successV2 } from "./commandResult";

export function completeSummonV2(
  state: GameStateV2,
  actor: PlayerIndex,
  cardId: string,
  destination: "base" | FieldZoneV2,
  paymentCardIds: readonly string[],
  summonKind: "action" | "battle_response" | "turn_response",
  paymentAlreadyRetreated = false,
  previouslyRetreatedCardIds: readonly string[] = paymentCardIds,
  faceUpPaymentCardIds = paymentCardIds.filter(id => !state.players[actor].baseCovered.includes(id)),
): CommandResultV2 {
  const retreatedCardIds = paymentAlreadyRetreated ? [...previouslyRetreatedCardIds] : retreatClosureCardIdsV2(state, paymentCardIds);
  const paidState = paymentAlreadyRetreated || paymentCardIds.length === 0 ? state : retreatCardsV2(state, paymentCardIds);
  const player = paidState.players[actor];
  let nextPlayer = player;
  nextPlayer = {
    ...nextPlayer,
    hand: nextPlayer.hand.filter((id) => id !== cardId),
    retreat: nextPlayer.retreat,
    baseCards: destination === "base" ? [...nextPlayer.baseCards, cardId] : nextPlayer.baseCards,
    field: destination === "base"
      ? nextPlayer.field
      : { ...nextPlayer.field, [destination]: [cardId] },
  };
  const summons: [number, number] = [...state.usage.summonsThisTurn];
  if (summonKind === "action") summons[actor] += 1;
  let nextState: GameStateV2 = {
    ...paidState,
    revision: state.revision + 1,
    decision: null,
    players: replacePlayerV2(paidState.players, actor, nextPlayer),
    usage: {
      ...paidState.usage,
      summonsThisTurn: summons,
      enteredThisTurn: [...paidState.usage.enteredThisTurn, cardId],
    },
  };
  if (summonKind === "battle_response" && nextState.battle) {
    const priority = otherPlayerV2(actor);
    let battle = nextState.battle;
    if (
      actor === nextState.activePlayer
        // 303.2.a.4.9–10: only revisit the opposite wing within the flank step.
        && (battle.order[battle.cursor] === "flankLeft" || battle.order[battle.cursor] === "flankRight")
      && (destination === "flankLeft" || destination === "flankRight")
      && battle.attackerId
      && battle.order.indexOf(destination) <= battle.cursor
    ) {
      const attackingZone = locateFieldCardV2(nextState.players[actor], battle.attackerId);
      if (attackingZone && attackingZone !== destination) {
        const order = [...battle.order];
        order.splice(battle.cursor + 1, 0, destination);
        battle = { ...battle, order };
      }
    }
    const responseSummoned: [boolean, boolean] = [...nextState.battle.responseSummoned];
    responseSummoned[actor] = true;
    nextState = {
      ...nextState,
      flow: { kind: "BATTLE_RESPONSE", actor: nextState.activePlayer, priority },
      battle: {
        ...battle,
        priorityPlayer: priority,
        consecutivePasses: 0,
        responseSummoned,
      },
    };
  }
  if (summonKind === "turn_response" && nextState.turnResponse) {
    const priority = otherPlayerV2(actor);
    const responseSummoned: [boolean, boolean] = [...nextState.turnResponse.responseSummoned];
    responseSummoned[actor] = true;
    nextState = {
      ...nextState,
      flow: { kind: "TURN_RESPONSE", actor: nextState.activePlayer, priority },
      turnResponse: {
        ...nextState.turnResponse,
        priorityPlayer: priority,
        consecutivePasses: 0,
        responseSummoned,
      },
    };
  }
  const checked = applyStateBasedActionsV2(settleValueTransitionV2(state, nextState));
  nextState = checked.state;
  return successV2(nextState, [
    ...(retreatedCardIds.length > 0 ? [{
      type: "CARDS_RETREATED" as const,
      cardIds: retreatedCardIds,
      reason: "summon_payment" as const,
      fromFieldCardIds: faceUpPaymentCardIds,
      previousControllers: Object.fromEntries(faceUpPaymentCardIds.map(id => [id, actor])),
      followedAttachmentCardIds: retreatedCardIds.filter((id) => !paymentCardIds.includes(id)),
    }] : []),
    {
      type: "CHARACTER_SUMMONED",
      actor,
      cardId,
      destination,
      paymentCardIds: [...paymentCardIds],
      summonKind,
    },
    { type: "CHARACTER_PLACED", actor, cardId, destination, placementKind: "summon" },
    ...checked.events,
  ]);
}

export function beginSummonV2(
  state: GameStateV2,
  actor: PlayerIndex,
  command: Extract<CommandEnvelopeV2["command"], { type: "SUMMON_CHARACTER" }>,
): CommandResultV2 {
  const admission = createSummonInspectorV2(state, actor)(command.cardId);
  if (!admission.ok) return rejectV2(state, admission.code, admission.message);
  const { summonKind, summonLevel, candidates } = admission;
  if (candidates) {
    const nextState: GameStateV2 = {
      ...state,
      revision: state.revision + 1,
      decision: {
        id: `summon-payment:${actor}:${state.revision + 1}`,
        kind: "SUMMON_PAYMENT",
        actor,
        choices: candidates,
        min: 1,
        max: candidates.length,
        prompt: `选择 Lv 合计恰好为 ${summonLevel} 的己方场上卡牌并撤退`,
        requiredLevel: summonLevel,
        continuation: {
          kind: "RESUME_SUMMON_PAYMENT",
          cardId: command.cardId,
          summonKind,
        },
      },
    };
    return successV2(nextState, [{
      type: "SUMMON_PAYMENT_REQUESTED",
      actor,
      cardId: command.cardId,
      requiredLevel: summonLevel,
      summonKind,
    }]);
  }
  if (!command.destination) return rejectV2(state, "INVALID_TARGET", "Lv3 或以下号召必须选择放置位置");
  if (!admission.destinations.includes(command.destination)) {
    return rejectV2(state, "INVALID_TARGET", command.destination === "base" ? "基地区已满" : "目标战区已有角色");
  }
  return completeSummonV2(state, actor, command.cardId, command.destination, [], summonKind);
}

export function cancelSummonPaymentV2(
  state: GameStateV2,
  envelope: CommandEnvelopeV2,
): CommandResultV2 {
  if (state.status !== "playing" || state.decision?.kind !== "SUMMON_PAYMENT" || envelope.command.type !== "CANCEL_SUMMON_PAYMENT") {
    return rejectV2(state, "INVALID_FLOW", "当前没有可取消的号召支付");
  }
  const decision = state.decision;
  if (decision.actor !== envelope.actor) return rejectV2(state, "NOT_DECISION_ACTOR", "当前不是该选择的回答玩家");
  if (envelope.command.decisionId !== decision.id) return rejectV2(state, "STALE_DECISION", "选择已过期，请按最新状态重新选择");
  return successV2(
    { ...state, revision: state.revision + 1, decision: null },
    [{ type: "SUMMON_PAYMENT_CANCELLED", actor: envelope.actor, cardId: decision.continuation.cardId }],
  );
}
