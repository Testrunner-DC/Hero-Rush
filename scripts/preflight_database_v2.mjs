import { createClient } from "@supabase/supabase-js";

const url = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const resumeSecret = process.env.BATTLE_RESUME_TOKEN_SECRET ?? "";

const localChecks = [
  ["SUPABASE_ANON_KEY",Boolean(process.env.SUPABASE_ANON_KEY??process.env.VITE_SUPABASE_ANON_KEY)],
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
    if (!report?.ready || report?.tables?.issueProtection !== true || report?.tables?.generalFeedback !== true || report?.routines?.take_recovery_v2 !== true
      || !report.tables.deck_engagement || !report.routines.deck_report
      || !report.tables.ranked_review || !report.routines.rank_counted
      || !report.tables.reward_shadow_v2 || !report.tables.reward_ledger_v2 || !report.routines.settle_reward_shadow_v2
      || !report.tables.tournaments || !report.routines.save_event_v2
      || !report.tables.social_messages || !report.routines.social_v2
      || !report.tables.print_access || !report.routines.print_allowed
      || !report.tables.account_recovery_v2 || !report.tables.access_audit_v2 || !report.tables.site_operations_v2 || !report.tables.match_maintenance_v2) process.exitCode = 2;
  }
}
