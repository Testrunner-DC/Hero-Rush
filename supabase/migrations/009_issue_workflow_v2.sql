-- A ticket owns one bug hold. The existing retention predicate applies the
-- 336-hour grace period and combines all independent protection sources.
begin;
alter table public.match_issues_v2 add column progress jsonb not null
  default '{"version":0,"status":"open"}'
  check (progress->>'status' in ('open','assigned','retest','closed','merged')
    and (progress->>'status' = 'merged') = (progress ? 'mergedInto'));
alter table public.replay_reads_v2 add column copy jsonb;
create index match_issue_reporter on public.match_issues_v2 (reporter, created_at desc);
create index match_issue_parent on public.match_issues_v2 ((progress->>'mergedInto')) where progress ? 'mergedInto';
create index match_issue_status on public.match_issues_v2 ((progress->>'status'),created_at desc);
create index match_issue_card on public.match_issues_v2 ((issue->>'cardNo'),created_at desc);

create function public.sync_issue_hold_v2() returns trigger
language plpgsql security definer set search_path = public as $hold$
declare
  parent uuid;
  closed boolean;
  linked record;
begin
  if tg_op = 'UPDATE' then
    -- Concurrent changes to either end must not create a chain or cycle.
    perform pg_advisory_xact_lock(20702, 9);
    if (new.progress->>'version')::int <> (old.progress->>'version')::int + 1 then
      raise exception 'INVALID_ISSUE_VERSION';
    end if;
  end if;
  parent := (new.progress->>'mergedInto')::uuid;
  if parent is not null then
    if parent = new.id or exists (select 1 from match_issues_v2 where progress->>'mergedInto' = new.id::text)
      or not exists (select 1 from match_issues_v2 where id = parent and not (progress ? 'mergedInto')) then
      raise exception 'INVALID_ISSUE_MERGE';
    end if;
    select progress->>'status' = 'closed' into closed from match_issues_v2 where id = parent;
  else
    closed := new.progress->>'status' = 'closed';
  end if;
  for linked in
    select id, (issue->>'matchId')::uuid as game from match_issues_v2
    where id = new.id or (progress ? 'mergedInto' and progress->>'mergedInto' = new.id::text)
    order by game, id
  loop
    insert into match_replay_holds_v2(match_id, kind, reference, released_at)
      values (linked.game, 'bug', 'issue/' || linked.id, case when closed then now() end)
      on conflict(match_id,kind,reference) do update set released_at = excluded.released_at;
  end loop;
  return new;
end
$hold$;
revoke all on function public.sync_issue_hold_v2() from public, anon, authenticated, service_role;
create trigger match_issue_hold after insert or update of progress on public.match_issues_v2
  for each row execute function public.sync_issue_hold_v2();
grant update(progress) on public.match_issues_v2 to service_role;

-- Protect already submitted reports only when their archive still exists.
insert into public.match_replay_holds_v2(match_id, kind, reference)
select m.id, 'bug', 'issue/' || i.id
from public.match_issues_v2 i join public.matches m on m.id::text = i.issue->>'matchId'
where m.setup is not null and m.recovery_status <> 'quarantined';

CREATE OR REPLACE FUNCTION hero_rush_schema_preflight_v2()
RETURNS JSONB LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  WITH base AS (SELECT hero_rush_schema_preflight_base_v2() AS report),
    checks AS (
      SELECT to_regclass('public.match_replay_holds_v2') IS NOT NULL AS holds,
        to_regprocedure('public.run_match_replay_retention_v2(boolean,integer)') IS NOT NULL AS runner,
        to_regclass('public.match_issues_v2') IS NOT NULL AS issues,
        to_regclass('public.replay_reads_v2') IS NOT NULL AS reads,
        exists (select 1 from pg_trigger where tgname = 'match_issue_hold' and tgrelid = to_regclass('public.match_issues_v2') and tgenabled = 'O') AS workflow
    )
  SELECT report || jsonb_build_object(
    'ready', (report->>'ready')::BOOLEAN AND holds AND runner AND issues AND reads AND workflow,
    'tables', (report->'tables') || jsonb_build_object('match_replay_holds_v2', holds,
      'match_issues_v2', issues, 'replay_reads_v2', reads, 'issueProtection', workflow),
    'routines', (report->'routines') || jsonb_build_object('run_match_replay_retention_v2', runner)
  ) FROM base CROSS JOIN checks;
$$;
REVOKE ALL ON FUNCTION hero_rush_schema_preflight_v2() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION hero_rush_schema_preflight_v2() TO service_role;
commit;
