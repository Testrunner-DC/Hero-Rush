begin;
alter table public.match_maintenance_v2
  add column revision integer not null default 0 check(revision >= 0),
  add column config jsonb;

-- Only new identities in the game's internal namespace. Do not rename legacy accounts.
create function public.validate_rush_registration() returns trigger
language plpgsql set search_path=pg_catalog as $$
declare
  account text;
begin
  if right(lower(new.email),length('@users.hero-rush.local')) = '@users.hero-rush.local' then
    account := left(new.email,-length('@users.hero-rush.local'));
    if length(account) not between 3 and 16
      or account collate "C" !~ '^[A-Za-z][A-Za-z0-9_-]*$'
      or account ~ '[_-]([_-]|$)'
      or regexp_replace(lower(account),'[_-]','','g') ~ '^(admin|administrator|root|system|support|moderator|official|gm|gamemaster|herorush|hra)[0-9]*$'
      or lower(new.raw_user_meta_data->>'username') <> lower(account)
    then raise exception 'Invalid Hero Rush account name'; end if;
  end if;
  return new;
end $$;
revoke all on function public.validate_rush_registration() from public,anon,authenticated;
create trigger validate_rush_registration before insert on auth.users
  for each row execute function public.validate_rush_registration();

alter function hero_rush_schema_preflight_v2() rename to hero_rush_before_site_ops;
revoke all on function hero_rush_before_site_ops() from service_role;
create function hero_rush_schema_preflight_v2() returns jsonb language sql security definer set search_path=public as $$
  with prior as (select hero_rush_before_site_ops() as r),
  checks as (select exists(select 1 from public.match_maintenance_v2 where singleton and revision>=0)
    and exists(select 1 from pg_trigger where tgrelid='auth.users'::regclass and tgname='validate_rush_registration' and tgenabled='O') as ok)
  select r||jsonb_build_object('ready',(r->>'ready')::boolean and ok,
    'tables',(r->'tables')||jsonb_build_object('site_operations_v2',ok)) from prior cross join checks
$$;
revoke all on function hero_rush_schema_preflight_v2() from public,anon,authenticated;
grant execute on function hero_rush_schema_preflight_v2() to service_role;
commit;
