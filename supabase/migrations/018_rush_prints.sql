begin;
create or replace function reward_rush_price_v2(item text)
returns integer language sql immutable set search_path=public,pg_temp as $$
  select case
    when item ~ '^(BP01-1(2[1-9]|30)-MR|BP01-1(21|4[7-9]|50)-SEC|SP01-0(8[1-9]|9[01])-MR|SP01-081-(HRG|HRS|SEC)|SP01-090-SEC|LP01-0(78|85)-MR|EB01-00[1-3]-ER)$' then 120
    when item ~ '^(BP01-1(2[1-9]|[34][0-9]|50)-U|SP01-(08[1-9]|09[0-9]|100)-U|LP01-(07[3-79]|08[0-46-9]|09[0-9]|10[0-5])-C|EB01-00[45]-PR|BP02-1(0[1-9]|1[0-9]|20)-C)$' then 80
  end
$$;
revoke all on function reward_rush_price_v2(text) from public,anon,authenticated,service_role;

create or replace function settle_reward_shadow_v2(p_actor uuid,p_wallet jsonb,p_entries jsonb)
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
     purchases:=case when line->>'id' in ('art-pack','rush-pack') then 3 else 1 end;
     if line->>'delta' is null or line->>'id' is null
       or running+(line->>'delta')::int<0 or line->>'order' is null
       or (case when line->>'id' in ('art-pack','rush-pack','avatar-draw','back-draw') then
           (line->>'delta')::int<>case line->>'id' when 'art-pack' then -600 when 'rush-pack' then -180 when 'avatar-draw' then -200 else -1800 end
           or (p_wallet#>'{inventory,draws}')->>('order:'||(line->>'order')) is distinct from line->>'id'
           or jsonb_typeof(line->'rewards') is distinct from 'array'
           or jsonb_array_length(line->'rewards')<>purchases
           or (select count(distinct r) from jsonb_array_elements_text(line->'rewards') r
               where (p_wallet#>'{inventory,owned}')->>r is not distinct from line->>'order'
                 and (case line->>'id'
                        when 'rush-pack' then reward_rush_price_v2(r) is not null
                        when 'art-pack' then reward_rush_price_v2(r) is null and r !~ '^SD0[1-6]-019-'
                        else true end)
                 and r ~ (case when line->>'id' in ('art-pack','rush-pack') then '^[A-Z]{2}[0-9]{2}-[0-9]{3}-[A-Z]+(-v[0-9]+)?$'
                       when line->>'id'='avatar-draw' then '^portrait-[A-Z]{2}[0-9]{2}-[0-9]{3}-[A-Z]+(-v[0-9]+)?$'
                       else '^poster-(0[1-9]|[1-5][0-9]|60)$' end))<>purchases
          else not (case
             when reward_rush_price_v2(line->>'id') is not null then (line->>'delta')::int=-reward_rush_price_v2(line->>'id')
             when line->>'id' ~ '^SD0[1-6]-019-' then false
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
commit;
