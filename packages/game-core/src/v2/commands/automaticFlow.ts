import { signalCardV2 } from "../cardSignals";
import { otherPlayerV2 } from "../invariants";
import type { CommandResultV2, GameEventV2, GameStateV2 } from "../model";
import { attackTargetsV2 } from "../battleAdmission";
import {
  collectTriggeredEffectsV2,
  attackOpportunityLimitV2,
  applyVictoryConditionsV2,
  consumedAttackOpportunitiesV2,
  expireTurnEffectsV2,
} from "../effects/index";

import { rejectV2, replacePlayerV2, successV2 } from "./commandResult";

export function resetTurnUsageV2(state: GameStateV2, actor: GameStateV2["activePlayer"]): GameStateV2 {
  const other = otherPlayerV2(actor);
  const previousPasses = state.usage.passedAttackCardIdsByPlayer?.[other];
  return {
    ...state,
    usage: {
      summonsThisTurn: [0, 0],
      baseDeployedThisTurn: false,
      movedCardIds: [],
      movementBlockedCardIds: [],
      enteredThisTurn: [],
      interceptUsedCardIds: [],
      attackedCardIdsByPlayer: (state.usage.attackedCardIdsByPlayer ?? [[], []]).map((ids, seat) => seat === actor ? [] : [...ids]) as [string[], string[]],
      ...(previousPasses?.length && { passedAttackCardIdsByPlayer: { [other]: previousPasses } }),
      attackedTargetCardIdsThisTurn: [],
      characterOnlyAdditionalAttackCardIds: [],
      summonPaymentBlockedCardIds: [],
      minimumSummonPaymentLevelBlockedThisTurn: [null, null],
      effectUseKeysThisTurn: [],
      battlePhaseSkippedThisTurn: false,
      attackBlockedCardIds: [],
    },
  };
}

