import type { MatchOutboxEventV2 } from "./matchFactsV2.js";
import type { MatchPersistencePortV2 } from "../ports/matchPersistencePortV2.js";

export type MatchSettlementHandlerV2 = (event: MatchOutboxEventV2) => Promise<void>;

export async function processMatchOutboxV2(
  persistence: MatchPersistencePortV2,
  handler: MatchSettlementHandlerV2,
  limit = 50,
): Promise<{ processed: number; failed: number }> {
  const pending = await persistence.loadPendingOutbox(limit);
  let processed = 0;
  let failed = 0;
  for (const item of pending) {
    try {
      await handler(item.event);
      await persistence.markOutboxProcessed(item.event.eventId);
      processed += 1;
    } catch {
      failed += 1;
    }
  }
  return { processed, failed };
}
