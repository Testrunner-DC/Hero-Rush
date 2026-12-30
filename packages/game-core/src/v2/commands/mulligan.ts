import { signalCardV2 } from "../cardSignals";
import { shuffleDeterministic } from "../random";
import { assertStateInvariantsV2, otherPlayerV2 } from "../invariants";
import type { CommandEnvelopeV2, CommandResultV2, GameStateV2, PlayerIndex, PlayerStateV2 } from "../model";
import { createMulliganDecisionV2 } from "../setup";
import { hashStateV2 } from "../stateHash";

import { rejectV2, replacePlayerV2, successV2 } from "./commandResult";

export function chooseOrderV2(state: GameStateV2, actor: PlayerIndex, order: "first" | "second"): CommandResultV2 {
  if (order !== "first" && order !== "second") return rejectV2(state, "INVALID_FLOW", "请选择先攻或后攻");
  const firstPlayer = order === "first" ? actor : otherPlayerV2(actor);
  const deal = (player: PlayerStateV2) => ({ ...player, hand: player.deck.slice(0,6), deck: player.deck.slice(6) });
  const players: GameStateV2["players"] = [deal(state.players[0]), deal(state.players[1])];
  const revision = state.revision + 1;
  return successV2({
    ...state, revision, firstPlayer, activePlayer: firstPlayer, players,
    flow: { kind: "SETUP_MULLIGAN", actor: firstPlayer, completed: [false,false] },
    decision: createMulliganDecisionV2(firstPlayer, revision, players[firstPlayer].hand),
  }, [{type:"ORDER_CHOSEN", actor, firstPlayer}]);
}

export function executeMulliganCommandV2(
  state: GameStateV2,
  envelope: CommandEnvelopeV2,
): CommandResultV2 {
  if (state.status === "finished") {
    return rejectV2(state, "GAME_FINISHED", "对局已经结束");
  }
  if (envelope.expectedRevision !== state.revision) {
    return rejectV2(state, "STALE_REVISION", "命令基于过期状态");
  }
  if (
    state.status !== "setup"
    || state.flow.kind !== "SETUP_MULLIGAN"
    || state.decision?.kind !== "MULLIGAN"
    || envelope.command.type !== "SUBMIT_MULLIGAN"
  ) {
    return rejectV2(state, "INVALID_FLOW", "当前流程不接受调度命令");
  }
  if (state.decision.actor !== envelope.actor || state.flow.actor !== envelope.actor) {
    return rejectV2(state, "NOT_DECISION_ACTOR", "当前不是该玩家的调度决策");
  }

  const selected = envelope.command.cardIds;
  if (selected.length < state.decision.min || selected.length > state.decision.max) {
    return rejectV2(state, "INVALID_CHOICE_COUNT", "调度数量必须在 0 到 6 张之间");
  }
  if (new Set(selected).size !== selected.length) {
    return rejectV2(state, "DUPLICATE_CHOICE", "调度选择不能包含重复卡牌");
  }
  const available = new Set(state.decision.choices);
  if (selected.some((id) => !available.has(id))) {
    return rejectV2(state, "CHOICE_NOT_AVAILABLE", "调度选择包含当前手牌之外的卡牌");
  }

  const player = state.players[envelope.actor];
  const selectedSet = new Set(selected);
  const retainedHand = player.hand.filter((id) => !selectedSet.has(id));
  let nextDeck = player.deck;
  let nextRandomState = state.randomState;
  let drawn: string[] = [];

  if (selected.length > 0) {
    const withReturnedAtBottom = [...player.deck, ...selected];
    drawn = withReturnedAtBottom.slice(0, selected.length);
    const shuffled = shuffleDeterministic(
      withReturnedAtBottom.slice(selected.length),
      state.randomState,
    );
    nextDeck = shuffled.items;
    nextRandomState = shuffled.state;
  }

  const nextPlayer: PlayerStateV2 = {
    ...player,
    hand: [...retainedHand, ...drawn],
    deck: [...nextDeck],
  };
  const nextRevision = state.revision + 1;
  const completed: [boolean, boolean] = [...state.flow.completed];
  completed[envelope.actor] = true;
  const nextActor = otherPlayerV2(envelope.actor);
  const allCompleted = completed[0] && completed[1];
  const players = replacePlayerV2(state.players, envelope.actor, nextPlayer);

  const nextState: GameStateV2 = allCompleted
    ? {
        ...state,
        revision: nextRevision,
        status: "playing",
        activePlayer: state.firstPlayer,
        turnNumber: 1,
        flow: { kind: "TURN_START", actor: state.firstPlayer },
        decision: null,
        players,
        randomState: nextRandomState,
      }
    : {
        ...state,
        revision: nextRevision,
        flow: { kind: "SETUP_MULLIGAN", actor: nextActor, completed },
        decision: createMulliganDecisionV2(nextActor, nextRevision, players[nextActor].hand, null),
        players,
        randomState: nextRandomState,
      };

  assertStateInvariantsV2(nextState);
  return {
    ok: true,
    state: nextState,
    stateHash: hashStateV2(nextState),
    events: [signalCardV2({ type: "MULLIGAN_SUBMITTED", actor: envelope.actor, replacedCount: selected.length }, { drawn, retained: retainedHand, returned: selected })],
  };
}
