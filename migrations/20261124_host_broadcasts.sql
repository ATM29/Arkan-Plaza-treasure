-- Additive host broadcasts; no existing game data is reset or re-scored.
create table if not exists public.host_broadcasts (
 id uuid primary key default gen_random_uuid(),
 title text not null check (length(trim(title)) between 1 and 120),
 instructions text not null check (length(trim(instructions)) between 1 and 3000),
 video_url text not null check (video_url like 'https://%'),
 points integer not null default 10 check (points between 1 and 100),
 duration_seconds integer check (duration_seconds between 60 and 3600),
 state text not null default 'draft' check (state in ('draft','active','ended')),
 created_at timestamptz not null default now(),
 started_at timestamptz,
 deadline_at timestamptz,
 ended_at timestamptz,
 check ((state='draft' and started_at is null and deadline_at is null and ended_at is null)
     or (state='active' and started_at is not null and ended_at is null)
     or (state='ended' and started_at is not null and ended_at>=started_at))
);
create unique index if not exists one_live_host_broadcast on public.host_broadcasts(state) where state='active';
create table if not exists public.broadcast_responses (
 broadcast_id uuid not null references public.host_broadcasts(id) on delete cascade,
 team_id text not null references public.teams(id) on delete cascade,
 host_status text not null default 'pending' check (host_status in ('pending','approved','denied','failed','declined')),
 dare_rejections integer not null default 0 check (dare_rejections between 0 and 3),
 media_url text,
 media_type text check (media_type in ('image','video')),
 host_comment text,
 submitted_at timestamptz not null default clock_timestamp(),
 primary key(broadcast_id,team_id)
);
alter table public.host_broadcasts enable row level security;
alter table public.broadcast_responses enable row level security;
drop policy if exists "trusted group broadcasts" on public.host_broadcasts;
create policy "trusted group broadcasts" on public.host_broadcasts for all using (true) with check (true);
drop policy if exists "trusted group broadcast responses" on public.broadcast_responses;
create policy "trusted group broadcast responses" on public.broadcast_responses for all using (true) with check (true);
grant select,insert,update,delete on public.host_broadcasts,public.broadcast_responses to anon,authenticated;
alter table public.score_events add column if not exists broadcast_id uuid;
create unique index if not exists one_broadcast_award_per_team on public.score_events(broadcast_id,team_id) where broadcast_id is not null;

create or replace function public.broadcast_is_open(b public.host_broadcasts) returns boolean language sql volatile set search_path=public as $$
 select b.state='active' and b.started_at<=clock_timestamp() and (b.deadline_at is null or b.deadline_at>clock_timestamp());
$$;
create or replace function public.require_unpaused_hunt() returns void language plpgsql set search_path=public as $$
begin
 perform pg_advisory_xact_lock_shared(hashtext('arkan-host-broadcast'));
 if exists(select 1 from public.host_broadcasts b where public.broadcast_is_open(b)) then
  raise exception 'Santa’s Emergency Broadcast is active. Normal play resumes when the host ends it or the deadline passes.';
 end if;
end $$;
create or replace function public.guard_host_broadcast() returns trigger language plpgsql set search_path=public as $$
begin
 perform pg_advisory_xact_lock(hashtext('arkan-host-broadcast'));
 if TG_OP='INSERT' then
  if NEW.state<>'draft' then raise exception 'Prepare a draft before broadcasting'; end if;
  return NEW;
 end if;
 if NEW.id<>OLD.id or NEW.created_at<>OLD.created_at then raise exception 'Broadcast identity cannot change'; end if;
 if OLD.state<>'draft' and (NEW.title<>OLD.title or NEW.instructions<>OLD.instructions or NEW.video_url<>OLD.video_url or NEW.points<>OLD.points or NEW.duration_seconds is distinct from OLD.duration_seconds) then
  raise exception 'A launched request and its points are fixed for every crew';
 end if;
 if OLD.state='draft' and NEW.state='active' then
  if not exists(select 1 from public.settings where key='hunt_started_at' and value<>'') then raise exception 'Start the hunt before broadcasting'; end if;
  if exists(select 1 from public.host_broadcasts b where b.id<>NEW.id and public.broadcast_is_open(b)) then raise exception 'End the current broadcast first'; end if;
  NEW.started_at:=clock_timestamp(); NEW.ended_at:=null;
  NEW.deadline_at:=case when NEW.duration_seconds is null then null else NEW.started_at+make_interval(secs=>NEW.duration_seconds) end;
 elsif OLD.state='active' and NEW.state='ended' then
  NEW.started_at:=OLD.started_at; NEW.deadline_at:=OLD.deadline_at;
  NEW.ended_at:=least(clock_timestamp(),coalesce(OLD.deadline_at,clock_timestamp()));
 elsif NEW.state=OLD.state then
  NEW.started_at:=OLD.started_at; NEW.deadline_at:=OLD.deadline_at; NEW.ended_at:=OLD.ended_at;
 else raise exception 'Invalid broadcast lifecycle';
 end if;
 return NEW;
