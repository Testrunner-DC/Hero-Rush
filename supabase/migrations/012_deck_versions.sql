begin;
-- A revision is a new decks row. The immutable id remains the URL and battle attribution key.
alter table public.decks add column series_id uuid, add column revision int not null default 1;
update public.decks set series_id=id;
alter table public.decks alter column series_id set not null;
create unique index decks_revision on public.decks(series_id, revision);
create function public.deck_series_start() returns trigger language plpgsql as $$
begin
  new.series_id := coalesce(new.series_id,new.id);
  return new;
end $$;
create trigger deck_start before insert on public.decks for each row execute function public.deck_series_start();
revoke insert,update,delete on public.decks from public,anon,authenticated;

create table public.deck_engagement(
  actor uuid references public.users(id) on delete cascade,
  deck uuid references public.decks(id) on delete cascade,
  kind text not null check(kind in ('like','copy','view','track')),
  primary key(deck,kind,actor)
);
create unique index one_tracking on public.deck_engagement(actor) where kind='track';
alter table public.deck_engagement enable row level security;
revoke all on public.deck_engagement from public,anon,authenticated;
alter table public.match_players add column published_revision uuid references public.decks(id) on delete set null;
create index match_deck_performance on public.match_players(published_revision) where published_revision is not null;

-- Attribution is opt-in, only for a matching 50+9 snapshot in ranked. Print suffixes are cosmetic.
create function public.lock_public_revision() returns trigger language plpgsql security definer set search_path=public as $$
declare chosen decks%rowtype; expected text[]; actual text[];
begin
  new.published_revision:=null;
  if new.user_id is null or not exists(select 1 from matches where id=new.match_id and mode='ranked') then return new; end if;
  select d.* into chosen from deck_engagement e join decks d on d.id=e.deck
    where e.kind='track' and e.actor=new.user_id and d.is_published;
  if not found then return new; end if;
  select array_agg(entry->>'card_no' order by entry->>'card_no') into expected
    from jsonb_array_elements(chosen.cards_json::jsonb) entry,
      lateral generate_series(1,least(50,(entry->>'count')::int));
  select array_agg(no order by no) into actual from (
    select split_part(val,'-',1)||'-'||split_part(val,'-',2) no
    from jsonb_array_elements_text((new.deck_snapshot->'deck') ||
      case when cardinality(expected)=59 then new.deck_snapshot->'rushDeck' else '[]'::jsonb end) as names(val)
  ) cards;
  if cardinality(expected) in (50,59) and actual=expected then new.published_revision:=chosen.id; end if;
  return new;
exception when data_exception then return new;
end $$;
create trigger bind_public_version before insert on public.match_players for each row execute function public.lock_public_revision();

