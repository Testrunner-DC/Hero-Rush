begin;
create table print_access(
 user_id uuid primary key references auth.users(id) on delete cascade,
 enabled boolean not null
);
alter table print_access enable row level security;
revoke all on print_access from public,anon,authenticated,service_role;
grant select,insert,update on print_access to service_role;
create function print_allowed(p_id uuid) returns boolean language sql stable set search_path=public as $$
 select exists(select from print_access where user_id=p_id and enabled)
$$;
revoke all on function print_allowed(uuid) from public,anon,authenticated;
grant execute on function print_allowed(uuid) to service_role;

alter function hero_rush_schema_preflight_v2() rename to hero_rush_before_print_access;
revoke all on function hero_rush_before_print_access() from service_role;
create function hero_rush_schema_preflight_v2() returns jsonb language sql security definer set search_path=public as $$
  with prior as (select hero_rush_before_print_access() as r),
  checks as (select to_regclass('public.print_access') is not null as t,
   to_regprocedure('public.print_allowed(uuid)') is not null as f)
  select r||jsonb_build_object('ready',(r->>'ready')::boolean and t and f,
    'tables',(r->'tables')||jsonb_build_object('print_access',t),
    'routines',(r->'routines')||jsonb_build_object('print_allowed',f)) from prior cross join checks
$$;
revoke all on function hero_rush_schema_preflight_v2() from public,anon,authenticated;
grant execute on function hero_rush_schema_preflight_v2() to service_role;
commit;
