import {
  createGameV2,
  executeAuthoritativeCommandV2,
  hashStateV2,
  projectBattleViewV2,
  projectObserverBattleViewV2,
  type BattleViewV2,
  type ObserverBattleViewV2,
  type ObserverViewpointV2,
  type CommandEnvelopeV2,
  type CommandResultV2,
  type CreateGameInputV2,
  type GameStateV2,
  type PlayerIndex,
} from "@hero-rush/game-core";

export interface KernelPortV2 {
  create(input: CreateGameInputV2): GameStateV2;
  execute(state: GameStateV2, envelope: CommandEnvelopeV2): CommandResultV2;
  hash(state: GameStateV2): string;
  project(state: GameStateV2, viewer: PlayerIndex, stateHash: string): BattleViewV2;
  projectObserver(state: GameStateV2, viewer: ObserverViewpointV2, stateHash: string): ObserverBattleViewV2;
  checkpoint(state: GameStateV2): GameStateV2;
}

export class GameCoreKernelPortV2 implements KernelPortV2 {
  create(input: CreateGameInputV2): GameStateV2 {
    return createGameV2(input);
  }

  execute(state: GameStateV2, envelope: CommandEnvelopeV2): CommandResultV2 {
    return executeAuthoritativeCommandV2(state, envelope);
  }

  hash(state: GameStateV2): string {
    return hashStateV2(state);
  }

  project(state: GameStateV2, viewer: PlayerIndex, stateHash: string): BattleViewV2 {
    return projectBattleViewV2(state, viewer, stateHash);
  }

  projectObserver(state: GameStateV2, viewer: ObserverViewpointV2, stateHash: string): ObserverBattleViewV2 {
    return projectObserverBattleViewV2(state, viewer, stateHash);
  }

  checkpoint(state: GameStateV2): GameStateV2 {
    return structuredClone(state);
  }
}
