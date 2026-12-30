import { signalCardV2 } from "../cardSignals";
import { applyValueOrderV2 } from "../effects/valueOrder";
import type { BattleBaseLocationV2, CommandEnvelopeV2, CommandResultV2, GameEventV2, GameStateV2, PlayerStateV2 } from "../model";
import { availableSummonDestinationsV2, paymentLevelV2 } from "../summonRules";
import { resolvePlayerChoices } from "../decisionVisibility";
import {
  applyStateBasedActionsV2,
  getEffectForCardInstanceV2,
  prepareEffectResolutionV2,
  prepareTriggerResolutionV2,
  retreatCardsV2,
  retreatClosureCardIdsV2,
  resumeValueEffectV2,
} from "../effects/index";

import { rejectV2, rejectTriggerLoopV2, replacePlayerV2, successV2 } from "./commandResult";
import { completeSummonV2 } from "./summon";
import { resolveActivationV2 } from "./activation";

export function executeDecisionCommandV2(
  state: GameStateV2,
  envelope: CommandEnvelopeV2,
): CommandResultV2 {
  if (
    state.status !== "playing"
    || !state.decision
    || envelope.command.type !== "ANSWER_DECISION"
  ) {
    return rejectV2(state, "INVALID_FLOW", "当前没有可回答的行动阶段选择");
  }
  const decision = state.decision;
  if (decision.actor !== envelope.actor) {
    return rejectV2(state, "NOT_DECISION_ACTOR", "当前不是该选择的回答玩家");
  }
  if (envelope.command.decisionId !== decision.id) {
    return rejectV2(state, "STALE_DECISION", "选择已过期，请按最新状态重新选择");
  }
  const { cardIds: submitted, skippedTriggerIds } = envelope.command;
  if (skippedTriggerIds && decision.kind !== "ORDER_TRIGGERS") {
    return rejectV2(state, "CHOICE_NOT_AVAILABLE", "只能在同时触发排序中跳过可选效果");
  }
  if (submitted.length < decision.min || submitted.length > decision.max) {
    return rejectV2(state, "INVALID_CHOICE_COUNT", "选择数量不符合当前决策要求");
  }
  if (new Set(submitted).size !== submitted.length) {
    return rejectV2(state, "DUPLICATE_CHOICE", "选择不能包含重复卡牌");
  }
  const selected = decision.kind === "EFFECT_TARGETS"
    ? resolvePlayerChoices(state, envelope.actor, submitted) : submitted;
  const available = new Set(decision.choices);
  if (!selected || selected.some((id) => !available.has(id))) {
    return rejectV2(state, "CHOICE_NOT_AVAILABLE", "选择包含当前候选之外的卡牌");
  }
  if (decision.kind === "ORDER_CONTINUOUS") {
    const result = applyValueOrderV2(state, selected);
    const ordering = state.valueOrdering!;
    if (result.state.valueOrdering) return successV2(result.state, result.events);
    const checked = applyStateBasedActionsV2(result.state, ordering.resume?.effect.sourceCardId);
    const events = [...result.events, ...checked.events];
    if (!ordering.resume || checked.state.status === "finished") return successV2(checked.state, events);
    const tail = resumeValueEffectV2(checked.state, ordering.resume, [...ordering.events, ...events]);
    if (tail.limitExceeded) return rejectTriggerLoopV2(state);
    return successV2(tail.state, [...events, ...tail.events]);
  }
  if (decision.kind === "SUMMON_PAYMENT") {
    const expectedFlow = decision.continuation.summonKind === "action"
      ? "ACTION"
      : decision.continuation.summonKind === "battle_response"
        ? "BATTLE_RESPONSE"
        : "TURN_RESPONSE";
    if (state.flow.kind !== expectedFlow) return rejectV2(state, "INVALID_FLOW", "当前不处于号召支付流程");
    if (paymentLevelV2(state, envelope.actor, selected) !== decision.requiredLevel) {
      return rejectV2(state, "COST_MISMATCH", `撤退卡 Lv 合计必须恰好为 ${decision.requiredLevel}`);
    }
    const retreatedCardIds = retreatClosureCardIdsV2(state, selected);
    const paidState = retreatCardsV2(state, selected);
    const destinations = availableSummonDestinationsV2(paidState, envelope.actor);
    if (destinations.length === 0) return rejectV2(state, "INVALID_TARGET", "支付后没有可用的号召位置");
    const nextState: GameStateV2 = {
      ...paidState,
      revision: state.revision + 1,
      decision: {
        id: `summon-destination:${envelope.actor}:${state.revision + 1}`,
        kind: "SUMMON_DESTINATION",
        actor: envelope.actor,
        choices: destinations.map((destination) => `zone:${destination}`),
        min: 1,
        max: 1,
        prompt: "支付已完成，选择角色号召到的基地或战区位置",
        continuation: {
          kind: "RESUME_SUMMON_DESTINATION",
          cardId: decision.continuation.cardId,
          paymentCardIds: [...selected],
          retreatedCardIds,
          faceUpPaymentCardIds: selected.filter(id => !state.players[envelope.actor].baseCovered.includes(id)),
          summonKind: decision.continuation.summonKind,
        },
      },
    };
    return successV2(nextState, [{
      type: "SUMMON_DESTINATION_REQUESTED",
      actor: envelope.actor,
      cardId: decision.continuation.cardId,
      choices: destinations,
      summonKind: decision.continuation.summonKind,
    }]);
  }
  if (decision.kind === "SUMMON_DESTINATION") {
    const destination = selected[0].replace(/^zone:/, "") as BattleBaseLocationV2;
    if (!availableSummonDestinationsV2(state, envelope.actor).includes(destination)) {
      return rejectV2(state, "INVALID_TARGET", "所选号召位置不再可用");
    }
    return completeSummonV2(
      state,
      envelope.actor,
      decision.continuation.cardId,
      destination,
      decision.continuation.paymentCardIds,
      decision.continuation.summonKind,
      true,
      decision.continuation.retreatedCardIds,
      decision.continuation.faceUpPaymentCardIds,
    );
  }
  if (decision.kind === "DISCARD_TO_LIMIT") {
    if (state.flow.kind !== "END_DISCARD") return rejectV2(state, "INVALID_FLOW", "当前不处于弃至手牌上限流程");
    const player = state.players[envelope.actor];
    const selectedSet = new Set(selected);
    const nextPlayer: PlayerStateV2 = {
      ...player,
      hand: player.hand.filter((id) => !selectedSet.has(id)),
      retreat: [...player.retreat, ...selected],
    };
    const nextState: GameStateV2 = {
      ...state,
      revision: state.revision + 1,
      decision: null,
      flow: { kind: "TURN_SWITCH", actor: state.activePlayer },
      players: replacePlayerV2(state.players, envelope.actor, nextPlayer),
    };
    return successV2(nextState, [{ type: "CARDS_DISCARDED_TO_LIMIT", actor: envelope.actor, cardIds: [...selected] }]);
  }
  if (decision.kind === "EFFECT_TARGETS") {
    if (decision.continuation.kind === "RESUME_TRIGGER_EFFECT_TARGETS") {
      const { effect, remainingEffects } = decision.continuation;
      const definition = getEffectForCardInstanceV2(state, effect.sourceCardId, effect.effectId);
      if (!definition) return rejectV2(state, "EFFECT_NOT_IMPLEMENTED", "触发效果定义不存在");
      const targetIssue = definition.validateTargets?.(state, effect.controller, effect.sourceCardId, selected, { triggerEvent: effect.triggerEvent });
      if (targetIssue) return rejectV2(state, "INVALID_TARGET", targetIssue);
      const { targeting: _resolvedTargeting, ...effectWithoutTargeting } = effect;
      const targetedEffect = {
        ...effectWithoutTargeting,
        operations: definition.buildOperations(state, effect.controller, effect.sourceCardId, selected, { triggerEvent: effect.triggerEvent }),
      };
      const prepared = prepareEffectResolutionV2(
        { ...state, revision: state.revision + 1, decision: null },
        [targetedEffect, ...remainingEffects],
      );
      if (prepared.limitExceeded) return rejectTriggerLoopV2(state);
      // Only the resumed trigger was confirmed here. A hand reveal can precede
      // its presentation. Never silence a later trigger or an opponent's choice.
      const first = prepared.events[0];
      const index = first?.type === "CARDS_REVEALED" && first.presentationOnly ? 1 : 0;
      const presentation = prepared.events[index];
      if (decision.actor === effect.controller && presentation?.type === "EFFECT_PRESENTED" &&
          presentation.actor === decision.actor && presentation.sourceCardId === effect.sourceCardId &&
          presentation.effectId === effect.effectId) {
        prepared.events[index] = { ...presentation, confirmed: true };
      }
      return successV2(prepared.state, [{
        type: "EFFECT_TARGETS_SELECTED",
        actor: envelope.actor,
        sourceCardId: effect.sourceCardId,
        effectId: effect.effectId,
        targetCardIds: [...selected],
      }, ...prepared.events]);
    }
    const { sourceCardId, effectId, activationFlow } = decision.continuation;
    const definition = getEffectForCardInstanceV2(state, sourceCardId, effectId);
    if (!definition) return rejectV2(state, "EFFECT_NOT_IMPLEMENTED", "效果定义不存在");
    const targetIssue = definition.validateTargets?.(state, envelope.actor, sourceCardId, selected);
    if (targetIssue) return rejectV2(state, "INVALID_TARGET", targetIssue);
    return resolveActivationV2(state, envelope.actor, sourceCardId, effectId, activationFlow, selected);
  }
  if (decision.kind === "ORDER_TRIGGERS") {
    const byId = new Map(decision.continuation.currentEffects.map((effect) => [effect.id, effect]));
    const skipped = new Set(skippedTriggerIds);
    if (skippedTriggerIds && (skipped.size !== skippedTriggerIds.length
      || skippedTriggerIds.some(id => !byId.get(id)?.optional || !available.has(id)))) {
      return rejectV2(state, "CHOICE_NOT_AVAILABLE", "只能跳过本次排序中的可选效果，每项限一次");
    }
    const ordered = selected.map(id => {
      const effect = byId.get(id)!;
      return skipped.has(id) ? { ...effect, declinedAtOrder: true as const } : effect;
    });
    const orderEvent: GameEventV2 = { type: "TRIGGERS_ORDERED", actor: envelope.actor, effectInstanceIds: [...selected] };
    const prepared = prepareTriggerResolutionV2(
      { ...state, revision: state.revision + 1, decision: null },
      decision.continuation.remainingEffects,
      decision.continuation.afterOrder,
      [...decision.continuation.orderedBefore, ...ordered],
    );
    if (prepared.limitExceeded) return rejectTriggerLoopV2(state);
    return successV2(prepared.state, [orderEvent, ...prepared.events]);
  }
  if (decision.kind === "OPTIONAL_EFFECT") {
    const resolve = selected[0] === "resolve";
    const effect = decision.continuation.effect;
    const effects = resolve
      ? [{ ...effect, optional: false }, ...decision.continuation.remainingEffects]
      : decision.continuation.remainingEffects;
    const resumed = { ...state, revision: state.revision + 1, decision: null };
    const prepared = !resolve && effect.deferredTriggers?.length
      ? prepareTriggerResolutionV2(resumed, effect.deferredTriggers, effects)
      : prepareEffectResolutionV2(resumed, effects);
    if (prepared.limitExceeded) return rejectTriggerLoopV2(state);
    return successV2(prepared.state, [signalCardV2({
      type: "OPTIONAL_EFFECT_CHOSEN",
      actor: envelope.actor,
      effectInstanceId: effect.id,
      resolved: resolve,
    }, { effect, result: resolve ? "accept" : "skip" }), ...prepared.events]);
  }
  return rejectV2(state, "INVALID_FLOW", "当前决策不能由通用回答命令处理");
}
