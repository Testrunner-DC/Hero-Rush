begin;
-- Notices are derived from the event log. Reading one must not increment a
-- competition's version or invalidate another player's registration.
create table event_receipts_v2 (
  player uuid not null references auth.users(id) on delete cascade,
  notice text not null check (length(notice) between 1 and 128),
  primary key (player,notice)
);
alter table event_receipts_v2 enable row level security;
revoke all on event_receipts_v2 from public,anon,authenticated;
grant select,insert on event_receipts_v2 to service_role;
create index tournaments_members_v2 on tournaments using gin(document jsonb_path_ops);

alter function hero_rush_schema_preflight_v2() rename to hero_rush_before_event_receipts;
revoke all on function hero_rush_before_event_receipts() from service_role;
create function hero_rush_schema_preflight_v2() returns jsonb language sql security definer set search_path=public as $$
  with prior as (select hero_rush_before_event_receipts() as r),
  checks as (select to_regclass('public.event_receipts_v2') is not null as ok)
  select r||jsonb_build_object('ready',(r->>'ready')::boolean and ok,
    'tables',(r->'tables')||jsonb_build_object('event_receipts_v2',ok)) from prior cross join checks
$$;
revoke all on function hero_rush_schema_preflight_v2() from public,anon,authenticated;
grant execute on function hero_rush_schema_preflight_v2() to service_role;
commit;
