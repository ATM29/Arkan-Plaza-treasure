-- Additive trusted-event APIs. No reset, scoring or route changes.
begin;
create or replace function public.join_christmas_team(p_team text,p_name text,p_player uuid default null)
returns setof public.players language plpgsql security definer set search_path=public as $$
declare clean_name text:=btrim(regexp_replace(p_name,'\s+',' ','g')); saved public.players;
begin
 perform pg_advisory_xact_lock(hashtext('arkan-roster-join'));
 if exists(select 1 from public.settings where key='roster_locked' and value='true') then raise exception 'The roster is locked. Ask the host to update your name or team.'; end if;
 if clean_name is null or char_length(clean_name) not between 2 and 60 then raise exception 'Enter a name between 2 and 60 characters'; end if;
 if not exists(select 1 from public.teams where id=p_team) then raise exception 'Pick an existing crew'; end if;
 select * into saved from public.players where id=p_player;
 if saved.id is null or saved.team_id<>p_team then
  if (select count(*) from public.players where team_id=p_team)>=10 then raise exception 'That crew is full. Pick another crew.'; end if;
 end if;
 if saved.id is null then
  return query insert into public.players(name,team_id) values(clean_name,p_team) returning *;
 else
  return query update public.players set name=clean_name,team_id=p_team where id=saved.id returning *;
 end if;
end $$;

-- One shared prelude, then one actual start timestamp for all crews. The host's
-- native audio ended event completes it. No per-phone timers release clues.
create or replace function public.begin_hunt_story() returns jsonb
language plpgsql security definer set search_path=public as $$
declare intro jsonb;
begin
 perform pg_advisory_xact_lock(hashtext('arkan-hunt-prelude'));
 if exists(select 1 from public.settings where key='hunt_started_at' and value<>'') then raise exception 'The hunt has already started'; end if;
 select value::jsonb into intro from public.settings where key='hunt_opening_story' and value<>'';
 if intro->>'state'='narrating' then return intro; end if;
 intro:=jsonb_build_object('id',gen_random_uuid(),'state','narrating','started_at',to_char(clock_timestamp() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'));
 insert into public.settings(key,value) values('hunt_opening_story',intro::text) on conflict(key) do update set value=excluded.value;
 return intro;
end $$;
create or replace function public.complete_hunt_story(p_intro_id uuid) returns text
language plpgsql security definer set search_path=public as $$
declare intro jsonb; started text;
begin
 perform pg_advisory_xact_lock(hashtext('arkan-hunt-prelude'));
 select value::jsonb into intro from public.settings where key='hunt_opening_story' and value<>'';
 if intro is null or intro->>'id' is distinct from p_intro_id::text or p_intro_id is null then raise exception 'This opening story was reset or replaced. Refresh the host page.'; end if;
 select value into started from public.settings where key='hunt_started_at';
 if intro->>'state'='complete' and coalesce(started,'')<>'' then return started; end if;
 if intro->>'state' is distinct from 'narrating' or coalesce(started,'')<>'' then raise exception 'The opening story is no longer active'; end if;
 if clock_timestamp()<(intro->>'started_at')::timestamptz+interval '39 seconds' then raise exception 'Let the opening story finish before starting the hunt (at least 39 seconds).'; end if;
 -- Canonical ISO 8601, including Safari-compatible UTC offset and milliseconds.
 started:=to_char(clock_timestamp() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
 update public.settings set value=(intro||jsonb_build_object('state','complete','completed_at',started))::text where key='hunt_opening_story';
 insert into public.settings(key,value) values('hunt_started_at',started) on conflict(key) do update set value=excluded.value;
 return started;
end $$;

-- Clear a stale prelude whenever the existing full-reset flow clears the clock.
-- Lock settings statements before any row locks, keeping reset/end ordering consistent.
create or replace function public.lock_hunt_story_settings() returns trigger
language plpgsql security definer set search_path=public as $$
begin
 perform pg_advisory_xact_lock(hashtext('arkan-hunt-prelude'));return null;
end $$;
drop trigger if exists christmas_lock_prelude_settings on public.settings;
create trigger christmas_lock_prelude_settings before insert or update or delete on public.settings for each statement execute function public.lock_hunt_story_settings();
create or replace function public.reset_hunt_story() returns trigger
language plpgsql security definer set search_path=public as $$
begin
 if NEW.key='hunt_started_at' and NEW.value<>'' and exists(select 1 from public.settings where key='hunt_opening_story' and value<>'' and value::jsonb->>'state'='narrating') then
  raise exception 'Finish the opening story before starting the shared clock.';
 end if;
 if NEW.key='hunt_started_at' and NEW.value='' then
  perform pg_advisory_xact_lock(hashtext('arkan-hunt-prelude'));
  delete from public.settings where key='hunt_opening_story';
 end if;
 return NEW;
end $$;
drop trigger if exists christmas_reset_prelude on public.settings;
create trigger christmas_reset_prelude before insert or update on public.settings for each row execute function public.reset_hunt_story();

-- Existing pause guards also protect the pre-game narration from stale clients.
create or replace function public.require_unpaused_hunt() returns void language plpgsql set search_path=public as $$
begin
 if exists(select 1 from public.settings where key='hunt_opening_story' and value<>'' and value::jsonb->>'state'='narrating') then
  raise exception 'The opening story is playing. The hunt starts when the host narration finishes.';
 end if;
 perform pg_advisory_xact_lock_shared(hashtext('arkan-host-broadcast'));
 if exists(select 1 from public.host_broadcasts b where public.broadcast_is_open(b)) then
  raise exception 'Santa’s Emergency Broadcast is active. Normal play resumes when the host ends it or the deadline passes.';
 end if;
end $$;
-- The app remains a trusted small-group event: the existing public settings/
-- roster policies and client-side host PIN are unchanged, not authentication.
revoke all on function public.join_christmas_team(text,text,uuid),public.begin_hunt_story(),public.complete_hunt_story(uuid),public.reset_hunt_story(),public.lock_hunt_story_settings() from public,anon,authenticated;
grant execute on function public.join_christmas_team(text,text,uuid),public.begin_hunt_story(),public.complete_hunt_story(uuid) to anon,authenticated;
commit;
