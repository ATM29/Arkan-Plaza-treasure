-- Exactly two current crews; archive the others without deleting their history.
-- Apply after album, roster/prelude and Act II intermission migrations.
begin;
alter table public.teams add column if not exists active boolean not null default false;
insert into public.teams(id,name,color,mascot,god,chant) values
 ('sapphire_scarabs','Snowflake Sleighs','#2b6cb0','❄️ Snowflake','The North Star','Snowflakes bright, sleigh bells ring — Arkan Christmas, do your thing!'),
 ('crimson_cobras','Sugarplum Stars','#7d3c98','⭐ Star','The Sugarplum Fairy','Sugarplum sparkle, starlight glow — Arkan Christmas, steal the show!')
on conflict(id) do nothing;
update public.teams set active=(id in ('sapphire_scarabs','crimson_cobras'))
where active is distinct from (id in ('sapphire_scarabs','crimson_cobras'));

-- Stale phones cannot register or continue writing gameplay as an archived crew.
-- DELETE remains available to the existing explicitly-confirmed game reset.
create or replace function public.guard_active_christmas_team() returns trigger language plpgsql set search_path=public as $$
begin
 if not exists(select 1 from public.teams where id=NEW.team_id and active) then
  raise exception 'That crew is archived. Choose one of the two current Christmas crews.';
 end if;
 return NEW;
end $$;
do $$
declare t text;
begin
 foreach t in array array['players','stops_progress','score_events','game_meta','finishes','christmas_missions','broadcast_responses'] loop
  execute format('drop trigger if exists current_christmas_team_guard on public.%I',t);
  execute format('create trigger current_christmas_team_guard before insert or update on public.%I for each row execute function public.guard_active_christmas_team()',t);
 end loop;
end $$;

create or replace function public.christmas_album_lifecycle() returns trigger
language plpgsql security definer set search_path=public as $$
begin
 perform pg_advisory_xact_lock(hashtext('arkan-christmas-album'));
 if TG_TABLE_NAME='settings' then
  if NEW.key='hunt_started_at' then
   if NEW.value='' then
    update public.christmas_albums set is_current=false where is_current;
   else perform public.current_christmas_album();
   end if;
  end if;
 elsif exists(select 1 from public.teams where active) and not exists(
  select 1 from public.teams t where t.active and not exists(select 1 from public.finishes f where f.team_id=t.id)
 ) then
  update public.christmas_albums set published_at=coalesce(published_at,clock_timestamp()) where is_current;
 end if;
 return NEW;
end $$;

create or replace function public.begin_act_two() returns jsonb language plpgsql security definer set search_path=public as $$
declare phase jsonb;
begin
 perform pg_advisory_xact_lock(hashtext('arkan-hunt-prelude'));
 if not exists(select 1 from public.settings where key='hunt_started_at' and value<>'') then raise exception 'Start the hunt first'; end if;
 select public.act_two_state() into phase;
 if phase is null then raise exception 'This hunt uses the original flow; the break begins with the next fresh hunt'; end if;
 if phase->>'state' in ('cinematic','active') then return phase; end if;
 if not exists(select 1 from public.teams t where t.active and (select count(*) from public.stops_progress p where p.team_id=t.id and p.stop_number=any(array[1,2,4,5,8,9]) and p.riddle_solved and (p.dare_done or p.host_status='failed'))=6) then raise exception 'Wait for a crew to complete all six Act I stops'; end if;
 phase:=phase||jsonb_build_object('state','cinematic','started_at',to_char(clock_timestamp() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'));
 update public.settings set value=phase::text where key='hunt_act_two';return phase;
end $$;
-- Publication waits for both ACTIVE crews, not the three archived rows.
update public.christmas_albums set published_at=coalesce(published_at,clock_timestamp())
where is_current and exists(select 1 from public.teams where active)
and not exists(select 1 from public.teams t where t.active and not exists(select 1 from public.finishes f where f.team_id=t.id));
commit;
