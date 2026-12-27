import { afterEach, describe, expect, it } from "vitest";
import type { CardDatabase } from "@hero-rush/game-core";
import { createGameServer } from "../src/index.js";
import type { IdentityVerifierV2 } from "../src/auth/supabaseAuth.js";
import { InMemoryMatchStoreV2 } from "../src/store/matchStoreV2.js";
import type { MatchFactV2 } from "../src/facts/matchFactsV2.js";

const emptyCatalog: CardDatabase = {
  total_cards: 0,
  total_variants: 0,
  packages: [],
  attributes: {},
  rarities: {},
  cards: [],
  card_groups: {},
};

const fact: MatchFactV2 = {
  schemaVersion: 1,
  matchId: "00000000-0000-4000-8000-000000000001",
  mode: "casual",
  rulesetVersion: "1.02",
  engineVersion: "test",
  cardDataVersion: "test",
  players: [
    { seat: 0, userId: "player-0", displayName: "Alpha", firstPlayer: true, deckSnapshot: { mainDeck: ["secret-a"], rushDeck: [] }, deckHash: "a" },
    { seat: 1, userId: "player-1", displayName: "Beta", firstPlayer: false, deckSnapshot: { mainDeck: ["secret-b"], rushDeck: [] }, deckHash: "b" },
  ],
  winnerSeat: 0,
  finishReason: "surrender",
  finalRevision: 4,
  finalStateHash: "1234567890abcdef",
  turnCount: 1,
  acceptedCommandCount: 4,
  cardUsage: [],
  finishedAt: "2026-09-27T01:00:00.000Z",
};

describe("P10 replay HTTP API", () => {
  let server: Awaited<ReturnType<typeof createGameServer>> | null = null;

  afterEach(async () => {
    await server?.close();
    server = null;
  });

  it("requires an authenticated identity and lists only the player's sanitized facts", async () => {
    const store = new InMemoryMatchStoreV2();
    store.facts.set(fact.matchId, structuredClone(fact));
    const identityVerifier: IdentityVerifierV2 = {
      async verify(accessToken) {
        if (!accessToken) throw new Error("missing");
        return { userId: accessToken, authenticated: true };
      },
    };
    server = await createGameServer({
      port: 0,
      host: "127.0.0.1",
      catalog: emptyCatalog,
      storeV2: store,
      enableBattleV2: true,
      identityVerifier,
    });

    const denied = await fetch(`http://127.0.0.1:${server.port}/api/replays`);
    expect(denied.status).toBe(401);

    const response = await fetch(`http://127.0.0.1:${server.port}/api/replays`, {
      headers: { Authorization: "Bearer player-0" },
    });
    const body = await response.json() as any;
    expect(response.status).toBe(200);
    expect(body.items).toEqual([expect.objectContaining({ matchId: fact.matchId, viewerSeat: 0, winnerSeat: 0 })]);
    expect(body.items[0].viewerDeckKey).toBe("a");
    expect(body.items[0].players[1]).not.toHaveProperty("deckHash");
    expect(JSON.stringify(body)).not.toContain("secret-b");
    expect(JSON.stringify(body)).not.toContain("secret-a");
    expect(JSON.stringify(body)).not.toContain("player-1");

    const outsider = await fetch(`http://127.0.0.1:${server.port}/api/replays`, {
      headers: { Authorization: "Bearer outsider" },
    });
    expect((await outsider.json() as any).items).toEqual([]);
  });

  it("uses the match ID to break timestamp ties, without leaking other players' rows", async () => {
    const store = new InMemoryMatchStoreV2();
    for (const suffix of ["2", "4", "1", "3"]) {
      const row = structuredClone(fact);
      row.matchId = fact.matchId.slice(0, -1) + suffix;
      if (suffix === "3") row.players[0].userId = "unrelated";
      if (suffix === "1") row.finishedAt = "2026-09-26T00:00:00.000Z";
      store.facts.set(row.matchId, row);
    }
    server = await createGameServer({
      port: 0, host: "127.0.0.1", catalog: emptyCatalog, storeV2: store, enableBattleV2: true,
      identityVerifier: { async verify() { return { userId: "player-0", authenticated: true }; } },
    });
    const get = (before = "") => fetch(`http://127.0.0.1:${server!.port}/api/replays?limit=1` +
      (before ? "&before=" + encodeURIComponent(before) : ""), { headers: { Authorization: "Bearer player-0" } });
    let cursor = "";
    for (const suffix of ["4", "2", "1"]) {
      const page = await (await get(cursor)).json() as any;
      expect(page.items).toHaveLength(1);
      expect(page.items[0].matchId).toBe(fact.matchId.slice(0, -1) + suffix);
      cursor = page.nextBefore;
    }
    expect(cursor).toBeNull();
    expect((await (await get(fact.finishedAt)).json() as any).items[0].matchId).toBe(fact.matchId);
    for (const invalid of ["garbage", "2026-02-30T00:00:00.000Z", fact.finishedAt + "~bad"]) {
      expect((await get(invalid)).status).toBe(400);
    }
  });
});
