import { previewAccounts } from "./preview_account.mjs";
import { loadEnv } from "vite";
import { randomUUID } from "node:crypto";
import { createServer as createViteServer } from "vite";
import { createGameServer } from "../server/dist/index.js";
import { InMemoryMatchStoreV2 } from "../server/dist/store/matchStoreV2.js";

const host = "127.0.0.1";
const port = 5177;
const origin = `http://${host}:${port}`;
process.env.ALLOWED_ORIGINS = origin;
process.env.BATTLE_V2_ENFORCE_CARD_POOL = "true";
process.env.VITE_BATTLE_V2_WS_URL = `ws://${host}:${port}/ws/`;

const env = loadEnv("development", process.cwd());
const accounts = env.VITE_SUPABASE_URL || env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_URL
  ? null : previewAccounts(origin);
let vite;
const game = await createGameServer({
  host,
  port,
  enableBattleV2: true,
  identityVerifier: accounts?.identityVerifier,
  storeV2: new InMemoryMatchStoreV2(),
  webHandler(request, response) {
    if (accounts && request.url?.startsWith("/__preview/")) return accounts.serve(request, response);
    if (vite) return vite.middlewares(request, response);
    response.writeHead(503, { "Retry-After": "1" });
    response.end();
  },
}).catch((error) => {
  if (error.code !== "EADDRINUSE") throw error;
  console.error(`${origin} 已被占用，未另开预览。`);
  process.exit(1);
});

try {
  if (accounts) {
    process.env.VITE_SUPABASE_URL = origin + "/__preview";
    process.env.VITE_SUPABASE_ANON_KEY = "preview-only";
    process.env.VITE_LOCAL_ACCOUNT = randomUUID();
  }
  vite = await createViteServer({
    server: {
      host, port, strictPort: true, open: false, middlewareMode: true,
      hmr: { server: game.httpServer },
    },
  });
} catch (error) {
  await game.close();
  throw error;
}

console.log(`HeroRushArena · ${origin}/battle`);
async function shutdown() {
  await vite.close();
  await game.close();
}
process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
