export type OperationalLevelV2 = "info" | "warn" | "error";
export type OperationalContextV2 = Record<string, string | number | boolean | null | undefined>;

export interface OperationalIncidentV2 {
  timestamp: string;
  level: OperationalLevelV2;
  event: string;
  context: Record<string, string | number | boolean | null>;
}

interface ObservationV2 {
  count: number;
  sum: number;
  max: number;
}

export interface OperationalSnapshotV2 {
  schemaVersion: 1;
  generatedAt: string;
  counters: Record<string, number>;
  gauges: Record<string, number>;
  observations: Record<string, ObservationV2 & { average: number }>;
  recentIncidents: OperationalIncidentV2[];
}

export class OperationalTelemetryV2 {
  private readonly counters = new Map<string, number>();
  private readonly gauges = new Map<string, number>();
  private readonly observations = new Map<string, ObservationV2>();
  private readonly incidents: OperationalIncidentV2[] = [];

  constructor(private readonly sink: (line: string) => void = defaultSink) {}

  increment(name: string, value = 1): void {
    this.counters.set(name, (this.counters.get(name) ?? 0) + value);
  }

  setGauge(name: string, value: number): void {
    this.gauges.set(name, value);
  }

  observe(name: string, value: number): void {
    const current = this.observations.get(name) ?? { count: 0, sum: 0, max: 0 };
    current.count += 1;
    current.sum += value;
    current.max = Math.max(current.max, value);
    this.observations.set(name, current);
  }

  event(level: OperationalLevelV2, event: string, context: OperationalContextV2 = {}): void {
    const safeContext = Object.fromEntries(
      Object.entries(context)
        .filter(([, value]) => value !== undefined)
        .map(([key, value]) => [key, value ?? null]),
    ) as Record<string, string | number | boolean | null>;
    const incident: OperationalIncidentV2 = {
      timestamp: new Date().toISOString(),
      level,
      event,
      context: safeContext,
    };
    this.increment(`events.${event}`);
    if (level !== "info") {
      this.incidents.push(incident);
      if (this.incidents.length > 100) this.incidents.shift();
    }
    this.sink(JSON.stringify({ schemaVersion: 1, ...incident }));
  }

  snapshot(): OperationalSnapshotV2 {
    return {
      schemaVersion: 1,
      generatedAt: new Date().toISOString(),
      counters: Object.fromEntries([...this.counters.entries()].sort()),
      gauges: Object.fromEntries([...this.gauges.entries()].sort()),
      observations: Object.fromEntries([...this.observations.entries()].sort().map(([name, value]) => [
        name,
        { ...value, average: value.count === 0 ? 0 : value.sum / value.count },
      ])),
      recentIncidents: structuredClone(this.incidents),
    };
  }
}

function defaultSink(line: string): void {
  if (process.env.NODE_ENV !== "test" && process.env.HERO_RUSH_LOG_SILENT !== "true") console.log(line);
}
