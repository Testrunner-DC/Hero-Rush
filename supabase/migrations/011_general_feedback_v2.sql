begin;

alter table public.match_issues_v2 drop constraint match_issues_v2_check;
alter table public.match_issues_v2 add constraint issue_context_v2 check (
  (issue->>'id' = id::text) is true and (
    (jsonb_typeof(issue->'matchId') = 'string' and not (issue ? 'category')) is true
    or (not (issue ? 'matchId') and issue->>'category' in ('battle','cards','decks','account','interface','other')
      and jsonb_typeof(issue->'page') = 'string' and jsonb_typeof(issue->'description') = 'string') is true
  )
);

-- General tickets share the workflow. Only match tickets own replay holds.
create or replace function public.sync_issue_hold_v2() returns trigger
language plpgsql security definer set search_path = public as $hold$
declare
  parent uuid;
  closed boolean;
  linked record;
begin
  if tg_op = 'UPDATE' then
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
    where issue ? 'matchId' and (id = new.id or progress->>'mergedInto' = new.id::text)
    order by game, id
  loop
    insert into match_replay_holds_v2(match_id, kind, reference, released_at)
      values (linked.game, 'bug', 'issue/' || linked.id, case when closed then now() end)
      on conflict(match_id,kind,reference) do update set released_at = excluded.released_at;
  end loop;
  return new;
end
$hold$;

alter function public.hero_rush_schema_preflight_v2() rename to hero_rush_schema_preflight_account_v2;
revoke all on function public.hero_rush_schema_preflight_account_v2() from service_role;
create function public.hero_rush_schema_preflight_v2()
returns jsonb language sql security definer set search_path=public as $$
  with base as (select hero_rush_schema_preflight_account_v2() as r),
  checks as (select exists (select 1 from pg_constraint where conname = 'issue_context_v2'
    and conrelid = to_regclass('public.match_issues_v2') and convalidated) as general_feedback)
  select r || jsonb_build_object('ready',(r->>'ready')::boolean and general_feedback,
    'tables',(r->'tables') || jsonb_build_object('generalFeedback',general_feedback)) from base cross join checks
$$;
revoke all on function public.hero_rush_schema_preflight_v2() from public,anon,authenticated;
grant execute on function public.hero_rush_schema_preflight_v2() to service_role;

commit;
