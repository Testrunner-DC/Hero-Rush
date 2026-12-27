import { createClient } from "@supabase/supabase-js";

const url = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const resumeSecret = process.env.BATTLE_RESUME_TOKEN_SECRET ?? "";

const localChecks = [
  ["SUPABASE_URL", Boolean(url)],
  ["SUPABASE_SERVICE_ROLE_KEY", Boolean(serviceRoleKey)],
  ["BATTLE_RESUME_TOKEN_SECRET >= 32 bytes", Buffer.byteLength(resumeSecret, "utf8") >= 32],
];
for (const [name, ok] of localChecks) console.log(`${ok ? "PASS" : "FAIL"} ${name}`);
if (localChecks.some(([, ok]) => !ok)) {
  console.error("Production database preflight stopped before network access; required environment is incomplete.");
  process.exitCode = 2;
} else {
  const client = createClient(url, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await client.rpc("hero_rush_schema_preflight_v2");
  if (error) {
    console.error(`Database schema preflight failed: ${error.message}`);
    process.exitCode = 2;
  } else {
    const report = Array.isArray(data) ? data[0] : data;
    console.log(JSON.stringify(report, null, 2));
    if (!report?.ready) process.exitCode = 2;
  }
}
