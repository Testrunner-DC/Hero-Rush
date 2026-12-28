import type { GameEventV2, GameStateV2, PlayerIndex } from "@hero-rush/game-core";
import { EVENT_SCHEMA_VERSION_V2, STATE_SCHEMA_VERSION_V2 } from "@hero-rush/protocol";
import type { KernelPortV2 } from "../ports/kernelPortV2.js";
import { playerEventsV2, publicReplayEventsV2 } from "./receiverEventsV2.js";

type RoomViewpoint = "public" | "referee";
type Projection = Pick<KernelPortV2, "project" | "projectObserver">;

function revisionFields(state: GameStateV2, stateHash: string) {
  return { revision: state.revision, stateHash, stateSchemaVersion: STATE_SCHEMA_VERSION_V2 };
}

// Initial and resumed connections get a snapshot only. Updates must filter
// events for exactly the same recipient as the projected state.
export function playerSnapshotV2(kernel: Projection, state: GameStateV2, stateHash: string, seat: PlayerIndex) {
  return { ...revisionFields(state, stateHash), state: kernel.project(state, seat, stateHash) };
}

export function playerUpdateV2(kernel: Projection, state: GameStateV2, stateHash: string, seat: PlayerIndex, events: GameEventV2[]) {
  return {
    ...playerSnapshotV2(kernel, state, stateHash, seat),
    eventSchemaVersion: EVENT_SCHEMA_VERSION_V2,
    events: playerEventsV2(events, seat, state),
  };
}

export function observerSnapshotV2(kernel: Projection, state: GameStateV2, stateHash: string, viewpoint: RoomViewpoint) {
  return { viewpoint, ...revisionFields(state, stateHash), state: kernel.projectObserver(state, viewpoint, stateHash) };
}

export function observerUpdateV2(kernel: Projection, state: GameStateV2, stateHash: string, viewpoint: RoomViewpoint, events: GameEventV2[]) {
  return {
    ...observerSnapshotV2(kernel, state, stateHash, viewpoint),
    eventSchemaVersion: EVENT_SCHEMA_VERSION_V2,
    events: viewpoint === "referee" ? events : publicReplayEventsV2(events, state),
  };
}
