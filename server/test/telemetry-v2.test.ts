import { describe, expect, it } from "vitest";
import { OperationalTelemetryV2 } from "../src/operations/telemetryV2.js";

describe("P9 operational telemetry", () => {
  it("exports bounded counters, observations and incidents", () => {
    const lines: string[] = [];
    const telemetry = new OperationalTelemetryV2((line) => lines.push(line));
    telemetry.increment("commands.accepted", 2);
    telemetry.setGauge("websocket.active_connections", 3);
    telemetry.observe("commands.duration_ms", 4);
    telemetry.observe("commands.duration_ms", 8);
    telemetry.event("warn", "match.frozen", { matchId: "m-1", reason: "persistence" });

    expect(telemetry.snapshot()).toMatchObject({
      schemaVersion: 1,
      counters: { "commands.accepted": 2, "events.match.frozen": 1 },
      gauges: { "websocket.active_connections": 3 },
      observations: { "commands.duration_ms": { count: 2, sum: 12, max: 8, average: 6 } },
      recentIncidents: [{ event: "match.frozen", context: { matchId: "m-1", reason: "persistence" } }],
    });
    expect(JSON.parse(lines[0])).not.toHaveProperty("token");
  });
});
