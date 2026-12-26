-- Additive text-only crew/host chat. No gameplay rows, scores, reset or media changes.
-- This event uses self-selected crews, not authenticated player accounts. Crew
-- sessions are scoped, but choosing another crew is not an identity boundary.
begin;
create table if not exists public.crew_chat_sessions (
 id uuid primary key default gen_random_uuid(),
 token_hash text unique not null,
 role text not null check(role in ('crew','host')),
 team_id text references public.teams(id),
 player_id uuid references public.players(id) on delete set null,
 sender_name text not null,
 created_at timestamptz not null default clock_timestamp(),
 expires_at timestamptz not null default clock_timestamp()+interval '7 days',
 check((role='host' and team_id is null) or (role='crew' and team_id is not null))
);
create table if not exists public.crew_chat_messages (
 seq bigint generated always as identity primary key,
 id uuid unique not null,
 team_id text not null references public.teams(id),
 session_id uuid references public.crew_chat_sessions(id) on delete set null,
 sender_role text not null check(sender_role in ('crew','host')),
 sender_name text not null,
 body text not null check(char_length(btrim(body)) between 1 and 1000),
 created_at timestamptz not null default clock_timestamp()
);
create index if not exists crew_chat_room_order on public.crew_chat_messages(team_id,seq desc);
create index if not exists crew_chat_session_rate on public.crew_chat_messages(session_id,created_at desc);
create table if not exists public.crew_chat_host_attempts (
 singleton boolean primary key default true check(singleton),
 window_at timestamptz not null default clock_timestamp(),
 attempts integer not null default 0
);
insert into public.crew_chat_host_attempts(singleton) values(true) on conflict do nothing;
alter table public.crew_chat_sessions enable row level security;
alter table public.crew_chat_messages enable row level security;
alter table public.crew_chat_host_attempts enable row level security;
revoke all on public.crew_chat_sessions,public.crew_chat_messages,public.crew_chat_host_attempts from public,anon,authenticated;
revoke all on sequence public.crew_chat_messages_seq_seq from public,anon,authenticated;
insert into public.settings(key,value) values('crew_chat_enabled','true') on conflict(key) do nothing;

create or replace function public.open_crew_chat(p_token text,p_team text default null,p_player uuid default null,p_host_pin text default null)
returns jsonb language plpgsql security definer set search_path=public as $$
declare s public.crew_chat_sessions; h text; r text:='crew'; n text:='Crew member'; a public.crew_chat_host_attempts;
begin
 if not exists(select 1 from public.settings where key='crew_chat_enabled' and value='true') then raise exception 'Chat is unavailable'; end if;
 if p_token is null or p_token !~ '^[0-9a-f]{64}$' then raise exception 'Invalid chat session'; end if;
 h:=encode(sha256(convert_to(p_token,'UTF8')),'hex');
 if p_host_pin is not null then
  -- Returning a failure (rather than raising) preserves the attempt counter.
  select * into a from public.crew_chat_host_attempts where singleton for update;
  if a.window_at<clock_timestamp()-interval '1 minute' then a.attempts:=0;a.window_at:=clock_timestamp();end if;
  if a.attempts>=20 then return jsonb_build_object('error','Too many chat unlock attempts. Wait a minute.');end if;
  update public.crew_chat_host_attempts set attempts=a.attempts+1,window_at=a.window_at where singleton;
  if char_length(p_host_pin)>100 or not exists(select 1 from public.settings where key='host_pin_sha256' and value=encode(sha256(convert_to(p_host_pin,'UTF8')),'hex')) then
   return jsonb_build_object('error','Wrong host PIN for chat');
  end if;
  r:='host';p_team:=null;p_player:=null;n:='Host';
 else
  if not exists(select 1 from public.teams where id=p_team and active) then raise exception 'Choose an active crew for chat'; end if;
  select name into n from public.players where id=p_player and team_id=p_team;
  if not found then p_player:=null;n:='Crew member';end if;
 end if;
 insert into public.crew_chat_sessions(token_hash,role,team_id,player_id,sender_name)
 values(h,r,p_team,p_player,n) on conflict(token_hash) do nothing;
 select * into s from public.crew_chat_sessions where token_hash=h;
 if s.role<>r or s.team_id is distinct from p_team then raise exception 'Chat session belongs to another role or crew';end if;
 if s.expires_at<=clock_timestamp() then raise exception 'Chat session expired';end if;
 return jsonb_build_object('session_id',s.id,'role',s.role,'team_id',s.team_id,'sender_name',s.sender_name,'expires_at',s.expires_at);
end $$;

