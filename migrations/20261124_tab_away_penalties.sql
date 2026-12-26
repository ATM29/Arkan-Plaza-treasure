-- Additive, trusted-event tab-away scoring. No reset or change to existing points.
-- Apply AFTER broadcast_video_timer and the two-active-crew migrations.
begin;
create table if not exists public.tab_away_events (
 id uuid primary key,
 device_id uuid not null,
 team_id text not null references public.teams(id) on delete cascade,
 hunt_start text not null,
 player_id uuid references public.players(id) on delete set null,
 departed_at timestamptz not null,
 returned_at timestamptz not null check(returned_at>=departed_at),
 charged_seconds integer not null check(charged_seconds>=0),
 points integer not null check(points=-5*charged_seconds),
 score_event_id uuid references public.score_events(id) on delete set null,
 created_at timestamptz not null default clock_timestamp()
);
create index if not exists tab_away_device_intervals on public.tab_away_events(device_id,hunt_start,departed_at,returned_at);
alter table public.tab_away_events enable row level security;
drop policy if exists "trusted group read tab away events" on public.tab_away_events;
create policy "trusted group read tab away events" on public.tab_away_events for select using(true);
revoke all on public.tab_away_events from public,anon,authenticated;
grant select on public.tab_away_events to anon,authenticated;
insert into public.settings(key,value) values('tab_away_penalty_enabled','true') on conflict(key) do nothing;

-- Report once on return/reconnect, not via a throttled hidden-tab setInterval.
-- Browser-reported visibility is NOT an authenticated anti-cheat attestation.
create or replace function public.report_tab_away(
 p_id uuid,p_device uuid,p_team text,p_hunt text,p_departed timestamptz,
 p_returned timestamptz,p_context jsonb,p_player uuid default null
) returns jsonb language plpgsql security definer set search_path=public as $$
declare
 current_hunt text; phase text; expected_context jsonb; event public.tab_away_events;
 started timestamptz; ended timestamptz; seconds integer; score_id uuid;
begin
 -- Same lock as hunt start/reset; serialize reports from duplicate phone tabs.
 perform pg_advisory_xact_lock(hashtext('arkan-hunt-prelude'));
 select value into current_hunt from public.settings where key='hunt_started_at';
 if current_hunt is null or current_hunt='' or current_hunt is distinct from p_hunt then return jsonb_build_object('status','ignored','reason','hunt_changed','points',0); end if;
 select * into event from public.tab_away_events where id=p_id;
 if found then
  if event.device_id is distinct from p_device or event.team_id is distinct from p_team or event.hunt_start is distinct from p_hunt then raise exception 'Departure identity cannot change'; end if;
  return jsonb_build_object('status','recorded','points',event.points,'seconds',event.charged_seconds);
 end if;
 if p_id is null or p_device is null or p_departed is null or p_returned is null or p_returned<p_departed then raise exception 'Invalid departure interval'; end if;
 if not exists(select 1 from public.teams where id=p_team and active) then return jsonb_build_object('status','ignored','reason','inactive_crew','points',0); end if;
 if not exists(select 1 from public.settings where key='tab_away_penalty_enabled' and value='true') then return jsonb_build_object('status','ignored','reason','disabled','points',0); end if;
 if exists(select 1 from public.finishes where team_id=p_team) or exists(select 1 from public.game_meta where team_id=p_team and finished) then return jsonb_build_object('status','ignored','reason','finished','points',0); end if;
 if exists(select 1 from public.settings where key='hunt_opening_story' and value<>'' and value::jsonb->>'state'='narrating') then return jsonb_build_object('status','ignored','reason','story','points',0); end if;
 if exists(select 1 from public.host_broadcasts b where public.broadcast_is_open(b)) then return jsonb_build_object('status','ignored','reason','paused','points',0); end if;
 select value into phase from public.settings where key='hunt_act_two';
 if coalesce(nullif(phase,'')::jsonb->>'state','active')<>'active' and (select count(*) from public.stops_progress where team_id=p_team and stop_number=any(array[1,2,4,5,8,9]) and riddle_solved and (dare_done or host_status='failed'))=6 then return jsonb_build_object('status','ignored','reason','break','points',0); end if;
 expected_context:=jsonb_build_object('act_two',coalesce(phase,''),'broadcasts',coalesce((select jsonb_agg(jsonb_build_array(id::text,state) order by id::text) from public.host_broadcasts where state<>'draft'),'[]'::jsonb));
 -- Conservatively waive the ENTIRE absence if a break/broadcast phase changed
 -- while the phone was away. Never bill paused time or guess its boundaries.
 if p_context is distinct from expected_context then return jsonb_build_object('status','ignored','reason','phase_changed','points',0); end if;
 started:=greatest(p_departed,current_hunt::timestamptz);
 ended:=least(p_returned,clock_timestamp());
 if ended<started or ended-started>interval '30 days' then raise exception 'Invalid departure interval'; end if;
 -- One browser profile is one participant device; overlapping duplicate tabs
 -- cannot multiply a penalty. Different teammate devices still score separately.
 if exists(select 1 from public.tab_away_events where device_id=p_device and hunt_start=p_hunt and departed_at<ended and returned_at>started) then return jsonb_build_object('status','ignored','reason','overlapping_tab','points',0); end if;
 seconds:=greatest(0,floor(extract(epoch from ended-started)-3)::integer);
 if p_player is not null and not exists(select 1 from public.players where id=p_player and team_id=p_team) then p_player:=null; end if;
 if seconds>0 then
  insert into public.score_events(team_id,points,description)
  values(p_team,-5*seconds,'Tab away: '||seconds||' seconds after 3-second grace') returning id into score_id;
 end if;
 insert into public.tab_away_events(id,device_id,team_id,hunt_start,player_id,departed_at,returned_at,charged_seconds,points,score_event_id)
 values(p_id,p_device,p_team,p_hunt,p_player,started,ended,seconds,-5*seconds,score_id);
 return jsonb_build_object('status','recorded','points',-5*seconds,'seconds',seconds);
end $$;
revoke all on function public.report_tab_away(uuid,uuid,text,text,timestamptz,timestamptz,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.report_tab_away(uuid,uuid,text,text,timestamptz,timestamptz,jsonb,uuid) to anon,authenticated;
commit;