alter function execute_platform_command_v1(uuid,text,text,bigint,jsonb) rename to platform_base_v1;
revoke all on function platform_base_v1(uuid,text,text,bigint,jsonb) from public,anon,authenticated;
create function execute_platform_command_v1(p_command_id uuid,p_scope text,p_kind text,p_expected_version bigint,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path=public as $$
declare
  actor_id_now uuid:=auth.uid(); prior platform_command_receipts_v1%rowtype;
  target uuid; previous decks%rowtype; saved decks%rowtype; result_json jsonb;
  event text; cards jsonb; series uuid;
begin
  if actor_id_now is null or p_command_id is null or p_payload is null or p_kind is null then raise exception 'INVALID_COMMAND'; end if;
  perform pg_advisory_xact_lock(hashtextextended(actor_id_now::text,0));
  select * into prior from platform_command_receipts_v1 where actor_id=actor_id_now and command_id=p_command_id;
  if found then
    if (prior.scope,prior.kind,prior.expected_version,prior.request) is distinct from
       (p_scope,p_kind,p_expected_version,p_payload) then raise exception 'PLATFORM_COMMAND_CONFLICT'; end if;
    return prior.result;
  end if;
  if p_kind='deck.delete' and exists(select from decks where id=(p_payload->>'deckId')::uuid and user_id=actor_id_now and
    (is_published or revision>1 or exists(select from decks d where d.series_id=decks.series_id and d.revision>1))) then
    raise exception 'IMMUTABLE_REVISION';
  end if;
  if p_kind not in ('deck.revise','deck.engage') then
    return platform_base_v1(p_command_id,p_scope,p_kind,p_expected_version,p_payload);
  end if;
  target:=(p_payload->>'deckId')::uuid;
  if p_scope is distinct from 'deck:'||target::text or target is null then raise exception 'PLATFORM_SCOPE_INVALID'; end if;
  select * into previous from decks where id=target;
  if previous.id is null or previous.revision is distinct from p_expected_version then raise exception 'VERSION_CONFLICT'; end if;
  if p_kind='deck.revise' then
    if previous.user_id<>actor_id_now then raise exception 'NOT_OWNER'; end if;
    series:=previous.series_id;
    if exists(select from decks where series_id=series and revision>previous.revision) then raise exception 'VERSION_CONFLICT'; end if;
    cards:=(p_payload->>'cardsJson')::jsonb;
    if length(p_payload::text)>16000 or jsonb_typeof(cards) is distinct from 'array' or jsonb_array_length(cards) not between 1 and 59
      or nullif(trim(p_payload->>'title'),'') is null then raise exception 'INVALID_DECK'; end if;
    insert into decks(user_id,title,description,cards_json,is_published,series_id,revision)
      values(actor_id_now,left(p_payload->>'title',120),left(coalesce(p_payload->>'description',''),2000),
      cards::text,previous.is_published,series,previous.revision+1) returning * into saved;
    result_json:=to_jsonb(saved);
  else
    event:=p_payload->>'event';
    if p_payload->>'actor' is distinct from actor_id_now::text then raise exception 'INVALID_ACTOR'; end if;
    if not previous.is_published or event is null or event not in ('like','copy','view','track')
      or jsonb_typeof(p_payload->'enabled') is distinct from 'boolean' then raise exception 'INVALID_EVENT'; end if;
    if (p_payload->>'enabled')::boolean then
      if event='track' then delete from deck_engagement where actor=actor_id_now and kind='track'; end if;
      insert into deck_engagement(actor,deck,kind) values(actor_id_now,target,event) on conflict do nothing;
    elsif event in ('like','track') then
      delete from deck_engagement where actor=actor_id_now and deck=target and kind=event;
    end if;
    result_json:='{"ok":true}';
  end if;
  insert into platform_command_receipts_v1(actor_id,command_id,scope,kind,expected_version,request,result)
    values(actor_id_now,p_command_id,p_scope,p_kind,p_expected_version,p_payload,result_json);
  insert into platform_write_audit_v1(actor_id,command_id,scope,kind,target_id,before_version,after_version)
    values(actor_id_now,p_command_id,p_scope,p_kind,target::text,p_expected_version,coalesce(saved.revision,previous.revision));
  return result_json;
end $$;
revoke all on function execute_platform_command_v1(uuid,text,text,bigint,jsonb) from public,anon;
grant execute on function execute_platform_command_v1(uuid,text,text,bigint,jsonb) to authenticated;

create function deck_report(p_id uuid) returns jsonb language sql stable security definer set search_path=public as $$
  with chosen as (select * from decks where id=p_id and is_published),
  played as (select p.seat::text=(f.fact->>'winnerSeat') as won,
    f.fact->'players'->(1-p.seat)->'rankedDeck'->>'id' as opponent
    from match_players p join match_facts_v2 f using(match_id) where p.published_revision=p_id),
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
revoke all on function deck_report(uuid) from public;
grant execute on function deck_report(uuid) to anon,authenticated;

alter function hero_rush_schema_preflight_v2() rename to hero_rush_before_decks;
revoke all on function hero_rush_before_decks() from service_role;
create function hero_rush_schema_preflight_v2() returns jsonb language sql security definer set search_path=public as $$
  with prior as (select hero_rush_before_decks() as r),
  checks as (select to_regclass('public.deck_engagement') is not null as t,
   to_regprocedure('public.deck_report(uuid)') is not null as f)
  select r||jsonb_build_object('ready',(r->>'ready')::boolean and t and f,
    'tables',(r->'tables')||jsonb_build_object('deck_engagement',t),
    'routines',(r->'routines')||jsonb_build_object('deck_report',f)) from prior cross join checks
$$;
revoke all on function hero_rush_schema_preflight_v2() from public,anon,authenticated;
grant execute on function hero_rush_schema_preflight_v2() to service_role;
commit;
