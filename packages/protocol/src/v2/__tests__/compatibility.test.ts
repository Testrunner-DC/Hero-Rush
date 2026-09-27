import { describe, expect, it } from "vitest";
import {
  ClientMessageV2Schema,
  EVENT_SCHEMA_VERSION_V2,
  PROTOCOL_COMPATIBILITY_V2,
  PROTOCOL_VERSION_V2,
  ServerMessageV2Schema,
  STATE_SCHEMA_VERSION_V2,
} from "../messages";

const state = {
  matchId: "match-1",
  rulesetVersion: "1.02",
  engineVersion: "test-engine",
  revision: 0,
  stateHash: "0123456789abcdef",
  status: "setup",
  viewer: 0,
  flow: { kind: "MULLIGAN", actor: 0 },
  players: [{ hand: [] }, { hand: [] }],
};

describe("V2 protocol compatibility matrix", () => {
  it("rejects old client protocol versions at the ingress schema", () => {
    const result = ClientMessageV2Schema.safeParse({
      type: "PING_V2",
      protocolVersion: 1,
    });
    expect(result.success).toBe(false);
    expect(PROTOCOL_COMPATIBILITY_V2.acceptedClientProtocolVersions).toEqual([PROTOCOL_VERSION_V2]);
  });

  it("accepts additive fields from a current client", () => {
    const result = ClientMessageV2Schema.safeParse({
      type: "PING_V2",
      protocolVersion: PROTOCOL_VERSION_V2,
      futureOptionalField: "ignored",
    });
    expect(result.success).toBe(true);
  });

  it("accepts legacy unversioned server payloads during the P2 migration window", () => {
    const result = ServerMessageV2Schema.safeParse({
      type: "MATCH_FOUND_V2",
      protocolVersion: PROTOCOL_VERSION_V2,
      matchId: "match-1",
      seat: 0,
      opponentName: "opponent",
      revision: 0,
      stateHash: "0123456789abcdef",
      state,
    });
    expect(result.success).toBe(true);
    expect(PROTOCOL_COMPATIBILITY_V2.acceptsUnversionedServerPayloads).toBe(true);
  });

  it("validates emitted state and event schema versions and structural envelopes", () => {
    const result = ServerMessageV2Schema.safeParse({
      type: "STATE_UPDATED_V2",
      protocolVersion: PROTOCOL_VERSION_V2,
      matchId: "match-1",
      revision: 0,
      stateHash: "0123456789abcdef",
      stateSchemaVersion: STATE_SCHEMA_VERSION_V2,
      eventSchemaVersion: EVENT_SCHEMA_VERSION_V2,
      state,
      events: [{ type: "TURN_STARTED", actor: 0 }],
    });
    expect(result.success).toBe(true);

    const malformed = ServerMessageV2Schema.safeParse({
      type: "STATE_UPDATED_V2",
      protocolVersion: PROTOCOL_VERSION_V2,
      matchId: "match-1",
      revision: 0,
      stateHash: "0123456789abcdef",
      stateSchemaVersion: STATE_SCHEMA_VERSION_V2,
      eventSchemaVersion: EVENT_SCHEMA_VERSION_V2,
      state: { arbitrary: true },
      events: [{ arbitrary: true }],
    });
    expect(malformed.success).toBe(false);
  });
});