end $$;
drop trigger if exists host_broadcast_guard on public.host_broadcasts;
create trigger host_broadcast_guard before insert or update on public.host_broadcasts for each row execute function public.guard_host_broadcast();
create or replace function public.start_host_broadcast(p_id uuid) returns void language plpgsql set search_path=public as $$
begin
 perform pg_advisory_xact_lock(hashtext('arkan-host-broadcast'));
 update public.host_broadcasts set state='ended' where state='active' and deadline_at<=clock_timestamp();
 update public.host_broadcasts set state='active' where id=p_id and state='draft';
 if not found then raise exception 'This draft was already launched or removed'; end if;
end $$;
create or replace function public.end_host_broadcast(p_id uuid) returns void language plpgsql set search_path=public as $$
begin
 perform pg_advisory_xact_lock(hashtext('arkan-host-broadcast'));
 update public.host_broadcasts set state='ended' where id=p_id and state='active';
end $$;
create or replace function public.read_broadcast_state() returns jsonb language sql volatile set search_path=public as $$
 select jsonb_build_object('server_now',clock_timestamp(),'broadcasts',coalesce((select jsonb_agg(b order by b.created_at) from public.host_broadcasts b),'[]'::jsonb),'responses',coalesce((select jsonb_agg(r) from public.broadcast_responses r),'[]'::jsonb));
$$;

create or replace function public.guard_broadcast_response() returns trigger language plpgsql set search_path=public as $$
declare b public.host_broadcasts; needs_open boolean;
begin
 perform pg_advisory_xact_lock_shared(hashtext('arkan-host-broadcast'));
 select * into b from public.host_broadcasts where id=NEW.broadcast_id;
 if not found then raise exception 'Broadcast not found'; end if;
 needs_open:=false;
 if TG_OP='INSERT' then
  if NEW.host_status not in ('pending','declined') or NEW.dare_rejections<>0 then raise exception 'Submit proof for review or decline without penalty'; end if;
  needs_open:=true; NEW.host_comment:=null; NEW.submitted_at:=clock_timestamp();
 else
  if NEW.broadcast_id<>OLD.broadcast_id or NEW.team_id<>OLD.team_id then raise exception 'Response identity cannot change'; end if;
  NEW.dare_rejections:=OLD.dare_rejections;
  if OLD.host_status in ('approved','failed','declined') then raise exception 'This crew’s response is closed'; end if;
  if OLD.host_status='denied' and NEW.host_status in ('pending','declined') then
   needs_open:=true; NEW.host_comment:=null; NEW.submitted_at:=clock_timestamp();
  elsif OLD.host_status='pending' and NEW.host_status in ('approved','denied') then
   if NEW.media_url is distinct from OLD.media_url or NEW.media_type is distinct from OLD.media_type then raise exception 'Review the actual submitted proof'; end if;
   NEW.submitted_at:=OLD.submitted_at;
   if NEW.host_status='denied' then
    if nullif(trim(NEW.host_comment),'') is null then raise exception 'Add feedback before rejecting'; end if;
    NEW.dare_rejections:=OLD.dare_rejections+1;
    if NEW.dare_rejections>=3 then NEW.host_status:='failed'; end if;
   end if;
  else raise exception 'Response is already waiting for review or closed'; end if;
 end if;
 if needs_open and not public.broadcast_is_open(b) then raise exception 'This broadcast has ended; new submissions and retries are closed'; end if;
 if NEW.host_status='pending' and (nullif(NEW.media_url,'') is null or NEW.media_url not like 'https://%' or NEW.media_type is null) then raise exception 'Upload photo or video proof'; end if;
 if NEW.host_status='declined' then NEW.media_url:=null; NEW.media_type:=null; end if;
 return NEW;
