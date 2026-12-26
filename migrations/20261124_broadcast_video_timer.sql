-- New requests: per-crew countdown AFTER the video; only the host resumes play.
-- Existing launched requests retain their original lifecycle/deadline. No reset.
begin;
alter table public.host_broadcasts add column if not exists timer_after_video boolean not null default false;
alter table public.host_broadcasts alter column timer_after_video set default true;
-- Only unlaunched drafts adopt the new flow; launched history stays untouched.
update public.host_broadcasts set timer_after_video=true where state='draft';
create table if not exists public.broadcast_views (
 broadcast_id uuid not null references public.host_broadcasts(id) on delete cascade,
 team_id text not null references public.teams(id) on delete cascade,
 video_finished_at timestamptz not null,
 deadline_at timestamptz,
 primary key(broadcast_id,team_id)
);
alter table public.broadcast_views enable row level security;
drop policy if exists "trusted group read broadcast views" on public.broadcast_views;
create policy "trusted group read broadcast views" on public.broadcast_views for select using(true);
revoke all on public.broadcast_views from public,anon,authenticated;
grant select on public.broadcast_views to anon,authenticated;

create or replace function public.broadcast_is_open(b public.host_broadcasts) returns boolean language sql volatile set search_path=public as $$
 select b.state='active' and b.started_at<=clock_timestamp() and (b.timer_after_video or b.deadline_at is null or b.deadline_at>clock_timestamp());
$$;
create or replace function public.require_unpaused_hunt() returns void language plpgsql set search_path=public as $$
begin
 if exists(select 1 from public.settings where key='hunt_opening_story' and value<>'' and value::jsonb->>'state'='narrating') then
  raise exception 'The opening story is playing. The hunt starts when the host narration finishes.';
 end if;
 perform pg_advisory_xact_lock_shared(hashtext('arkan-host-broadcast'));
 if exists(select 1 from public.host_broadcasts b where public.broadcast_is_open(b)) then
  raise exception 'Santa’s Emergency Broadcast is active. Wait for the host to resume.';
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
 if OLD.state<>'draft' and (NEW.title<>OLD.title or NEW.instructions<>OLD.instructions or NEW.video_url<>OLD.video_url or NEW.points<>OLD.points or NEW.duration_seconds is distinct from OLD.duration_seconds or NEW.timer_after_video is distinct from OLD.timer_after_video) then
  raise exception 'A launched request and its points are fixed for every crew';
 end if;
 if OLD.state='draft' and NEW.state='active' then
  if not exists(select 1 from public.settings where key='hunt_started_at' and value<>'') then raise exception 'Start the hunt before broadcasting'; end if;
  if exists(select 1 from public.host_broadcasts b where b.id<>NEW.id and public.broadcast_is_open(b)) then raise exception 'End the current broadcast first'; end if;
  NEW.started_at:=clock_timestamp(); NEW.ended_at:=null;
  NEW.deadline_at:=case when NEW.timer_after_video or NEW.duration_seconds is null then null else NEW.started_at+make_interval(secs=>NEW.duration_seconds) end;
 elsif OLD.state='active' and NEW.state='ended' then
  NEW.started_at:=OLD.started_at; NEW.deadline_at:=OLD.deadline_at;
  NEW.ended_at:=least(clock_timestamp(),coalesce(OLD.deadline_at,clock_timestamp()));
 elsif NEW.state=OLD.state then
  NEW.started_at:=OLD.started_at; NEW.deadline_at:=OLD.deadline_at; NEW.ended_at:=OLD.ended_at;
 else raise exception 'Invalid broadcast lifecycle';
 end if;
 return NEW;
end $$;
create or replace function public.complete_broadcast_video(p_id uuid,p_team text) returns jsonb
language plpgsql security definer set search_path=public as $$
declare b public.host_broadcasts; v public.broadcast_views;
begin
 perform pg_advisory_xact_lock(hashtext('arkan-host-broadcast'));
 select * into b from public.host_broadcasts where id=p_id;
 if not found or not public.broadcast_is_open(b) then raise exception 'This broadcast has ended'; end if;
 if not exists(select 1 from public.teams where id=p_team and active) then raise exception 'Choose a current crew'; end if;
 if not b.timer_after_video then return '{}'::jsonb; end if;
 insert into public.broadcast_views(broadcast_id,team_id,video_finished_at,deadline_at)
 values(p_id,p_team,clock_timestamp(),case when b.duration_seconds is null then null else clock_timestamp()+make_interval(secs=>b.duration_seconds) end)
 on conflict(broadcast_id,team_id) do nothing;
 select * into v from public.broadcast_views where broadcast_id=p_id and team_id=p_team;
 return to_jsonb(v);
end $$;
revoke all on function public.complete_broadcast_video(uuid,text) from public,anon,authenticated;
grant execute on function public.complete_broadcast_video(uuid,text) to anon,authenticated;
create or replace function public.read_broadcast_state() returns jsonb language sql volatile set search_path=public as $$
 select jsonb_build_object('server_now',clock_timestamp(),
 'broadcasts',coalesce((select jsonb_agg(b order by b.created_at) from public.host_broadcasts b),'[]'::jsonb),
 'responses',coalesce((select jsonb_agg(r) from public.broadcast_responses r),'[]'::jsonb),
 'views',coalesce((select jsonb_agg(v) from public.broadcast_views v),'[]'::jsonb));
$$;
create or replace function public.guard_broadcast_response() returns trigger language plpgsql set search_path=public as $$
declare b public.host_broadcasts; needs_open boolean;
begin
 perform pg_advisory_xact_lock_shared(hashtext('arkan-host-broadcast'));
 select * into b from public.host_broadcasts where id=NEW.broadcast_id;
 if not found then raise exception 'Broadcast not found'; end if;
 needs_open:=false;
 if TG_OP='INSERT' then
  if NEW.host_status<>'pending' or NEW.dare_rejections<>0 then raise exception 'Submit proof for review'; end if;
  needs_open:=true; NEW.host_comment:=null; NEW.submitted_at:=clock_timestamp();
 else
  if NEW.broadcast_id<>OLD.broadcast_id or NEW.team_id<>OLD.team_id then raise exception 'Response identity cannot change'; end if;
  NEW.dare_rejections:=OLD.dare_rejections;
  if OLD.host_status in ('approved','failed','declined') then raise exception 'This crew’s response is closed'; end if;
  if OLD.host_status='denied' and NEW.host_status='pending' then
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
 if needs_open and b.timer_after_video then
  if not exists(select 1 from public.broadcast_views v where v.broadcast_id=b.id and v.team_id=NEW.team_id and (v.deadline_at is null or v.deadline_at>clock_timestamp())) then raise exception 'Finish the video first, then submit before your crew timer ends'; end if;
 end if;
 return NEW;
end $$;
do $$ begin
 if exists(select 1 from pg_publication where pubname='supabase_realtime') and not exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='broadcast_views') then
  alter publication supabase_realtime add table public.broadcast_views;
 end if;
end $$;
commit;
