-- Pause after Act I. Hunts already in the workshop/Act II keep their original flow.
begin;
create or replace function public.act_two_state() returns jsonb language sql stable set search_path=public as $$
 select value::jsonb from public.settings where key='hunt_act_two' and value<>'';
$$;
create or replace function public.init_act_two() returns trigger language plpgsql set search_path=public as $$
begin
 if NEW.key='hunt_started_at' then
  if NEW.value='' then delete from public.settings where key='hunt_act_two';
  elsif TG_OP='INSERT' or coalesce(OLD.value,'')='' then
   insert into public.settings(key,value) values('hunt_act_two',jsonb_build_object('id',gen_random_uuid(),'state','break')::text)
   on conflict(key) do nothing;
  end if;
 end if;
 return NEW;
end $$;
drop trigger if exists christmas_act_two_init on public.settings;
create trigger christmas_act_two_init after insert or update on public.settings for each row execute function public.init_act_two();
create or replace function public.begin_act_two() returns jsonb language plpgsql security definer set search_path=public as $$
declare phase jsonb;
begin
 perform pg_advisory_xact_lock(hashtext('arkan-hunt-prelude'));
 if not exists(select 1 from public.settings where key='hunt_started_at' and value<>'') then raise exception 'Start the hunt first'; end if;
 select public.act_two_state() into phase;
 if phase is null then raise exception 'This hunt uses the original flow; the break begins with the next fresh hunt'; end if;
 if phase->>'state' in ('cinematic','active') then return phase; end if;
 if not exists(select 1 from public.teams t where (select count(*) from public.stops_progress p where p.team_id=t.id and p.stop_number=any(array[1,2,4,5,8,9]) and p.riddle_solved and (p.dare_done or p.host_status='failed'))=6) then raise exception 'Wait for a crew to complete all six Act I stops'; end if;
 phase:=phase||jsonb_build_object('state','cinematic','started_at',to_char(clock_timestamp() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'));
 update public.settings set value=phase::text where key='hunt_act_two';return phase;
end $$;
create or replace function public.complete_act_two(p_phase uuid) returns jsonb language plpgsql security definer set search_path=public as $$
declare phase jsonb;
begin
 perform pg_advisory_xact_lock(hashtext('arkan-hunt-prelude'));
 select public.act_two_state() into phase;
 if phase is null or p_phase is null or phase->>'id' is distinct from p_phase::text then raise exception 'Act II was reset or replaced'; end if;
 if phase->>'state'='active' then return phase; end if;
 if phase->>'state'<>'cinematic' or clock_timestamp()<(phase->>'started_at')::timestamptz+interval '20 seconds' then raise exception 'Let the Act II cinematic finish (20 seconds)'; end if;
 phase:=phase||jsonb_build_object('state','active');
 update public.settings set value=phase::text where key='hunt_act_two';return phase;
end $$;
create or replace function public.require_act_two() returns void language plpgsql set search_path=public as $$
begin
 if coalesce(public.act_two_state()->>'state','active')<>'active' then raise exception 'Act I break: wait for the host to finish the Act II cinematic'; end if;
end $$;
create or replace function public.guard_act_two() returns trigger language plpgsql set search_path=public as $$
begin
 if TG_TABLE_NAME='stops_progress' then
  if NEW.stop_number=any(array[13,14,15,16,17,18]) then perform public.require_act_two(); end if;
 elsif TG_TABLE_NAME='game_meta' then
  if TG_OP='INSERT' then
   if NEW.gauntlet_card is not null or NEW.gauntlet_done or NEW.finished then perform public.require_act_two(); end if;
  elsif NEW.gauntlet_card is distinct from OLD.gauntlet_card or NEW.gauntlet_done is distinct from OLD.gauntlet_done or NEW.finished is distinct from OLD.finished then perform public.require_act_two(); end if;
 else perform public.require_act_two();
 end if;
 return NEW;
end $$;
drop trigger if exists act_two_progress_guard on public.stops_progress;
create trigger act_two_progress_guard before insert or update on public.stops_progress for each row execute function public.guard_act_two();
drop trigger if exists act_two_meta_guard on public.game_meta;
create trigger act_two_meta_guard before insert or update on public.game_meta for each row execute function public.guard_act_two();
drop trigger if exists act_two_finish_guard on public.finishes;
create trigger act_two_finish_guard before insert on public.finishes for each row execute function public.guard_act_two();
revoke all on function public.begin_act_two(),public.complete_act_two(uuid) from public,anon,authenticated;
grant execute on function public.begin_act_two(),public.complete_act_two(uuid) to anon,authenticated;
-- Adopt this break safely for a current hunt still entirely in Act I. Do not
-- interrupt a crew that has already reached the workshop, Act II or the finale.
insert into public.settings(key,value)
select 'hunt_act_two',jsonb_build_object('id',gen_random_uuid(),'state','break')::text
where exists(select 1 from public.settings where key='hunt_started_at' and value<>'')
and not exists(select 1 from public.game_meta where gauntlet_card is not null or gauntlet_done or finished)
and not exists(select 1 from public.stops_progress where stop_number=any(array[13,14,15,16,17,18]))
and not exists(select 1 from public.finishes)
on conflict(key) do nothing;
-- Same trusted small-group host controls as the existing hunt. No new auth claim.
commit;
