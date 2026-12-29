begin;
create table social_links(
 sender uuid references users on delete cascade, recipient uuid references users on delete cascade,
 state text not null check(state in ('pending','friends','blocked')), primary key(sender,recipient), check(sender<>recipient)
);
create index social_received on social_links(recipient);
create table social_presence(actor uuid primary key references users on delete cascade, seen timestamptz not null);
create table social_messages(
 sender uuid references users on delete cascade, recipient uuid not null references users on delete cascade,
 key uuid, sent timestamptz default now() not null, body text not null, seen boolean not null default false,
 match_id uuid references matches on delete cascade, invite text check(invite in ('open','accepted','declined')),
 primary key(sender,key), check(sender<>recipient)
);
create index social_inbox on social_messages(recipient,sent desc);
create index social_sent on social_messages(sender,sent desc);
alter table social_links enable row level security;
alter table social_messages enable row level security;
alter table social_presence enable row level security;
revoke all on social_links,social_messages,social_presence from public,anon,authenticated;
create function social_v2(p jsonb) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare
 me uuid:=auth.uid(); peer uuid:=(p->>'peer')::uuid; game uuid:=(p->>'game')::uuid;
 action text:=p->>'action'; msg text:=trim(p->>'body'); token uuid:=(p->>'key')::uuid;
 result jsonb; code text; friends boolean;
begin
 if me is null or me is distinct from (p->>'actor')::uuid then raise exception 'account';end if;
 if game is not null then
   select b.user_id into peer from match_players a join match_players b using(match_id)
   where a.match_id=game and a.user_id=me and a.seat<>b.seat;
   if peer is null or action not in ('list','send','read','block') then raise exception 'match';end if;
 elsif action='request' then
   select id into strict peer from users where nickname=msg or id::text=msg;
 end if;
 if peer=me or (action not in ('list','ping') and peer is null) then raise exception 'peer';end if;
 if action='ping' then
   insert into social_presence values(me,now()) on conflict(actor) do update set seen=now()
   where social_presence.seen<now()-interval '15 seconds';
   return jsonb_build_object('count',(select count(*) from social_links where recipient=me and state='pending')+
    (select count(*) from social_messages m where recipient=me and not seen and match_id is null
      and (invite is null or (invite='open' and sent>now()-interval '5 min'))
      and exists(select from social_links where state='friends' and (sender,recipient) in ((me,m.sender),(m.sender,me)))));
 end if;
 if action<>'list' then
   perform pg_advisory_xact_lock(hashtextextended(least(me,peer)::text||greatest(me,peer)::text,0));
   if action='block' then
     delete from social_links where (sender,recipient) in ((me,peer),(peer,me)) and state<>'blocked';
     insert into social_links values(me,peer,'blocked') on conflict do nothing;
   elsif action='unblock' then
     delete from social_links where sender=me and recipient=peer and state='blocked';
   else
     if exists(select from social_links where (sender,recipient) in ((me,peer),(peer,me)) and state='blocked') then raise exception 'unavailable';end if;
     friends:=exists(select from social_links where (sender,recipient) in ((me,peer),(peer,me)) and state='friends');
     if action='request' then
       if not exists(select from social_links where sender=peer and recipient=me) then
         insert into social_links values(me,peer,'pending') on conflict do nothing;
       end if;
     elsif action='approve' then
       update social_links set state='friends' where sender=peer and recipient=me and state='pending';
     elsif action='reject' then
       delete from social_links where sender=peer and recipient=me and state='pending';
     elsif not friends and game is null then raise exception 'not friends';
     elsif action in ('send','invite') then
       if game is not null and not exists(select from matches where id=game and status='playing') then raise exception 'finished';end if;
       if msg is null or length(msg) not between 1 and 300 or (action='invite' and msg !~ '^[0-9A-F]{6}$') then raise exception 'content';end if;
       if (select count(*) from social_messages where sender=me and sent>now()-interval '10 seconds')>=15 then raise exception 'rate';end if;
       insert into social_messages(sender,recipient,key,body,match_id,invite) values(me,peer,token,msg,game,case when action='invite' then 'open' end)
        on conflict do nothing;
     elsif action in ('accept','decline') then
       update social_messages set invite=case when action='accept' then 'accepted' else 'declined' end,seen=true
       where recipient=me and sender=peer and key=token and invite='open' and sent>now()-interval '5 min' returning body into code;
       if action='decline' then code:=null;end if;
     elsif action='read' then
       update social_messages set seen=true where sender=peer and recipient=me and not seen and invite is null
         and match_id is not distinct from game and sent<=(select sent from social_messages where sender=peer and recipient=me and key=token);
     else raise exception 'action';end if;
   end if;
 end if;
 with links as (
  select u.id, u.nickname as name,
    case when l.state='pending' and l.sender=me then 'outgoing' else l.state end as state,
    (l.state='friends' and coalesce(s.seen>now()-interval '60 seconds',false)) as online,
    case when l.state='friends' then (select count(*) from matches a join match_players m on m.match_id=a.id
      join match_players b on b.match_id=m.match_id where m.user_id=me and b.user_id=u.id and a.status='finished') end as played
  from social_links l join users u on u.id=case when me=l.sender then l.recipient else l.sender end
   left join social_presence s on u.id=s.actor
   where l.sender=me or (l.recipient=me and l.state<>'blocked')
 ), visible as (
   select m.sender,m.recipient,m.key,m.sent,m.seen,
    case when m.invite is null then m.body end as body,
    case when m.invite='open' and m.sent<=now()-interval '5 minutes' then 'expired' else m.invite end as invite
   from social_messages m where me in (m.sender,m.recipient) and m.match_id is not distinct from game
    and (game is not null or exists(select from links l where l.state='friends' and l.id in(m.sender,m.recipient)))
    and not exists(select from social_links b where b.state='blocked' and (b.sender,b.recipient) in ((m.sender,m.recipient),(m.recipient,m.sender)))
   order by m.sent desc limit 100
 )
 select jsonb_build_object('code',code,'peer',peer,'links',coalesce((select jsonb_agg(l) from links l),'[]'),
  'messages',coalesce((select jsonb_agg(v order by sent) from visible v),'[]')) into result;
 return result;
end $$;
revoke all on function social_v2(jsonb) from public,anon;
grant execute on function social_v2(jsonb) to authenticated;

alter function hero_rush_schema_preflight_v2() rename to hero_rush_before_social;
revoke all on function hero_rush_before_social() from service_role;
create function hero_rush_schema_preflight_v2() returns jsonb language sql security definer set search_path=public as $$
  with prior as (select hero_rush_before_social() as r),
  checks as (select to_regclass('public.social_messages') is not null as t,
   to_regprocedure('public.social_v2(jsonb)') is not null as f)
  select r||jsonb_build_object('ready',(r->>'ready')::boolean and t and f,
    'tables',(r->'tables')||jsonb_build_object('social_messages',t),
    'routines',(r->'routines')||jsonb_build_object('social_v2',f)) from prior cross join checks
$$;
revoke all on function hero_rush_schema_preflight_v2() from public,anon,authenticated;
grant execute on function hero_rush_schema_preflight_v2() to service_role;
commit;