end $$;
drop trigger if exists broadcast_response_guard on public.broadcast_responses;
create trigger broadcast_response_guard before insert or update on public.broadcast_responses for each row execute function public.guard_broadcast_response();
create or replace function public.score_broadcast_response() returns trigger language plpgsql set search_path=public as $$
begin
 if OLD.host_status='pending' and NEW.host_status='approved' then
  insert into public.score_events(team_id,points,description,broadcast_id)
   select NEW.team_id,b.points,'Santa’s Emergency Broadcast: '||b.title,b.id from public.host_broadcasts b where b.id=NEW.broadcast_id;
 end if;
 return NEW;
end $$;
drop trigger if exists broadcast_response_score on public.broadcast_responses;
create trigger broadcast_response_score after update on public.broadcast_responses for each row execute function public.score_broadcast_response();

-- Server-side pause also protects stale clients and in-flight uploads. Host proof reviews remain available.
create or replace function public.guard_normal_play_during_broadcast() returns trigger language plpgsql set search_path=public as $$
declare block_action boolean:=true;
begin
 if TG_TABLE_NAME='stops_progress' and TG_OP='UPDATE' then
  block_action:=not(coalesce(OLD.host_status,'')='pending' and coalesce(NEW.host_status,'') in ('approved','denied'));
 elsif TG_TABLE_NAME='game_meta' then
  if TG_OP='INSERT' then block_action:=NEW.gauntlet_card is not null or NEW.gauntlet_done or NEW.finished or NEW.double_stop is not null;
  else block_action:=NEW.gauntlet_card is distinct from OLD.gauntlet_card or NEW.gauntlet_done is distinct from OLD.gauntlet_done or NEW.gauntlet_ms is distinct from OLD.gauntlet_ms or NEW.finished is distinct from OLD.finished or NEW.double_stop is distinct from OLD.double_stop or NEW.free_hints_left is distinct from OLD.free_hints_left;
  end if;
 elsif TG_TABLE_NAME='christmas_missions' and TG_OP='UPDATE' then
  block_action:=not(OLD.host_status='pending' and NEW.host_status in ('approved','denied'));
 elsif TG_TABLE_NAME='score_events' then block_action:=NEW.description like 'Hint at stop %' and NEW.points<0;
 end if;
 if block_action then perform public.require_unpaused_hunt(); end if;
 return NEW;
end $$;
drop trigger if exists christmas_broadcast_stop_pause on public.stops_progress;
create trigger christmas_broadcast_stop_pause before insert or update on public.stops_progress for each row execute function public.guard_normal_play_during_broadcast();
drop trigger if exists christmas_broadcast_meta_pause on public.game_meta;
create trigger christmas_broadcast_meta_pause before insert or update on public.game_meta for each row execute function public.guard_normal_play_during_broadcast();
drop trigger if exists christmas_broadcast_mission_pause on public.christmas_missions;
create trigger christmas_broadcast_mission_pause before insert or update on public.christmas_missions for each row execute function public.guard_normal_play_during_broadcast();
drop trigger if exists christmas_broadcast_finish_pause on public.finishes;
create trigger christmas_broadcast_finish_pause before insert on public.finishes for each row execute function public.guard_normal_play_during_broadcast();
drop trigger if exists christmas_broadcast_hint_pause on public.score_events;
create trigger christmas_broadcast_hint_pause before insert on public.score_events for each row execute function public.guard_normal_play_during_broadcast();
grant execute on function public.start_host_broadcast(uuid),public.end_host_broadcast(uuid),public.read_broadcast_state() to anon,authenticated;
-- Realtime is optional; the client also polls, rechecks on focus and handles deadlines without a cron.
do $$ begin
 if exists(select 1 from pg_publication where pubname='supabase_realtime') then
  if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='host_broadcasts') then alter publication supabase_realtime add table public.host_broadcasts; end if;
  if not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='broadcast_responses') then alter publication supabase_realtime add table public.broadcast_responses; end if;
 end if;
end $$;
