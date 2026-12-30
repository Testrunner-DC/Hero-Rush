import { previewAccounts } from "./preview_account.mjs";
import { loadEnv } from "vite";
import { randomUUID } from "node:crypto";
import { createServer as createViteServer } from "vite";
import { createGameServer } from "../server/dist/index.js";
import { InMemoryMatchStoreV2 } from "../server/dist/store/matchStoreV2.js";

const host = "127.0.0.1";
const port = Number(process.env.HRA_PREVIEW_PORT ?? 5177);
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw Error("Invalid local preview port");
const origin = `http://${host}:${port}`;
process.env.ALLOWED_ORIGINS = origin;
process.env.BATTLE_V2_ENFORCE_CARD_POOL = "true";
process.env.BATTLE_PUBLIC_SPECTATING = "true";
process.env.VITE_BATTLE_V2_WS_URL = `ws://${host}:${port}/ws/`;

// Match local admin sign-in without importing external database credentials into the preview.
const admin = loadEnv("development", "server", ["ADMIN_USERNAME", "ADMIN_PASSWORD_SCRYPT"]);
for (const key of ["ADMIN_USERNAME", "ADMIN_PASSWORD_SCRYPT"]) {
  if (admin[key]) process.env[key] ??= admin[key];
}
const env = loadEnv("development", process.cwd());
const accounts = env.VITE_SUPABASE_URL || env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || process.env.VITE_SUPABASE_ANON_KEY
  ? null : previewAccounts(origin);
let vite;
const samples = accounts && process.env.HRA_PREVIEW_SKIP_EXAMPLES !== "1" ? await import("./preview_examples.mjs") : null;
const storeV2 = samples ? samples.sampleHistory(InMemoryMatchStoreV2) : new InMemoryMatchStoreV2();
accounts?.attachSocial(storeV2);
const pools = new Map();
let stopSamples;
const trialArt=accounts?await import("./audit_reward_prints.mjs")
  .then(async m=>(await m.auditRewardPrints()).review.map(c=>c.id))
  .catch(()=>{console.warn("Trial art unavailable: check local assets");return [];}):undefined;
const game = await createGameServer({
  trialArt,previewCredit:!!accounts,previewAdmin:accounts?.adminAuth,
  host,
  port,
  enableBattleV2: true,
  identityVerifier: accounts?.identityVerifier,
  rewardEligible:accounts ? id=>id===accounts.player("preview").id||id===accounts.player("rival").id : undefined,
  matchmakingPool:accounts ? id=>pools.get(id)??"human" : undefined,
  storeV2,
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
    stopSamples = await samples?.previewExamples({game, origin, accounts, storeV2, pools});
    process.env.VITE_SUPABASE_URL = origin + "/__preview";
    process.env.VITE_SUPABASE_ANON_KEY = "preview-only";
    process.env.VITE_LOCAL_ACCOUNT = randomUUID();
    process.env.VITE_REWARDS_SHADOW = process.env.HRA_REWARDS_SHADOW==="false"?"false":"true";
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
  stopSamples?.();
  await vite.close();
  await game.close();
}
process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
