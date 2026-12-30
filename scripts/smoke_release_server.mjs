// Loopback-only release probe. Never open production storage or resume existing games.
import {randomBytes} from "node:crypto";
import {createGameServer} from "../server/dist/index.js";
import {InMemoryMatchStoreV2} from "../server/dist/store/matchStoreV2.js";

if (process.env.NODE_ENV!=="production" || process.env.HOST!=="127.0.0.1" ||
  Object.keys(process.env).some(k=>/^(VITE_|SUPABASE_|ADMIN_|BATTLE_RESUME_)/.test(k))) {
  throw Error("Release probe requires an isolated loopback environment");
}
const app=await createGameServer({
  host:"127.0.0.1",storeV2:new InMemoryMatchStoreV2(),resumeTokenSecret:randomBytes(32).toString("hex"),
});
process.once("SIGTERM",async()=>{await app.close();process.exit(0);});
