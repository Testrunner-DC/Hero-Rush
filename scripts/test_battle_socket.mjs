// Browser tests use the one existing UI and an ephemeral, isolated WS fixture.
// No Vite instance, external storage, credentials or public network access.
import { createGameServer } from "../server/dist/index.js";
import { InMemoryMatchStoreV2 } from "../server/dist/store/matchStoreV2.js";
import { RULESET_VERSION_V2, ENGINE_VERSION_V2 } from "../packages/game-core/dist/index.js";
import assert from "node:assert/strict";

export async function testBattleSocket(identityVerifier,observer) {
  process.env.ALLOWED_ORIGINS = "http://127.0.0.1:5177";
  process.env.BATTLE_V2_ENFORCE_CARD_POOL = "true";
  const storeV2 = new InMemoryMatchStoreV2();
  const server = await createGameServer({
    host: "127.0.0.1", port: 0, enableBattleV2: true, storeV2,
    identityVerifier: identityVerifier ?? {async verify(token,connection) {
      if(!token) return {userId:"guest:"+connection,authenticated:false};
      if(observer && token===observer.token) return {userId:"fixture:spectator",authenticated:true,displayName:observer.name};
      const response=await fetch("http://127.0.0.1:5177/__preview/auth/v1/user",
        {headers:{Authorization:"Bearer "+token},redirect:"error"});
      if (!response.ok) throw Error("Unknown local player");
      const user=await response.json();
      return {userId:user.id,authenticated:true,displayName:user.user_metadata.nickname};
    }},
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
    storeV2,
    origin: "ws://" + base,
    close: () => server.close(),
    async connect(context, { routed = true } = {}) {
      // Redirect the local game socket at the browser boundary. Leave Vite HMR,
      // the real URL resolver and native message/close semantics intact.
      await context.addInitScript(({ target, routed }) => {
        // Native multi-window tests need the override on the very first popup
        // connection. Practice tests intercept frames, so wrap Playwright's
        // socket after its init script but before the app's deferred modules.
        function install() {
          const NativeSocket = window.WebSocket;
          window.WebSocket = new Proxy(NativeSocket, {
            construct(Socket, args, newTarget) {
              if (String(args[0]) === "ws://127.0.0.1:5177/ws/") args[0] = target;
              return Reflect.construct(Socket, args, newTarget);
            },
          });
        }
        if (routed) document.addEventListener("readystatechange", install, { once: true });
        else install();
      }, { target: "ws://" + base + "/ws/", routed });
    },
  };
}
