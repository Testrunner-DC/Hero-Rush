import { signalCardV2 } from "../cardSignals";
import { settleValueTransitionV2 } from "../effects/valueLifecycle";
import type { CommandEnvelopeV2, CommandResultV2, GameStateV2, PlayerIndex, PlayerStateV2 } from "../model";
import { resetFieldStateV2 } from "../effects/fieldState";
import { baseDeploymentIssueV2 } from "../summonRules";
import { battleBaseMoveIssue, movedBattleBasePlayer } from "../battleBaseRules";
import { applyVictoryConditionsV2 } from "../effects/index";

import { rejectV2, replacePlayerV2, successV2 } from "./commandResult";
import { beginSummonV2 } from "./summon";

function actionReadyV2(state: GameStateV2, actor: PlayerIndex): CommandResultV2 | null {
  if (state.status !== "playing" || state.flow.kind !== "ACTION" || state.decision) {
    return rejectV2(state, "INVALID_FLOW", "当前不处于行动阶段");
  }
  if (state.activePlayer !== actor || state.flow.actor !== actor) {
    return rejectV2(state, "WRONG_ACTOR", "只有当前回合玩家可以执行行动");
  }
  return null;
}

export function executeActionCommandV2(state: GameStateV2, envelope: CommandEnvelopeV2): CommandResultV2 {
  const readiness = actionReadyV2(state, envelope.actor);
  if (readiness) return readiness;
  const actor = envelope.actor;
  const player = state.players[actor];
  const command = envelope.command;

  if (command.type === "DEPLOY_BASE") {
    const issue = baseDeploymentIssueV2(state, actor, command.cardId);
    if (issue) return rejectV2(state, issue.code, issue.message);
    const drawn = player.deck[0];
    const nextPlayer: PlayerStateV2 = {
      ...player,
      hand: [...player.hand.filter((id) => id !== command.cardId), drawn],
      deck: player.deck.slice(1),
      baseCovered: [...player.baseCovered, command.cardId],
    };
    const nextState: GameStateV2 = {
      ...state,
      revision: state.revision + 1,
      players: replacePlayerV2(state.players, actor, nextPlayer),
      usage: {
        ...state.usage,
        baseDeployedThisTurn: true,
      },
    };
    const covered = resetFieldStateV2(nextState, new Set([command.cardId]));
    const checked = applyVictoryConditionsV2(covered, [signalCardV2({ type: "BASE_DEPLOYED", actor, cardId: command.cardId, drawnCount: 1 }, { drawn: [drawn] })]);
    return successV2(checked.state, checked.events);
  }

  if (command.type === "SUMMON_CHARACTER") {
    return beginSummonV2(state, actor, command);
  }

  if (command.type === "MOVE_BATTLE_BASE") {
    const issue = battleBaseMoveIssue(state, actor, command, "action");
    if (issue) return rejectV2(state, issue.code, issue.message);
    const nextPlayer = movedBattleBasePlayer(player, command);
    const nextState: GameStateV2 = {
      ...state,
      revision: state.revision + 1,
      players: replacePlayerV2(state.players, actor, nextPlayer),
      usage: { ...state.usage, movedCardIds: [...state.usage.movedCardIds, command.cardId] },
    };
    return successV2(settleValueTransitionV2(state, nextState), [{ type: "BATTLE_BASE_MOVED", actor, cardId: command.cardId, from: command.from, destination: command.destination }]);
  }

  if (command.type === "END_ACTION_PHASE") {
    const skipBattle = (actor === state.firstPlayer && state.turnNumber === 1) || state.usage.battlePhaseSkippedThisTurn;
    const next = skipBattle ? "TURN_RESPONSE_START" : "BATTLE_START";
    const nextState: GameStateV2 = {
      ...state,
      revision: state.revision + 1,
      flow: { kind: next, actor },
    };
    return successV2(nextState, [{ type: "ACTION_PHASE_ENDED", actor, next }]);
  }

  return rejectV2(state, "INVALID_FLOW", "当前行动阶段不接受该命令");
}
