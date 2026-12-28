// Browser tests use the one existing UI and an ephemeral, isolated WS fixture.
// No Vite instance, external storage, credentials or public network access.
import { createGameServer } from "../server/dist/index.js";
import { InMemoryMatchStoreV2 } from "../server/dist/store/matchStoreV2.js";
import { RULESET_VERSION_V2, ENGINE_VERSION_V2 } from "../packages/game-core/dist/index.js";
import assert from "node:assert/strict";

export async function testBattleSocket() {
  process.env.ALLOWED_ORIGINS = "http://127.0.0.1:5177";
  process.env.BATTLE_V2_ENFORCE_CARD_POOL = "true";
  const server = await createGameServer({
    host: "127.0.0.1", port: 0, enableBattleV2: true, storeV2: new InMemoryMatchStoreV2(),
  });
  const base = "127.0.0.1:" + server.port;
  try {
    const health = await (await fetch("http://" + base + "/api/health")).json();
    assert.equal(health.rulesetVersion, RULESET_VERSION_V2);
    assert.equal(health.release.versions.engineVersion, ENGINE_VERSION_V2);
    console.log("Testing isolated local WS", health.rulesetVersion, health.release.versions.engineVersion);
  } catch (error) {
    await server.close();
    throw error;
  }
  return {
    origin: "ws://" + base,
    close: () => server.close(),
    async connect(context) {
      await context.route(/\/src\/transport\/websocket\/battleV2WebSocket\.ts(?:\?.*)?$/, async route => {
        const response = await route.fetch({ maxRedirects: 0 });
        const body = await response.text();
        assert.ok(body.includes("ws://127.0.0.1:5177/ws/"));
        await route.fulfill({ response, body: body.replaceAll("ws://127.0.0.1:5177/ws/", "ws://" + base + "/ws/") });
      });
    },
  };
}
