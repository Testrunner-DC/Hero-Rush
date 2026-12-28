import { assertStateInvariantsV2 } from "../invariants";
import type { CommandErrorCodeV2, CommandResultV2, GameEventV2, GameStateV2, PlayerIndex, PlayerStateV2 } from "../model";
import { hashStateV2 } from "../stateHash";
import { refreshValueSourcesV2 } from "../effects/index";

export function rejectV2(
  state: GameStateV2,
  code: CommandErrorCodeV2,
  message: string,
): CommandResultV2 {
  return {
    ok: false,
    code,
    message,
    currentRevision: state.revision,
    stateHash: hashStateV2(state),
  };
}

export function rejectTriggerLoopV2(state: GameStateV2): CommandResultV2 {
  return rejectV2(state, "EFFECT_LOOP_LIMIT", "效果触发链超过安全上限，对局未接受该命令");
}

export function replacePlayerV2(
  players: GameStateV2["players"],
  actor: PlayerIndex,
  player: PlayerStateV2,
): GameStateV2["players"] {
  return actor === 0 ? [player, players[1]] : [players[0], player];
}

export function successV2(state: GameStateV2, events: GameEventV2[]): CommandResultV2 {
  state = refreshValueSourcesV2(state);
  assertStateInvariantsV2(state);
  return { ok: true, state, stateHash: hashStateV2(state), events };
}
