begin;
create table public.ranked_review (
 match_id uuid references match_facts_v2(match_id),
 version integer not null check(version>0),
 state text not null check(state in ('valid','hold','void')),
 action text not null check(action in ('restore','hold','void','appeal','confirm')),
 reason text not null check(length(trim(reason)) between 1 and 300),
 actor text not null,
 created_at timestamptz not null default now(),
 primary key(match_id,version)
);
alter table ranked_review enable row level security;
revoke all on ranked_review from public,anon,authenticated,service_role;
grant insert,select on ranked_review to service_role;
create function rank_counted(p_id uuid) returns boolean language sql stable set search_path=public as $$
  select coalesce((select state='valid' from ranked_review where match_id=p_id order by version desc limit 1),true)
$$;
revoke all on function rank_counted(uuid) from public,anon,authenticated;
grant execute on function rank_counted(uuid) to service_role;
create or replace function deck_report(p_id uuid) returns jsonb language sql stable security definer set search_path=public as $$
  with chosen as (select * from decks where id=p_id and is_published),
  played as (select p.seat::text=(f.fact->>'winnerSeat') as won,
    f.fact->'players'->(1-p.seat)->'rankedDeck'->>'id' as opponent
    from match_players p join match_facts_v2 f using(match_id) where p.published_revision=p_id and rank_counted(p.match_id) and (f.fact->>'finishReason') is distinct from 'recovery_timeout'),
  groups as (select opponent,count(*) n,count(*) filter(where won) wins from played
    where opponent is not null group by opponent having count(*)>=5)
  select jsonb_build_object(
    'versions',(select jsonb_agg(jsonb_build_object('id',id,'revision',revision) order by revision desc)
      from decks where series_id=c.series_id and is_published),
    'likes',count(*) filter(where kind='like'),'copies',count(*) filter(where kind='copy'),
    'views',count(*) filter(where kind='view'),'mine',coalesce(jsonb_agg(kind) filter(where actor=auth.uid()),'[]'),
    'samples',(select count(*) from played),
    'wins',(select case when count(*)>=5 then count(*) filter(where won) end from played),
    'groups',coalesce((select jsonb_agg(to_jsonb(g)) from groups g),'[]'))
    from chosen c left join deck_engagement e on e.deck=c.id group by c.series_id
$$;

alter function hero_rush_schema_preflight_v2() rename to hero_rush_before_ratings;
revoke all on function hero_rush_before_ratings() from service_role;
create function hero_rush_schema_preflight_v2() returns jsonb language sql security definer set search_path=public as $$
  with prior as (select hero_rush_before_ratings() as r),
  checks as (select to_regclass('public.ranked_review') is not null as t,
   to_regprocedure('public.rank_counted(uuid)') is not null as f)
  select r||jsonb_build_object('ready',(r->>'ready')::boolean and t and f,
    'tables',(r->'tables')||jsonb_build_object('ranked_review',t),
    'routines',(r->'routines')||jsonb_build_object('rank_counted',f)) from prior cross join checks
$$;
revoke all on function hero_rush_schema_preflight_v2() from public,anon,authenticated;
grant execute on function hero_rush_schema_preflight_v2() to service_role;
commit;