-- Internal authorization helper: not executable by browser roles.
create or replace function public.require_crew_chat(p_token text)
returns public.crew_chat_sessions language plpgsql security definer set search_path=public as $$
declare s public.crew_chat_sessions;
begin
 if not exists(select 1 from public.settings where key='crew_chat_enabled' and value='true') then raise exception 'Chat is unavailable';end if;
 if p_token is null or p_token !~ '^[0-9a-f]{64}$' then raise exception 'Invalid chat session';end if;
 select * into s from public.crew_chat_sessions where token_hash=encode(sha256(convert_to(p_token,'UTF8')),'hex');
 if not found or s.expires_at<=clock_timestamp() then raise exception 'Chat session expired';end if;
 if s.role='crew' and not exists(select 1 from public.teams where id=s.team_id and active) then raise exception 'Choose an active crew for chat';end if;
 return s;
end $$;

create or replace function public.read_crew_chat(p_token text,p_team text default null,p_before bigint default null)
returns jsonb language plpgsql security definer set search_path=public as $$
declare s public.crew_chat_sessions; messages jsonb; rooms jsonb;
begin
 s:=public.require_crew_chat(p_token);
 if s.role='crew' then
  if p_team is not null and p_team<>s.team_id then raise exception 'This conversation belongs to another crew';end if;
  p_team:=s.team_id;
 end if;
 if p_team is not null and not exists(select 1 from public.teams where id=p_team and active) then raise exception 'Choose an active crew for chat';end if;
 select coalesce(jsonb_agg(to_jsonb(m) order by m.seq),'[]'::jsonb) into messages from (
  select id,seq,team_id,sender_role,sender_name,body,created_at from public.crew_chat_messages
  where team_id=p_team and (p_before is null or seq<p_before) order by seq desc limit 100
 )m;
 select coalesce(jsonb_agg(jsonb_build_object('team_id',t.id,'last_seq',coalesce(x.last_seq,0),'last_other_seq',coalesce(x.last_other_seq,0)) order by t.id),'[]'::jsonb) into rooms
 from public.teams t left join lateral (
  select max(seq) last_seq,max(seq) filter(where session_id is distinct from s.id) last_other_seq from public.crew_chat_messages where team_id=t.id
 )x on true where t.active and (s.role='host' or t.id=s.team_id);
 return jsonb_build_object('messages',messages,'rooms',rooms,'role',s.role,'team_id',p_team,'sender_name',s.sender_name);
end $$;

create or replace function public.send_crew_chat(p_token text,p_id uuid,p_body text,p_team text default null)
returns jsonb language plpgsql security definer set search_path=public as $$
declare s public.crew_chat_sessions; m public.crew_chat_messages; clean text:=regexp_replace(p_body,'^\s+|\s+$','','g');
begin
 s:=public.require_crew_chat(p_token);
 if s.role='crew' then
  if p_team is not null and p_team<>s.team_id then raise exception 'This conversation belongs to another crew';end if;
  p_team:=s.team_id;
 end if;
 if p_team is null or not exists(select 1 from public.teams where id=p_team and active) then raise exception 'Choose an active crew for chat';end if;
 if p_id is null or clean is null or char_length(clean) not between 1 and 1000 then raise exception 'Write a message between 1 and 1000 characters';end if;
 -- Serialize session rate checks and room sequence order (including retries).
 perform pg_advisory_xact_lock(hashtext('crew-chat-session:'||s.id::text));
 perform pg_advisory_xact_lock(hashtext('crew-chat-room:'||p_team));
 select * into m from public.crew_chat_messages where id=p_id;
 if found then
  if m.session_id is distinct from s.id or m.team_id<>p_team or m.body<>clean then raise exception 'Message identity cannot change';end if;
  return jsonb_build_object('id',m.id,'seq',m.seq,'status','sent');
 end if;
 if (select count(*) from public.crew_chat_messages where session_id=s.id and created_at>clock_timestamp()-interval '1 minute')>=15 then raise exception 'Please wait a minute before sending more messages';end if;
 insert into public.crew_chat_messages(id,team_id,session_id,sender_role,sender_name,body)
 values(p_id,p_team,s.id,s.role,s.sender_name,clean) returning * into m;
 return jsonb_build_object('id',m.id,'seq',m.seq,'status','sent');
end $$;
revoke all on function public.require_crew_chat(text) from public,anon,authenticated;
revoke all on function public.open_crew_chat(text,text,uuid,text),public.read_crew_chat(text,text,bigint),public.send_crew_chat(text,uuid,text,text) from public,anon,authenticated;
grant execute on function public.open_crew_chat(text,text,uuid,text),public.read_crew_chat(text,text,bigint),public.send_crew_chat(text,uuid,text,text) to anon,authenticated;
commit;
