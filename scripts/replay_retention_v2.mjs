import { createClient } from "@supabase/supabase-js";
import { parseArgs } from "node:util";

const { values } = parseArgs({
  options: {
    apply: { type: "boolean", default: false },
    limit: { type: "string", default: "50" },
    "expect-origin": { type: "string" },
  },
});

try {
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be supplied by the operator.");
  }
  const endpoint = new URL(process.env.SUPABASE_URL);
  if (endpoint.pathname !== "/" || endpoint.search || endpoint.hash || endpoint.username || endpoint.password
    || (endpoint.protocol !== "https:" && !(endpoint.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(endpoint.hostname)))) {
    throw new Error("SUPABASE_URL must identify the database API origin.");
  }
  const limit = Number(values.limit);
  if (!Number.isInteger(limit) || limit < 1 || limit > 200) throw new Error("--limit must be an integer between 1 and 200.");
  if (values.apply && values["expect-origin"] !== endpoint.origin) {
    throw new Error("Apply requires --expect-origin matching the exact SUPABASE_URL origin.");
  }
  const client = createClient(endpoint.origin, process.env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: (input, init) => fetch(input, { ...init, redirect: "error", signal: AbortSignal.timeout(45_000) }) },
  });
  const { data, error } = await client.rpc("run_match_replay_retention_v2", { p_apply: values.apply, p_limit: limit });
  if (error) throw new Error(error.message);
  if (!Array.isArray(data) || data.some(row => row.pruned !== values.apply)) throw new Error("Unexpected retention response.");
  console.log(JSON.stringify({
    origin: endpoint.origin, action: values.apply ? "apply" : "preview", count: data.length,
    morePossible: data.length === limit, matches: data,
  }, null, 2));
} catch (error) {
  console.error("Replay retention stopped:", error.message);
  process.exitCode = 1;
}