/** 服务端自动推进所有不需要外部选择的流程；客户端不能指定下一阶段。 */
export function advanceAutomaticFlowV2(state: GameStateV2): CommandResultV2 {
  if (state.status !== "playing" || state.decision) return rejectV2(state, "INVALID_FLOW", "当前对局不能自动推进");
  const actor = state.activePlayer;

  if (state.flow.kind === "TURN_START") {
    // 303.2.a.1–2: reset usage once, resolve start triggers (including choices),
    // then draw. Keep the one-step path and journal for turns without triggers.
    if (!state.flow.startProcessed) {
      state = resetTurnUsageV2(state, actor);
      const started = { type: "TURN_STARTED", actor } as const;
      if (collectTriggeredEffectsV2(state, [started]).length) {
        return successV2({ ...state, revision: state.revision + 1, flow: { kind: "TURN_START", actor, startProcessed: true } }, [started]);
      }
    }
    const player = state.players[actor];
    const drawn = player.deck.slice(0, 2);
    const nextPlayer = { ...player, hand: [...player.hand, ...drawn], deck: player.deck.slice(drawn.length) };
    const events: GameEventV2[] = [signalCardV2({ type: "TURN_CARDS_DRAWN", actor, count: drawn.length }, { drawn })];
    if (nextPlayer.deck.length === 0) {
      const checked = applyVictoryConditionsV2({
        ...state,
        revision: state.revision + 1,
        players: replacePlayerV2(state.players, actor, nextPlayer),
      }, events);
      return successV2(checked.state, checked.events);
    }
    const nextState: GameStateV2 = {
      ...state,
      revision: state.revision + 1,
      flow: { kind: "ACTION", actor },
      players: replacePlayerV2(state.players, actor, nextPlayer),
    };
    return successV2(nextState, events);
  }

  if (state.flow.kind === "BATTLE_START") {
    const nextState: GameStateV2 = {
      ...state,
      revision: state.revision + 1,
      flow: { kind: "BATTLE_ADJUST", actor },
      battle: {
        order: ["vanguard", "flankLeft", "flankRight", "rear"],
        cursor: 0,
        flankOrderChosen: false,
        attackerId: null,
        target: null,
        attackedCardIds: [...(state.usage.sandboxSpent ?? [])],
        priorityPlayer: null,
        consecutivePasses: 0,
        responseSummoned: [false, false],
      },
    };
    return successV2(nextState, [{ type: "BATTLE_PHASE_STARTED", actor }]);
  }

  if (state.flow.kind === "BATTLE_NEXT") {
    if (!state.battle) return rejectV2(state, "INVALID_FLOW", "缺少战斗上下文");
    const { pendingComboCardId, ...battle } = state.battle;
    const mayAttack = (id: string) => Boolean(id)
      && consumedAttackOpportunitiesV2(state, id) < attackOpportunityLimitV2(state, id)
      && attackTargetsV2(state, actor, id).length > 0;
    let cursor = battle.cursor;
    if (pendingComboCardId && cursor > 0
      && state.players[actor].field[battle.order[cursor - 1]][0] === pendingComboCardId
      && consumedAttackOpportunitiesV2(state, pendingComboCardId) < attackOpportunityLimitV2(state, pendingComboCardId)) cursor--;
    while (cursor < battle.order.length) {
      if (cursor === 1 && cursor >= battle.cursor && battle.flankOrderChosen !== true) {
        const left = mayAttack(state.players[actor].field.flankLeft[0]);
        const right = mayAttack(state.players[actor].field.flankRight[0]);
        if (left && right) {
          const nextState: GameStateV2 = {
            ...state,
            revision: state.revision + 1,
            flow: { kind: "BATTLE_FLANK_CHOICE", actor, choices: ["flankLeft", "flankRight"] },
            battle: { ...battle, cursor },
          };
          return successV2(nextState, []);
        }
        // 303.2.a.4.9: when only one wing is ready it goes first, not
        // second after a skipped empty slot. Recheck the other one after
        // the fight regardless of how a character arrived or gained range.
        if (left || right) {
          battle.order = left
            ? ["vanguard", "flankLeft", "flankRight", "rear"]
            : ["vanguard", "flankRight", "flankLeft", "rear"];
          battle.flankOrderChosen = true;
        }
      }
      const zone = battle.order[cursor];
      const attackerId = state.players[actor].field[zone][0];
      if (mayAttack(attackerId)) {
        const nextState: GameStateV2 = {
          ...state,
          revision: state.revision + 1,
          flow: { kind: "BATTLE_ATTACK", actor, zone, attackerId },
          battle: { ...battle, cursor, attackerId },
        };
        return successV2(nextState, []);
      }
      cursor += 1;
    }
    // 301.50: spent opportunities include passes, attack history only contains declarations.
    const declared = state.usage.attackedCardIdsByPlayer[actor];
    const passes = [...new Set(battle.attackedCardIds)].filter(id => !declared.includes(id));
    const nextState: GameStateV2 = {
      ...state,
      revision: state.revision + 1,
      flow: { kind: "TURN_RESPONSE_START", actor },
      usage: passes.length ? { ...state.usage,
        passedAttackCardIdsByPlayer: { ...state.usage.passedAttackCardIdsByPlayer, [actor]: passes },
      } : state.usage,
      battle: null,
    };
    return successV2(nextState, [{ type: "BATTLE_PHASE_ENDED", actor }]);
  }

  if (state.flow.kind === "TURN_RESPONSE_START") {
    const priority = otherPlayerV2(actor);
    const nextState: GameStateV2 = {
      ...state,
      revision: state.revision + 1,
      flow: { kind: "TURN_RESPONSE", actor, priority },
      turnResponse: { priorityPlayer: priority, consecutivePasses: 0, responseSummoned: [false, false] },
    };
    return successV2(nextState, [{ type: "TURN_RESPONSE_STARTED", actor, priority }]);
  }

  if (state.flow.kind === "END_TRIGGER") {
    const nextState: GameStateV2 = { ...state, revision: state.revision + 1, flow: { kind: "END_EXPIRE", actor } };
    return successV2(nextState, [{ type: "END_TRIGGERS_PROCESSED", actor }]);
  }

  if (state.flow.kind === "END_EXPIRE") {
    const expired = expireTurnEffectsV2({
      ...state, revision: state.revision + 1, flow: { kind: "END_DISCARD", actor },
    }, true);
    return successV2(expired.state, [{ type: "TURN_EFFECTS_EXPIRED", actor }, ...expired.events]);
  }

  // The existing revision covers the end-of-turn check. Defer its prompt
  // until all triggers from expiry and their choices have finished.
  if (state.flow.kind === "END_DISCARD") {
    const excess = Math.max(0, state.players[actor].hand.length - 9);
    if (excess > 0) {
      const nextState: GameStateV2 = {
        ...state,
        decision: {
          id: `discard-to-limit:${actor}:${state.revision}`,
          kind: "DISCARD_TO_LIMIT",
          actor,
          choices: [...state.players[actor].hand],
          min: excess,
          max: excess,
          prompt: `选择 ${excess} 张手牌舍弃，使手牌回到 9 张`,
          continuation: { kind: "RESUME_TURN_SWITCH" },
        },
      };
      return successV2(nextState, [{ type: "DISCARD_TO_LIMIT_REQUESTED", actor, count: excess }]);
    }
    return successV2({ ...state, flow: { kind: "TURN_SWITCH", actor } }, []);
  }

  if (state.flow.kind === "TURN_SWITCH") {
    const nextActor = otherPlayerV2(actor);
    const turnNumber = state.turnNumber + 1;
    const nextState: GameStateV2 = {
      ...state,
      revision: state.revision + 1,
      activePlayer: nextActor,
      turnNumber,
      flow: { kind: "TURN_START", actor: nextActor },
      decision: null,
      battle: null,
      turnResponse: null,
    };
    return successV2(nextState, [{ type: "TURN_ENDED", actor, nextActor, turnNumber }]);
  }

  return rejectV2(state, "INVALID_FLOW", "当前没有可自动推进的流程");
}
