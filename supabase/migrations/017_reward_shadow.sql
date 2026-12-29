begin;
-- Trial balances are isolated from future redeemable currency.
create table reward_shadow_v2(
 actor uuid primary key references auth.users on delete cascade,
 version integer not null check(version>0),wallet jsonb not null
);
create table reward_ledger_v2(
 actor uuid references reward_shadow_v2 on delete cascade,revision integer not null,
 position integer not null,entry jsonb not null,
 primary key(actor,revision,position)
);
alter table reward_shadow_v2 enable row level security;
alter table reward_ledger_v2 enable row level security;
revoke all on reward_shadow_v2,reward_ledger_v2 from public,anon,authenticated,service_role;
grant select on reward_shadow_v2,reward_ledger_v2 to service_role;
create function settle_reward_shadow_v2(p_actor uuid,p_wallet jsonb,p_entries jsonb)
returns boolean language plpgsql security definer set search_path=public,pg_temp as $$
declare prior jsonb; rev integer:=(p_wallet->>'version')::int; running integer; income integer; purchases integer:=0; line jsonb; i integer:=0;
 login_day bigint;
begin
 perform pg_advisory_xact_lock(hashtextextended('reward:'||p_actor::text,0));
 select wallet into prior from reward_shadow_v2 where actor=p_actor for update;
 if rev is distinct from coalesce((prior->>'version')::int,0)+1 then return false;end if;
 if p_wallet->>'schema' is distinct from '1' or jsonb_typeof(p_entries) is distinct from 'array'
   or jsonb_typeof(p_wallet->'items') is distinct from 'array'
   or (prior is not null and prior->'enrolled' is distinct from p_wallet->'enrolled')
   then raise exception 'invalid journal';end if;
 running:=coalesce((prior->>'balance')::int,0);
 income:=coalesce((prior->>'earned')::int,0);
 login_day:=(prior->>'lastLoginDay')::bigint;
 if not coalesce(p_wallet#>'{inventory,owned}','{}'::jsonb) @> coalesce(prior#>'{inventory,owned}','{}'::jsonb)
 then raise exception 'removed ownership';end if;
 insert into reward_shadow_v2 values(p_actor,rev,p_wallet)
 on conflict(actor) do update set version=excluded.version,wallet=excluded.wallet;
 for line in select value from jsonb_array_elements(p_entries) loop
   i:=i+1;
   if line->>'slot'='purchase' then
     if purchases<>0 then raise exception 'invalid order';end if;
     purchases:=case when line->>'id'='art-pack' then 3 else 1 end;
     if line->>'delta' is null or line->>'id' is null
       or running+(line->>'delta')::int<0 or line->>'order' is null
       or (case when line->>'id' in ('art-pack','avatar-draw','back-draw') then
           (line->>'delta')::int<>case line->>'id' when 'art-pack' then -600 when 'avatar-draw' then -200 else -1800 end
           or (p_wallet#>'{inventory,draws}')->>('order:'||(line->>'order')) is distinct from line->>'id'
           or jsonb_typeof(line->'rewards') is distinct from 'array'
           or jsonb_array_length(line->'rewards')<>purchases
           or (select count(distinct r) from jsonb_array_elements_text(line->'rewards') r
               where (p_wallet#>'{inventory,owned}')->>r is not distinct from line->>'order'
                 and r ~ (case line->>'id' when 'art-pack' then '^[A-Z]{2}[0-9]{2}-[0-9]{3}-[A-Z]+(-v[0-9]+)?$'
                       when 'avatar-draw' then '^portrait-[A-Z]{2}[0-9]{2}-[0-9]{3}-[A-Z]+(-v[0-9]+)?$'
                       else '^poster-(0[1-9]|[1-5][0-9]|60)$' end))<>purchases
          else not (case
             when line->>'id' ~ '^poster-(0[1-9]|[1-5][0-9]|60)$' then (line->>'delta')::int=-1200
             when line->>'id' ~ '^portrait-[A-Z]{2}[0-9]{2}-[0-9]{3}-[A-Z]+(-v[0-9]+)?$' then (line->>'delta')::int in (-80,-120)
             when line->>'id' ~ '^[A-Z]{2}[0-9]{2}-[0-9]{3}-SEC(-v[0-9]+)?$' then (line->>'delta')::int=-400
             when line->>'id' ~ '^[A-Z]{2}[0-9]{2}-[0-9]{3}-[A-Z]+(-v[0-9]+)?$' then (line->>'delta')::int=-200
             else false end) or line ? 'rewards'
           or (p_wallet#>'{inventory,owned}')->>(line->>'id') is distinct from line->>'order'
           or coalesce(prior#>'{inventory,owned}','{}'::jsonb) ? (line->>'id') end)
       or exists(select 1 from jsonb_each_text(prior#>'{inventory,owned}') e where e.value=line->>'order')
     then raise exception 'invalid order';end if;
   elsif line->>'slot'='login' then
     if line->>'id' is distinct from 'login' or (line->>'delta')::int is distinct from 40
       or line->>'start' is null or (line->>'start')::bigint<=coalesce(login_day,-1)
       or (line->>'start')::bigint is distinct from (((line->>'at')::bigint+28800000)/86400000)*86400000-28800000
     then raise exception 'invalid login';end if;
     login_day:=(line->>'start')::bigint;
     income:=income+40;
   else
     if (line->>'delta') is null or abs((line->>'delta')::int) not in(80,85,90,100,120) then raise exception 'invalid delta';end if;
     income:=income+(line->>'delta')::int;
   end if;
   running:=running+(line->>'delta')::int;
   if running is distinct from (line->>'balance')::int then raise exception 'balance mismatch';end if;
   insert into reward_ledger_v2 values(p_actor,rev,i,line);
 end loop;
 if (p_wallet->>'lastLoginDay')::bigint is distinct from login_day then raise exception 'invalid login';end if;
 if (select count(*) from jsonb_object_keys(p_wallet#>'{inventory,owned}'))<>
    (select count(*) from jsonb_object_keys(prior#>'{inventory,owned}'))+purchases then raise exception 'invalid inventory';end if;
 if income<0 or running is distinct from (p_wallet->>'balance')::int or income is distinct from (p_wallet->>'earned')::int
 then raise exception 'balance mismatch';end if;
 return true;
end $$;
revoke all on function settle_reward_shadow_v2(uuid,jsonb,jsonb) from public,anon,authenticated;
grant execute on function settle_reward_shadow_v2(uuid,jsonb,jsonb) to service_role;

alter function hero_rush_schema_preflight_v2() rename to hero_rush_before_rewards;
revoke all on function hero_rush_before_rewards() from service_role;
create function hero_rush_schema_preflight_v2() returns jsonb language sql security definer set search_path=public as $$
  with prior as (select hero_rush_before_rewards() as r),
  checks as (select to_regclass('public.reward_shadow_v2') is not null and to_regclass('public.reward_ledger_v2') is not null as t,
   to_regprocedure('public.settle_reward_shadow_v2(uuid,jsonb,jsonb)') is not null as f)
  select r||jsonb_build_object('ready',(r->>'ready')::boolean and t and f,
    'tables',(r->'tables')||jsonb_build_object('reward_shadow_v2',t,'reward_ledger_v2',t),
    'routines',(r->'routines')||jsonb_build_object('settle_reward_shadow_v2',f)) from prior cross join checks
$$;
revoke all on function hero_rush_schema_preflight_v2() from public,anon,authenticated;
grant execute on function hero_rush_schema_preflight_v2() to service_role;
commit;
