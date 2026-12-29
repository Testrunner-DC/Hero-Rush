-- Tickets outlive the replay. No snapshots, deck lists or event payloads.
begin;
create table public.match_issues_v2 (
  id uuid primary key,
  reporter text not null,
  request_id uuid not null,
  issue jsonb not null check (issue ? 'matchId' and issue ? 'id' and issue->>'id' = id::text),
  created_at timestamptz not null default now(),
  unique (reporter, request_id)
);
create index match_issues_recent on public.match_issues_v2 (created_at desc);
create index match_issues_by_match on public.match_issues_v2 ((issue->>'matchId'), created_at desc);
create table public.replay_reads_v2 (
  id uuid primary key default gen_random_uuid(),
  match_id text not null,
  role text not null check (role in ('referee', 'admin')),
  viewer text not null,
  read_at timestamptz not null
);
alter table public.match_issues_v2 enable row level security;
alter table public.replay_reads_v2 enable row level security;
revoke all on public.match_issues_v2, public.replay_reads_v2 from public, anon, authenticated, service_role;
grant select, insert on public.match_issues_v2 to service_role;
grant insert on public.replay_reads_v2 to service_role;
CREATE OR REPLACE FUNCTION hero_rush_schema_preflight_v2()
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  WITH base AS (SELECT hero_rush_schema_preflight_base_v2() AS report),
    checks AS (
      SELECT to_regclass('public.match_replay_holds_v2') IS NOT NULL AS holds,
        to_regprocedure('public.run_match_replay_retention_v2(boolean,integer)') IS NOT NULL AS runner,
        to_regclass('public.match_issues_v2') IS NOT NULL AS issues,
        to_regclass('public.replay_reads_v2') IS NOT NULL AS reads
    )
  SELECT report || jsonb_build_object(
    'ready', (report->>'ready')::BOOLEAN AND holds AND runner AND issues AND reads,
    'tables', (report->'tables') || jsonb_build_object('match_replay_holds_v2', holds,
      'match_issues_v2', issues, 'replay_reads_v2', reads),
    'routines', (report->'routines') || jsonb_build_object('run_match_replay_retention_v2', runner)
  ) FROM base CROSS JOIN checks;
$$;
REVOKE ALL ON FUNCTION hero_rush_schema_preflight_v2() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION hero_rush_schema_preflight_v2() TO service_role;
commit;
