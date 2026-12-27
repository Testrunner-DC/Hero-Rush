import { afterEach, expect, it, vi } from "vitest";
import { SupabaseMatchStoreV2 } from "../src/store/supabaseMatchStoreV2.js";

afterEach(() => vi.unstubAllGlobals());

it("bounds the PostgREST query before fetching facts, including a tie at the end of a page", async () => {
  const requests: URL[] = [];
  vi.stubGlobal("fetch", async (request: RequestInfo | URL) => {
    requests.push(new URL(request instanceof Request ? request.url : request.toString()));
    return Response.json([]);
  });
  const store = new SupabaseMatchStoreV2("https://test.invalid", "test-only");
  const before = { finishedAt: "2026-12-15T00:00:00.123Z", matchId: "00000000-0000-4000-8000-000000000002" };
  await store.loadMatchFacts({ userId: "player-1", limit: 21, before });
  const query = requests[0].searchParams;
  expect(query.get("limit")).toBe("21");
  expect(query.get("order")).toBe("finished_at.desc,match_id.desc");
  expect(query.get("fact")).toBe('cs.{"players":[{"userId":"player-1"}]}');
  expect(query.get("or")).toBe(`(finished_at.lt.${before.finishedAt},and(finished_at.eq.${before.finishedAt},match_id.lt.${before.matchId}))`);
  await store.loadMatchFacts({ limit: 21, before: { finishedAt: before.finishedAt } });
  expect(requests[1].searchParams.get("finished_at")).toBe("lt." + before.finishedAt);
  expect(requests[1].searchParams.has("or")).toBe(false);
});
