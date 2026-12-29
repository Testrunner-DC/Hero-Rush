begin;
create table tournaments(
 id uuid primary key, version integer not null, document jsonb not null,
 updated timestamptz not null default now()
);
alter table tournaments enable row level security;
revoke all on tournaments from public,anon,authenticated;
grant select on tournaments to service_role;
create unique index one_event_per_match on match_replay_holds_v2(match_id)
 where kind='tournament' and reference like 'event-v2:%';
create function save_event_v2(p jsonb) returns boolean language plpgsql security definer set search_path=public,pg_temp as $$
declare rev integer:=(p->>'version')::integer; eid uuid:=(p->>'id')::uuid;
begin
 if rev=1 then
  insert into tournaments values(eid,rev,p,now()) on conflict do nothing;
 else
  update tournaments set version=rev,document=p,updated=now() where id=eid and version=rev-1;
 end if;
 if not found then return false;end if;
 insert into match_replay_holds_v2(match_id,kind,reference)
 select (t->>'match')::uuid,'tournament','event-v2:'||eid::text||':'||(t->>'no')
 from jsonb_array_elements(p->'tables') t where t->>'match' is not null
 on conflict(match_id,kind,reference) do nothing;
 if p->>'phase'='closed' then
  update match_replay_holds_v2 set released_at=now() where kind='tournament'
    and reference like 'event-v2:'||eid::text||':%' and released_at is null;
 end if;
 return true;
end $$;
revoke all on function save_event_v2(jsonb) from public,anon,authenticated;
grant execute on function save_event_v2(jsonb) to service_role;

alter function hero_rush_schema_preflight_v2() rename to hero_rush_before_events;
revoke all on function hero_rush_before_events() from service_role;
create function hero_rush_schema_preflight_v2() returns jsonb language sql security definer set search_path=public as $$
  with prior as (select hero_rush_before_events() as r),
  checks as (select to_regclass('public.tournaments') is not null as t,
   to_regprocedure('public.save_event_v2(jsonb)') is not null as f)
  select r||jsonb_build_object('ready',(r->>'ready')::boolean and t and f,
    'tables',(r->'tables')||jsonb_build_object('tournaments',t),
    'routines',(r->'routines')||jsonb_build_object('save_event_v2',f)) from prior cross join checks
$$;
revoke all on function hero_rush_schema_preflight_v2() from public,anon,authenticated;
grant execute on function hero_rush_schema_preflight_v2() to service_role;
commit;
